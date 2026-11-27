import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { exams, examResults } from "@/lib/schema";
import { getRequestStudent } from "@/lib/student-auth";

/** GET /api/student/exams/[id]/result — only this student's published result. */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: examId } = await context.params;
    const rows = await db
      .select({
        examId: examResults.examId,
        examTitle: exams.title,
        obtained: examResults.obtained,
        percent: examResults.percent,
        grade: examResults.grade,
        passed: examResults.passed,
        totalSessions: examResults.totalSessions,
        absentSessions: examResults.absentSessions,
        publishedAt: examResults.publishedAt,
      })
      .from(examResults)
      .innerJoin(exams, eq(examResults.examId, exams.id))
      .where(
        and(
          eq(examResults.examId, examId),
          eq(examResults.studentId, student.id)
        )
      )
      .limit(1);

    if (rows.length === 0) {
      return NextResponse.json({ error: "Result not found" }, { status: 404 });
    }

    return NextResponse.json({
      ...rows[0],
      publishedAt: rows[0].publishedAt.toISOString(),
    });
  } catch {
    return NextResponse.json({ error: "Failed to load result" }, { status: 500 });
  }
}
