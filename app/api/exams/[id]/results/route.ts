import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { ExamServiceError, getExamResults } from "@/lib/exams/service";

/**
 * GET /api/exams/[id]/results
 * The published result list with student display names (plan §11.1).
 * Empty until the exam's results are published. Readable by any
 * authenticated user — the future Expo student app reads this endpoint
 * (plan §14.1).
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
      const results = await getExamResults(id);
      return NextResponse.json(results);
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
    console.error("Get exam results error:", error);
    return NextResponse.json(
      { error: "Failed to fetch the results" },
      { status: 500 }
    );
  }
}
