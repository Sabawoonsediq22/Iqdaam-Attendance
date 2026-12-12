import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { examMarks, examSessions, exams, examResults } from "@/lib/schema";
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

    // Per-session breakdown: each paper's title, this student's mark, and the
    // attendance status for that session (absent/exempt have no mark).
    const sessionRows = await db
      .select({ id: examSessions.id, title: examSessions.title })
      .from(examSessions)
      .where(
        and(
          eq(examSessions.examId, examId),
          ne(examSessions.status, "cancelled")
        )
      )
      .orderBy(asc(examSessions.sequence), asc(examSessions.createdAt));

    const markRows =
      sessionRows.length > 0
        ? await db
            .select({
              sessionId: examMarks.sessionId,
              marks: examMarks.marks,
              status: examMarks.status,
            })
            .from(examMarks)
            .where(
              and(
                eq(examMarks.studentId, student.id),
                inArray(
                  examMarks.sessionId,
                  sessionRows.map((session) => session.id)
                )
              )
            )
        : [];

    const markBySession = new Map(markRows.map((row) => [row.sessionId, row]));

    const sessions = sessionRows.map((session) => {
      const mark = markBySession.get(session.id);
      return {
        title: session.title,
        obtained: mark?.marks ?? null,
        status: mark?.status ?? "present",
      };
    });

    return NextResponse.json({
      ...rows[0],
      sessions,
      publishedAt: rows[0].publishedAt.toISOString(),
    });
  } catch {
    return NextResponse.json({ error: "Failed to load result" }, { status: 500 });
  }
}
