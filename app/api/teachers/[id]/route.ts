import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  classes,
  insertTeacherSchema,
  normalizeTeacherBody,
  teacherContractIssue,
  teachers,
} from "@/lib/schema";
import { count, eq, sql } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { isUniqueViolation, uniqueViolationConstraint } from "@/lib/pg-errors";
import { deleteAvatarFromStorage } from "@/lib/avatar-storage";
import { formatIsoDate, getContractState } from "@/lib/dates";

/** Empty optional text columns are stored as NULL (keeps the email index sane). */
const emptyToNull = (value: string | null | undefined) =>
  value && value.trim() ? value.trim() : null;

/**
 * PATCH /api/teachers/:id
 * Partially updates a teacher (admin only). When the name changes, the
 * denormalized `classes.teacher` display snapshot is kept in sync so every
 * class card, search result and fee record shows the new name at once.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session || session.user.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const existing = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, id))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
    }

    const body = await request.json();
    const result = insertTeacherSchema
      .partial()
      .safeParse(normalizeTeacherBody(body));

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid teacher data" },
        { status: 400 }
      );
    }

    const data: Partial<typeof result.data> = { ...result.data };
    if ("email" in data) data.email = emptyToNull(data.email);
    if ("phone" in data) data.phone = emptyToNull(data.phone);
    if ("avatar" in data) data.avatar = emptyToNull(data.avatar);
    if ("specialization" in data)
      data.specialization = emptyToNull(data.specialization);
    if ("notes" in data) data.notes = emptyToNull(data.notes);
    if ("joiningDate" in data)
      data.joiningDate = emptyToNull(data.joiningDate);
    if ("contractExpiryDate" in data)
      data.contractExpiryDate = emptyToNull(data.contractExpiryDate);

    // Cross-field rule over the merged result: only some fields may be sent.
    const contractIssue = teacherContractIssue(
      "joiningDate" in data ? data.joiningDate : existing[0].joiningDate,
      "contractExpiryDate" in data
        ? data.contractExpiryDate
        : existing[0].contractExpiryDate
    );
    if (contractIssue) {
      return NextResponse.json({ error: contractIssue }, { status: 400 });
    }

    // Expired contracts are deactivated automatically (roster sweep), so
    // activating one would be silently undone — say so instead of accepting
    // a change that can't stick. Extending the date in the same request
    // clears the guard, which is the intended "renew then activate" flow.
    const mergedExpiry =
      "contractExpiryDate" in data
        ? data.contractExpiryDate
        : existing[0].contractExpiryDate;
    if (
      data.isActive === true &&
      mergedExpiry &&
      getContractState(mergedExpiry) === "expired"
    ) {
      return NextResponse.json(
        {
          error: `"${existing[0].name}"'s contract expired on ${formatIsoDate(
            mergedExpiry
          )} — extend the expiry date before activating the teacher.`,
        },
        { status: 400 }
      );
    }

    // Friendly duplicate check (excluding this teacher).
    if (data.name !== undefined) {
      const nameDupe = await db
        .select({ id: teachers.id })
        .from(teachers)
        .where(
          sql`lower(${teachers.name}) = lower(${data.name}) AND ${teachers.id} <> ${id}`
        )
        .limit(1);

      if (nameDupe.length > 0) {
        return NextResponse.json(
          { error: `A teacher named "${data.name}" already exists` },
          { status: 409 }
        );
      }
    }

    // Emails are unique case-insensitively (teachers_email_lower_idx); check
    // before the update so the user gets the real reason, not a generic
    // "name already exists" / swallowed error.
    if (data.email) {
      const emailDupe = await db
        .select({ id: teachers.id, name: teachers.name })
        .from(teachers)
        .where(
          sql`lower(${teachers.email}) = lower(${data.email}) AND ${teachers.id} <> ${id}`
        )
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

    const updated = await db
      .update(teachers)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(teachers.id, id))
      .returning();

    // Keep the class display snapshot aligned with the new name.
    if (data.name !== undefined && data.name !== existing[0].name) {
      try {
        await db
          .update(classes)
          .set({ teacher: updated[0].name })
          .where(eq(classes.teacherId, id));
      } catch (error) {
        console.error("Failed to sync class teacher names:", error);
      }
    }

    // Create notification
    try {
      await createNotification({
        ...notificationTemplates.teacherUpdated(
          updated[0].name,
          session.user.name
        ),
        entityId: id,
      });
    } catch (error) {
      console.error("Failed to create notification for teacher update:", error);
    }

    return NextResponse.json(updated[0]);
  } catch (error) {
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
    console.error("Update teacher error:", error);
    return NextResponse.json(
      { error: "Failed to update teacher" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/teachers/:id
 * Deletes a teacher (admin only). Teachers who still teach classes cannot be
 * deleted — the admin must deactivate them or reassign the classes first,
 * which keeps class history intact.
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session || session.user.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const existing = await db
      .select()
      .from(teachers)
      .where(eq(teachers.id, id))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json({ error: "Teacher not found" }, { status: 404 });
    }

    const assigned = await db
      .select({ total: count(classes.id) })
      .from(classes)
      .where(eq(classes.teacherId, id));

    const classCount = assigned[0]?.total ?? 0;

    if (classCount > 0) {
      return NextResponse.json(
        {
          error: `"${existing[0].name}" is assigned to ${classCount} class${
            classCount === 1 ? "" : "es"
          }. Reassign those classes or deactivate the teacher instead.`,
        },
        { status: 409 }
      );
    }

    await db.delete(teachers).where(eq(teachers.id, id));

    // Row is gone; drop the photo from UploadThing too (best-effort, logged).
    await deleteAvatarFromStorage(existing[0].avatar);

    // Create notification
    try {
      await createNotification({
        ...notificationTemplates.teacherDeleted(
          existing[0].name,
          session.user.name
        ),
        entityId: id,
      });
    } catch (error) {
      console.error("Failed to create notification for teacher deletion:", error);
    }

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete teacher error:", error);
    return NextResponse.json(
      { error: "Failed to delete teacher" },
      { status: 500 }
    );
  }
}
