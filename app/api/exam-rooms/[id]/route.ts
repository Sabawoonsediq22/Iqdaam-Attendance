import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  examRooms,
  examSessions,
  updateExamRoomSchema,
} from "@/lib/schema";
import { count, eq, sql } from "drizzle-orm";
import { isUniqueViolation } from "@/lib/pg-errors";

/**
 * PATCH /api/exam-rooms/[id]
 * Renames / recaps / rewrites / activates / deactivates an examination room
 * (admin only). Past sessions keep the room via ON DELETE SET NULL semantics;
 * capacity changes are validated for range but never re-audit old sessions —
 * the scheduling engine always checks the *current* capacity of the roster.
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
      .from(examRooms)
      .where(eq(examRooms.id, id))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json({ error: "Room not found" }, { status: 404 });
    }

    const body = await request.json();
    const result = updateExamRoomSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid exam room data" },
        { status: 400 }
      );
    }

    const data = result.data;

    // Friendly duplicate check when the name is changing.
    if (data.name !== undefined && data.name !== existing[0].name) {
      const nameDupe = await db
        .select({ id: examRooms.id })
        .from(examRooms)
        .where(
          sql`lower(${examRooms.name}) = lower(${data.name}) and ${examRooms.id} <> ${id}`
        )
        .limit(1);

      if (nameDupe.length > 0) {
        return NextResponse.json(
          { error: `A room named "${data.name}" already exists` },
          { status: 409 }
        );
      }
    }

    const updated = await db
      .update(examRooms)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.capacity !== undefined ? { capacity: data.capacity } : {}),
        ...(data.location !== undefined
          ? { location: data.location || null }
          : {}),
        ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        updatedAt: new Date(),
      })
      .where(eq(examRooms.id, id))
      .returning();

    return NextResponse.json(updated[0]);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "A room with this name already exists" },
        { status: 409 }
      );
    }
    console.error("Update exam room error:", error);
    return NextResponse.json(
      { error: "Failed to update exam room" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/exam-rooms/[id]
 * Deletes a room (admin only) when no exam session references it — the
 * friendly pre-check backs the RESTRICT-free SET NULL FK so the UI can
 * suggest deactivation instead of silently orphaning session history.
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
      .select({ total: count(examSessions.id) })
      .from(examSessions)
      .where(eq(examSessions.roomId, id));

    if ((usage[0]?.total ?? 0) > 0) {
      return NextResponse.json(
        {
          error:
            "This room has exam sessions. Deactivate it instead of deleting it.",
        },
        { status: 409 }
      );
    }

    const deleted = await db
      .delete(examRooms)
      .where(eq(examRooms.id, id))
      .returning({ id: examRooms.id });

    if (deleted.length === 0) {
      return NextResponse.json({ error: "Room not found" }, { status: 404 });
    }

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete exam room error:", error);
    return NextResponse.json(
      { error: "Failed to delete exam room" },
      { status: 500 }
    );
  }
}
