import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import {
  bulkAddExamParticipantsSchema,
} from "@/lib/schema";
import {
  bulkAddExamParticipants,
  ExamServiceError,
} from "@/lib/exams/service";

/**
 * POST /api/exams/[id]/participants/bulk
 * Adds many students to the roster in one go (admin only): individually
 * selected students and/or the full current enrollment of whole classes.
 * Already-rostered students are left untouched; the response reports
 * added/alreadyPresent counts for the toast.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id } = await params;

    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      );
    }

    const result = bulkAddExamParticipantsSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 }
      );
    }

    const counts = await bulkAddExamParticipants(id, result.data);

    return NextResponse.json(counts);
  } catch (error) {
    if (error instanceof ExamServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error("Bulk add exam participants error:", error);
    return NextResponse.json(
      { error: "Failed to add participants" },
      { status: 500 }
    );
  }
}
