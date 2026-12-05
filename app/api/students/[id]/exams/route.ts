import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { classScope, studentIdInScope } from "@/lib/guard";
import { db } from "@/lib/db";
import { students } from "@/lib/schema";
import { and, eq } from "drizzle-orm";
import { ExamServiceError, getStudentExamHistory } from "@/lib/exams/service";

/**
 * GET /api/students/[id]/exams
 * The student's exam history (plan §10.3): every exam they are rostered on
 * with their participant status and published result, if any. Backed by
 * getStudentExamHistory (lib/exams/service.ts) so the same function can
 * serve the Expo student app later (plan §14.1) — do not inline queries here.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { params } = context;
    const { id } = await params;

    // Same class scoping as GET /api/students/[id]: a teacher may only read
    // the exam history of a student enrolled in one of their classes.
    const scope = await classScope(session);
    const scoped = studentIdInScope(students.id, scope);
    if (scoped) {
      const allowed = await db
        .select({ id: students.id })
        .from(students)
        .where(and(eq(students.id, id), scoped))
        .limit(1);
      if (allowed.length === 0) {
        return NextResponse.json(
          { error: "You do not have access to this student" },
          { status: 403 }
        );
      }
    }

    return NextResponse.json(await getStudentExamHistory(id));
  } catch (error) {
    if (error instanceof ExamServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error("Get student exam history error:", error);
    return NextResponse.json(
      { error: "Failed to fetch exam history" },
      { status: 500 }
    );
  }
}
