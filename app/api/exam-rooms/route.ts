import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  examRooms,
  examSessions,
  insertExamRoomSchema,
} from "@/lib/schema";
import { asc, count, eq, getTableColumns, sql } from "drizzle-orm";
import { isUniqueViolation } from "@/lib/pg-errors";

/**
 * GET /api/exam-rooms
 * Lists all examination rooms ordered by name, each with the number of exam
 * sessions that reference it. Available to any authenticated user
 * (read-only), mirroring /api/programs. `?activeOnly=true` hides inactive
 * rooms (scheduling resource selection).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const activeOnly =
      request.nextUrl.searchParams.get("activeOnly") === "true";

    const result = await db
      .select({
        ...getTableColumns(examRooms),
        sessionCount: count(examSessions.id),
      })
      .from(examRooms)
      .leftJoin(examSessions, eq(examSessions.roomId, examRooms.id))
      .where(activeOnly ? eq(examRooms.isActive, true) : undefined)
      .groupBy(examRooms.id)
      .orderBy(asc(examRooms.name));

    return NextResponse.json(result);
  } catch (error) {
    console.error("Get exam rooms error:", error);
    return NextResponse.json(
      { error: "Failed to fetch exam rooms" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/exam-rooms
 * Creates an examination room (admin only). Names are unique
 * case-insensitively.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = insertExamRoomSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid exam room data" },
        { status: 400 }
      );
    }

    const name = result.data.name;

    // Friendly duplicate check before hitting the unique constraint.
    const nameDupe = await db
      .select({ id: examRooms.id })
      .from(examRooms)
      .where(sql`lower(${examRooms.name}) = lower(${name})`)
      .limit(1);

    if (nameDupe.length > 0) {
      return NextResponse.json(
        { error: `A room named "${name}" already exists` },
        { status: 409 }
      );
    }

    const newRooms = await db
      .insert(examRooms)
      .values({
        ...result.data,
        location: result.data.location || null,
        notes: result.data.notes || null,
      })
      .returning();

    return NextResponse.json(newRooms[0], { status: 201 });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "A room with this name already exists" },
        { status: 409 }
      );
    }
    console.error("Create exam room error:", error);
    return NextResponse.json(
      { error: "Failed to create exam room" },
      { status: 500 }
    );
  }
}
