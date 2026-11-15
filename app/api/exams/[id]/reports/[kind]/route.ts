import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
  EXAM_REPORT_KINDS,
  ExamServiceError,
  getExamReport,
} from "@/lib/exams/service";
import type { ExamReportKind } from "@/lib/exams/service";

/**
 * GET /api/exams/[id]/reports/[kind]
 * Assembles one of the nine exam reports (plan §15.1) as a plain table —
 * the client exports it via lib/report-export.ts (CSV/Excel/PDF) or prints
 * it. Optional filters: classId (class-schedule), studentId
 * (student-schedule). Readable by any authenticated user.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; kind: string }> }
) {
  try {
    const session = await auth();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id, kind } = await context.params;

    if (!(EXAM_REPORT_KINDS as readonly string[]).includes(kind)) {
      return NextResponse.json(
        {
          error: `Unknown report "${kind}" — expected one of: ${EXAM_REPORT_KINDS.join(", ")}`,
        },
        { status: 404 }
      );
    }

    const classId = request.nextUrl.searchParams.get("classId") ?? undefined;
    const studentId = request.nextUrl.searchParams.get("studentId") ?? undefined;

    try {
      const table = await getExamReport(id, kind as ExamReportKind, {
        classId: classId || undefined,
        studentId: studentId || undefined,
      });
      return NextResponse.json(table);
    } catch (error) {
      if (error instanceof ExamServiceError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status }
        );
      }
      throw error;
    }
  } catch (error) {
    console.error("Get exam report error:", error);
    return NextResponse.json(
      { error: "Failed to generate the report" },
      { status: 500 }
    );
  }
}
