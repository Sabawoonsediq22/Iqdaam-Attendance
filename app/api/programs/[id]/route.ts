import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { insertProgramSchema, programs } from "@/lib/schema";
import { eq, sql } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { isUniqueViolation } from "@/lib/pg-errors";

/**
 * PATCH /api/programs/:id
 * Partially updates a program (admin only).
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const existing = await db
      .select()
      .from(programs)
      .where(eq(programs.id, id))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json({ error: "Program not found" }, { status: 404 });
    }

    const body = await request.json();
    const result = insertProgramSchema.partial().safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid program data" },
        { status: 400 }
      );
    }

    const data = { ...result.data };
    if ("description" in data) {
      data.description = data.description || null;
    }

    // Friendly duplicate check (excluding this program).
    if (data.name !== undefined) {
      const nameDupe = await db
        .select({ id: programs.id })
        .from(programs)
        .where(
          sql`lower(${programs.name}) = lower(${data.name}) AND ${programs.id} <> ${id}`
        )
        .limit(1);

      if (nameDupe.length > 0) {
        return NextResponse.json(
          { error: `A program named "${data.name}" already exists` },
          { status: 409 }
        );
      }
    }

    const updated = await db
      .update(programs)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(programs.id, id))
      .returning();

    // Create notification
    try {
      await createNotification({
        ...notificationTemplates.programUpdated(
          updated[0].name,
          session.user.name
        ),
        entityId: id,
      });
    } catch (error) {
      console.error("Failed to create notification for program update:", error);
    }

    return NextResponse.json(updated[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "A program with this name already exists" },
        { status: 409 }
      );
    }
    console.error("Update program error:", error);
    return NextResponse.json(
      { error: "Failed to update program" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/programs/:id
 * Deletes a program (admin only). Classes in the program are kept: the
 * foreign key uses ON DELETE SET NULL, so they simply become uncategorized.
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const existing = await db
      .select()
      .from(programs)
      .where(eq(programs.id, id))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json({ error: "Program not found" }, { status: 404 });
    }

    await db.delete(programs).where(eq(programs.id, id));

    // Create notification
    try {
      await createNotification({
        ...notificationTemplates.programDeleted(
          existing[0].name,
          session.user.name
        ),
        entityId: id,
      });
    } catch (error) {
      console.error("Failed to create notification for program deletion:", error);
    }

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete program error:", error);
    return NextResponse.json(
      { error: "Failed to delete program" },
      { status: 500 }
    );
  }
}
