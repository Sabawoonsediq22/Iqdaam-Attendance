import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { generateScheduleSchema } from "@/lib/schema";
import {
  ExamServiceError,
  generateExamSchedule,
} from "@/lib/exams/service";

/**
 * POST /api/exams/[id]/schedule/generate
 * Runs the Smart Scheduling engine and returns a PROPOSAL (plan §5.1 step
 * 5). Nothing is persisted except the merged schedulingPrefs so a later
 * regeneration reproduces intent — the timetable itself is only written by
 * the apply endpoint. Admin only.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session || session.user.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id } = await params;

    let body: unknown = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const result = generateScheduleSchema.safeParse(body ?? {});
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid scheduling preferences" },
        { status: 400 }
      );
    }

    try {
      const proposal = await generateExamSchedule(id, result.data);
      return NextResponse.json(proposal);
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
    console.error("Generate exam schedule error:", error);
    return NextResponse.json(
      { error: "Failed to generate the timetable" },
      { status: 500 }
    );
  }
}
