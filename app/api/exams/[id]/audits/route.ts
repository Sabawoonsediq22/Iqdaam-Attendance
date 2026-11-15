import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { ExamServiceError, getExamAudits } from "@/lib/exams/service";

/**
 * GET /api/exams/[id]/audits
 * The exam's append-only audit trail, newest first (plan §11.1): actor
 * names, notes, and the changed-field snapshots. Readable by any
 * authenticated user.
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

    const { id } = await context.params;

    try {
      const audits = await getExamAudits(id);
      return NextResponse.json(audits);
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
    console.error("Get exam audits error:", error);
    return NextResponse.json(
      { error: "Failed to fetch the audit history" },
      { status: 500 }
    );
  }
}
