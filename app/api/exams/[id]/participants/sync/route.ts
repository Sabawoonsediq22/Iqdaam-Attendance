import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { syncExamParticipantsSchema } from "@/lib/schema";
import { syncExamParticipants, ExamServiceError } from "@/lib/exams/service";

/**
 * POST /api/exams/[id]/participants/sync
 * Derives the roster from enrollment (admin only, plan §10.1): net-new
 * enrollments become `included` auto rows; existing rows — including manual
 * exclusions/exemptions — are never reverted. The derivation set defaults to
 * the exam's program classes (or the whole center), or the explicit
 * `classIds` in the body. Reports added/alreadyPresent counts for the toast.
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

    // An empty body is valid (default derivation set); a malformed one is not.
    let classIds: string[] | null = null;
    if (request.headers.get("content-length") !== "0") {
      const body = await request.json().catch(() => null);
      if (body !== null) {
        const result = syncExamParticipantsSchema.safeParse(body);
        if (!result.success) {
          return NextResponse.json(
            {
              error:
                result.error.issues[0]?.message ?? "Invalid sync request",
            },
            { status: 400 }
          );
        }
        classIds = result.data.classIds ?? null;
      }
    }

    const counts = await syncExamParticipants(id, classIds);

    return NextResponse.json(counts);
  } catch (error) {
    if (error instanceof ExamServiceError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error("Sync exam participants error:", error);
    return NextResponse.json(
      { error: "Failed to sync exam participants" },
      { status: 500 }
    );
  }
}
