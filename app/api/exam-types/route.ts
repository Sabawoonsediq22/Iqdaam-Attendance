import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  examTypes,
  exams,
  insertExamTypeSchema,
} from "@/lib/schema";
import { asc, count, eq, getTableColumns, sql } from "drizzle-orm";
import { isUniqueViolation } from "@/lib/pg-errors";

/**
 * GET /api/exam-types
 * Lists all exam types ordered by name, each with the number of exams that
 * belong to it. Available to any authenticated user (read-only), mirroring
 * /api/programs. `?activeOnly=true` hides inactive types (create-exam form).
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
        ...getTableColumns(examTypes),
        examCount: count(exams.id),
      })
      .from(examTypes)
      .leftJoin(exams, eq(exams.examTypeId, examTypes.id))
      .where(activeOnly ? eq(examTypes.isActive, true) : undefined)
      .groupBy(examTypes.id)
      .orderBy(asc(examTypes.name));

    return NextResponse.json(result);
  } catch (error) {
    console.error("Get exam types error:", error);
    return NextResponse.json(
      { error: "Failed to fetch exam types" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/exam-types
 * Creates an exam type (admin only). Names are unique case-insensitively.
 * Configuration changes are not notified (mirrors expense categories).
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = insertExamTypeSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid exam type data" },
        { status: 400 }
      );
    }

    const name = result.data.name;

    // Friendly duplicate check before hitting the unique constraint.
    const nameDupe = await db
      .select({ id: examTypes.id })
      .from(examTypes)
      .where(sql`lower(${examTypes.name}) = lower(${name})`)
      .limit(1);

    if (nameDupe.length > 0) {
      return NextResponse.json(
        { error: `An exam type named "${name}" already exists` },
        { status: 409 }
      );
    }

    const newExamTypes = await db
      .insert(examTypes)
      .values({ ...result.data, description: result.data.description || null })
      .returning();

    return NextResponse.json(newExamTypes[0], { status: 201 });
  } catch (error) {
    // Backstop for race conditions on the unique constraint.
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "An exam type with this name already exists" },
        { status: 409 }
      );
    }
    console.error("Create exam type error:", error);
    return NextResponse.json(
      { error: "Failed to create exam type" },
      { status: 500 }
    );
  }
}
