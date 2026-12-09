import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { correctResultSchema } from "@/lib/schema";
import {
  correctExamResult,
  ExamServiceError,
} from "@/lib/exams/service";
import type { CorrectionEntryInput } from "@/lib/exams/service";
import { sendStudentPush } from "@/lib/push-notifications";

/**
 * POST /api/exams/[id]/results/[studentId]/correct
 * Authorized post-publication correction (plan §11.1, admin only): a
 * required reason plus the student's corrected marks rows; the service
 * recomputes that student's published result in the same transaction and
 * writes a 'result_corrected' audit with the before/after scores + reason.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; studentId: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { id, studentId } = await context.params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = correctResultSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid correction payload" },
        { status: 400 }
      );
    }

    const mismatched = parsed.data.entries.filter(
      (entry) => entry.studentId !== studentId
    );
    if (mismatched.length > 0) {
      return NextResponse.json(
        { error: "Every correction entry must target the URL's student" },
        { status: 400 }
      );
    }

    const entries: CorrectionEntryInput[] = parsed.data.entries.map((entry) => ({
      sessionId: entry.sessionId,
      studentId,
      marks: entry.marks ?? null,
      status: entry.status as CorrectionEntryInput["status"],
      comment: entry.comment ?? null,
    }));

    try {
      const result = await correctExamResult(
        id,
        studentId,
        { reason: parsed.data.reason, entries },
        session.user.id
      );

      await sendStudentPush({
        studentId,
        title: "Exam result corrected",
        body: "Your exam result was updated. Open Attendly to review it.",
        target: "result",
        targetId: id,
      });

      return NextResponse.json(result);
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
    console.error("Correct exam result error:", error);
    return NextResponse.json(
      { error: "Failed to correct the result" },
      { status: 500 }
    );
  }
}
