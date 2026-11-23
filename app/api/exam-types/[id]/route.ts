import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  examTypes,
  exams,
  updateExamTypeSchema,
} from "@/lib/schema";
import { count, eq, sql } from "drizzle-orm";
import { isUniqueViolation } from "@/lib/pg-errors";

/**
 * PATCH /api/exam-types/[id]
 * Renames / rewrites / activates / deactivates an exam type (admin only).
 * Renames keep case-insensitive uniqueness; deactivation is the soft-retire
 * path for types still referenced by exams.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id } = await params;

    const existing = await db
      .select()
      .from(examTypes)
      .where(eq(examTypes.id, id))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json(
        { error: "Exam type not found" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const result = updateExamTypeSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid exam type data" },
        { status: 400 }
      );
    }

    const data = result.data;

    // Friendly duplicate check when the name is changing.
    if (data.name !== undefined && data.name !== existing[0].name) {
      const nameDupe = await db
        .select({ id: examTypes.id })
        .from(examTypes)
        .where(
          sql`lower(${examTypes.name}) = lower(${data.name}) and ${examTypes.id} <> ${id}`
        )
        .limit(1);

      if (nameDupe.length > 0) {
        return NextResponse.json(
          { error: `An exam type named "${data.name}" already exists` },
          { status: 409 }
        );
      }
    }

    const updated = await db
      .update(examTypes)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined
          ? { description: data.description || null }
          : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(eq(examTypes.id, id))
      .returning();

    return NextResponse.json(updated[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "An exam type with this name already exists" },
        { status: 409 }
      );
    }
    console.error("Update exam type error:", error);
    return NextResponse.json(
      { error: "Failed to update exam type" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/exam-types/[id]
 * Deletes an exam type (admin only) when no exam references it — the RESTRICT
 * foreign key is backed by this friendly pre-check so the UI can suggest
 * deactivation instead of surfacing a database error.
 */
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id } = await params;

    const usage = await db
      .select({ total: count(exams.id) })
      .from(exams)
      .where(eq(exams.examTypeId, id));

    if ((usage[0]?.total ?? 0) > 0) {
      return NextResponse.json(
        {
          error:
            "This exam type has exams. Deactivate it instead of deleting it.",
        },
        { status: 409 }
      );
    }

    const deleted = await db
      .delete(examTypes)
      .where(eq(examTypes.id, id))
      .returning({ id: examTypes.id });

    if (deleted.length === 0) {
      return NextResponse.json(
        { error: "Exam type not found" },
        { status: 404 }
      );
    }

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete exam type error:", error);
    return NextResponse.json(
      { error: "Failed to delete exam type" },
      { status: 500 }
    );
  }
}
