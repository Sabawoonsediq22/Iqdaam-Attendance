import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { classes, insertProgramSchema, programs, users } from "@/lib/schema";
import { asc, count, eq, sql } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { isUniqueViolation } from "@/lib/pg-errors";

/**
 * GET /api/programs
 * Lists all programs ordered by name, each with the number of classes
 * that belong to it. Available to any authenticated user (read-only).
 */
export async function GET() {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const result = await db
      .select({
        id: programs.id,
        name: programs.name,
        description: programs.description,
        createdAt: programs.createdAt,
        updatedAt: programs.updatedAt,
        classCount: count(classes.id),
      })
      .from(programs)
      .leftJoin(classes, eq(classes.programId, programs.id))
      .groupBy(programs.id)
      .orderBy(asc(programs.name));

    return NextResponse.json(result);
  } catch (error) {
    console.error("Get programs error:", error);
    return NextResponse.json(
      { error: "Failed to fetch programs" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/programs
 * Creates a program (admin only). Names are unique case-insensitively.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = insertProgramSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid program data" },
        { status: 400 }
      );
    }

    const name = result.data.name;

    // Friendly duplicate check before hitting the unique constraint.
    const nameDupe = await db
      .select({ id: programs.id })
      .from(programs)
      .where(sql`lower(${programs.name}) = lower(${name})`)
      .limit(1);

    if (nameDupe.length > 0) {
      return NextResponse.json(
        { error: `A program named "${name}" already exists` },
        { status: 409 }
      );
    }

    const newPrograms = await db
      .insert(programs)
      .values({ ...result.data, description: result.data.description || null })
      .returning();

    // Create notification for all admin users
    try {
      const adminUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "admin"));

      await createNotification(
        {
          ...notificationTemplates.programAdded(
            newPrograms[0].name,
            session.user.name
          ),
          entityId: newPrograms[0].id,
        },
        adminUsers.map((user) => user.id)
      );
    } catch (error) {
      console.error("Failed to create notification for program creation:", error);
    }

    return NextResponse.json(newPrograms[0], { status: 201 });
  } catch (error) {
    // Backstop for race conditions on the unique constraint.
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "A program with this name already exists" },
        { status: 409 }
      );
    }
    console.error("Create program error:", error);
    return NextResponse.json(
      { error: "Failed to create program" },
      { status: 500 }
    );
  }
}
