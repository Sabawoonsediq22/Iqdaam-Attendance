import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { teachers, users, insertUserSchema } from "@/lib/schema";
import { eq, sql } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { isUniqueViolation } from "@/lib/pg-errors";

export async function GET() {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const result = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        status: users.status,
        teacherId: users.teacherId,
        avatar: users.avatar,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(users.createdAt);

    return NextResponse.json(result);
  } catch (error) {
    console.error("Get users error:", error);
    return NextResponse.json(
      { error: "Failed to fetch users" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/users
 * Creates a new user account (admin only).
 * Admins can create additional admin accounts or teacher accounts.
 * For teachers, the corresponding teacher roster record must already exist.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();

    // Only allow these fields from the client
    const { name, email, role } = insertUserSchema
      .pick({ name: true, email: true, role: true })
      .parse(body);

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = name.trim();

    // Validate role
    if (!["admin", "teacher"].includes(role)) {
      return NextResponse.json(
        { error: "Invalid role" },
        { status: 400 }
      );
    }

    // Check if email already exists
    const existingUser = await db
      .select({ id: users.id, role: users.role, status: users.status, teacherId: users.teacherId })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existingUser.length > 0) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 }
      );
    }

    // If creating a teacher, verify teacher roster record exists and is unlinked
    let teacherId = null;
    if (role === "teacher") {
      const teacherRecord = await db
        .select({ id: teachers.id, name: teachers.name, email: teachers.email })
        .from(teachers)
        .where(sql`lower(${teachers.email}) = ${normalizedEmail}`)
        .limit(1);

      if (teacherRecord.length === 0) {
        return NextResponse.json(
          { error: "No teacher record found with this email. Create the teacher record first." },
          { status: 400 }
        );
      }

      // Check if teacher is already linked to a user
      const linkedUser = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.teacherId, teacherRecord[0].id))
        .limit(1);

      if (linkedUser.length > 0) {
        return NextResponse.json(
          { error: "This teacher is already linked to a user account" },
          { status: 409 }
        );
      }

      teacherId = teacherRecord[0].id;
    }

    // Create user account — all accounts are active immediately (no approval flow)
    const newUser = await db
      .insert(users)
      .values({
        name: normalizedName,
        email: normalizedEmail,
        role,
        teacherId,
        status: "active",
      })
      .returning();

    // Create notification for all admin users
    try {
      const adminUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "admin"));

      await createNotification(
        {
          ...notificationTemplates.userCreated(
            newUser[0].name,
            newUser[0].email,
            role,
            session.user.name
          ),
          entityId: newUser[0].id,
        },
        adminUsers.map((user) => user.id)
      );
    } catch (error) {
      console.error("Failed to create notification for user creation:", error);
    }

    return NextResponse.json(
      {
        message: `${role} account created and activated.`,
        user: {
          id: newUser[0].id,
          email: newUser[0].email,
          name: newUser[0].name,
          role: newUser[0].role,
          status: newUser[0].status,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 }
      );
    }
    console.error("Create user error:", error);
    return NextResponse.json(
      { error: "Failed to create user" },
      { status: 500 }
    );
  }
}