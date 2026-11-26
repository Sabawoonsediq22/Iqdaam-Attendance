import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  classes,
  insertTeacherSchema,
  normalizeTeacherBody,
  teacherContractIssue,
  teachers,
  users,
} from "@/lib/schema";
import { asc, count, eq, sql } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { isUniqueViolation, uniqueViolationConstraint } from "@/lib/pg-errors";
import { deactivateExpiredTeachers } from "@/lib/teachers";

/** Empty optional text columns are stored as NULL (keeps the email index sane). */
const emptyToNull = (value: string | null | undefined) =>
  value && value.trim() ? value.trim() : null;

/**
 * GET /api/teachers
 * Lists all teachers ordered by name, each with the number of classes that
 * are assigned to them. Inactive teachers are included so edit forms can
 * still resolve an existing assignment; the UI filters them out of new
 * selections. Available to any authenticated user (read-only).
 */
export async function GET() {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Every roster read doubles as a contract-expiry sweep: teachers whose
    // contract has finished are deactivated (and notified) before listing.
    await deactivateExpiredTeachers();

    const result = await db
      .select({
        id: teachers.id,
        name: teachers.name,
        email: teachers.email,
        phone: teachers.phone,
        avatar: teachers.avatar,
        specialization: teachers.specialization,
        notes: teachers.notes,
        joiningDate: teachers.joiningDate,
        experience: teachers.experience,
        contractExpiryDate: teachers.contractExpiryDate,
        isActive: teachers.isActive,
        createdAt: teachers.createdAt,
        updatedAt: teachers.updatedAt,
        classCount: count(classes.id),
      })
      .from(teachers)
      .leftJoin(classes, eq(classes.teacherId, teachers.id))
      .groupBy(teachers.id)
      .orderBy(asc(teachers.name));

    return NextResponse.json(result);
  } catch (error) {
    console.error("Get teachers error:", error);
    return NextResponse.json(
      { error: "Failed to fetch teachers" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/teachers
 * Registers a teacher (admin only). Names are unique case-insensitively so
 * the same person cannot be recorded twice under different casing.
 * Also creates a corresponding user account with teacher role for authentication.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = insertTeacherSchema.safeParse(normalizeTeacherBody(body));

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid teacher data" },
        { status: 400 }
      );
    }

    const data = {
      ...result.data,
      email: emptyToNull(result.data.email),
      phone: emptyToNull(result.data.phone),
      avatar: emptyToNull(result.data.avatar),
      specialization: emptyToNull(result.data.specialization),
      notes: emptyToNull(result.data.notes),
      joiningDate: emptyToNull(result.data.joiningDate),
      contractExpiryDate: emptyToNull(result.data.contractExpiryDate),
    };

    const contractIssue = teacherContractIssue(
      data.joiningDate,
      data.contractExpiryDate
    );
    if (contractIssue) {
      return NextResponse.json({ error: contractIssue }, { status: 400 });
    }

    // Friendly duplicate check before hitting the unique constraint.
    const nameDupe = await db
      .select({ id: teachers.id })
      .from(teachers)
      .where(sql`lower(${teachers.name}) = lower(${data.name})`)
      .limit(1);

    if (nameDupe.length > 0) {
      return NextResponse.json(
        { error: `A teacher named "${data.name}" already exists` },
        { status: 409 }
      );
    }

    // Emails are unique case-insensitively (teachers_email_lower_idx); the
    // check must run before the insert so the user gets the real reason.
    if (data.email) {
      const emailDupe = await db
        .select({ id: teachers.id, name: teachers.name })
        .from(teachers)
        .where(sql`lower(${teachers.email}) = lower(${data.email})`)
        .limit(1);

      if (emailDupe.length > 0) {
        return NextResponse.json(
          {
            error: `That email address is already used by "${emailDupe[0].name}"`,
          },
          { status: 409 }
        );
      }
    }

    // Check if a user account already exists with this email
    let userAccount = null;
    if (data.email) {
      const existingUser = await db
        .select({ id: users.id, email: users.email, status: users.status, role: users.role })
        .from(users)
        .where(eq(users.email, data.email.toLowerCase()))
        .limit(1);

      if (existingUser.length > 0) {
        // User account exists - check if it's a teacher or admin
        if (existingUser[0].role === "admin") {
          return NextResponse.json(
            { error: "An administrator account already exists with this email" },
            { status: 409 }
          );
        }
        // Teacher account exists - link it
        userAccount = existingUser[0];
      }
    }

    // Create teacher record
    const newTeachers = await db
      .insert(teachers)
      .values(data)
      .returning();

    const teacher = newTeachers[0];

    // Create or link user account
    if (data.email && !userAccount) {
      // Create new user account with teacher role - automatically active
      const newUser = await db
        .insert(users)
        .values({
          name: data.name,
          email: data.email.toLowerCase(),
          role: "teacher",
          teacherId: teacher.id,
          status: "active",
        })
        .returning();

      userAccount = newUser[0];
    } else if (data.email && userAccount) {
      // Link existing user account to this teacher
      await db
        .update(users)
        .set({ teacherId: teacher.id, role: "teacher", status: "active" })
        .where(eq(users.id, userAccount.id));
    }

    // Create notification for all admin users
    try {
      const adminUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "admin"));

      await createNotification(
        {
          ...notificationTemplates.teacherAdded(
            teacher.name,
            session.user.name
          ),
          entityId: teacher.id,
        },
        adminUsers.map((user) => user.id)
      );
    } catch (error) {
      console.error("Failed to create notification for teacher creation:", error);
    }

    return NextResponse.json(
      { ...teacher, userAccount: userAccount ? { id: userAccount.id, email: userAccount.email } : null },
      { status: 201 }
    );
  } catch (error) {
    // Backstop for race conditions on the unique constraints — name which
    // one actually failed so the message is not misleading.
    if (isUniqueViolation(error)) {
      const constraint = uniqueViolationConstraint(error) ?? "";
      return NextResponse.json(
        {
          error: constraint.includes("email")
            ? "That email address is already used by another teacher"
            : "A teacher with this name already exists",
        },
        { status: 409 }
      );
    }
    console.error("Create teacher error:", error);
    return NextResponse.json(
      { error: "Failed to create teacher" },
      { status: 500 }
    );
  }
}