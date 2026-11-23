import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { schedulePlacementSchema } from "@/lib/schema";
import {
  ExamServiceError,
  validateSessionMove,
} from "@/lib/exams/service";

/**
 * POST /api/exams/[id]/sessions/[sessionId]/validate
 * Conflict-checks ONE manual placement change against the exam's current
 * timetable before save (plan §8.1 entry point 2) — the same shared
 * validator the generator and Apply use, so the manual editor obeys
 * identical rules by construction. Pure check: nothing is written.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; sessionId: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { id, sessionId } = await context.params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = schedulePlacementSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid placement" },
        { status: 400 }
      );
    }

    if (parsed.data.sessionId !== sessionId) {
      return NextResponse.json(
        { error: "The placement must target the URL's session" },
        { status: 400 }
      );
    }

    try {
      const result = await validateSessionMove(id, parsed.data);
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
    console.error("Validate session placement error:", error);
    return NextResponse.json(
      { error: "Failed to validate the placement" },
      { status: 500 }
    );
  }
}
