import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import {
  bulkExamMarksSchema,
} from "@/lib/schema";
import {
  ExamServiceError,
  getExamMarksGrid,
  saveExamMarks,
} from "@/lib/exams/service";
import type { MarksEntryInput } from "@/lib/exams/service";

/**
 * Normalizes the optional marks-grid body into the service's entry shape —
 * the Zod schema defaults status to "present" and trims comments.
 */
function toMarkEntries(entries: {
  studentId: string;
  marks?: number | null;
  status: string;
  comment?: string | null;
}[]): MarksEntryInput[] {
  return entries.map((entry) => ({
    studentId: entry.studentId,
    marks: entry.marks ?? null,
    status: entry.status as MarksEntryInput["status"],
    comment: entry.comment ?? null,
  }));
}

/**
 * GET /api/exams/[id]/sessions/[sessionId]/marks
 * The marks grid: the session's effective ceiling plus one row per included
 * participant, left-joined with any saved marks. Readable by any
 * authenticated user.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string; sessionId: string }> }
) {
  try {
    const session = await auth();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id, sessionId } = await context.params;

    try {
      const grid = await getExamMarksGrid(id, sessionId);
      return NextResponse.json(grid);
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
    console.error("Get exam marks grid error:", error);
    return NextResponse.json(
      { error: "Failed to fetch the marks grid" },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/exams/[id]/sessions/[sessionId]/marks
 * Bulk marks upsert (admin only): one transaction, unique(sessionId,
 * studentId) conflict target, absent/exempt forced NULL, one
 * 'marks_entered' audit per save. 409 after results publication.
 */
export async function PUT(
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

    const parsed = bulkExamMarksSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid marks payload" },
        { status: 400 }
      );
    }

    try {
      const result = await saveExamMarks(
        id,
        sessionId,
        toMarkEntries(parsed.data.entries),
        session.user.id
      );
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
    console.error("Save exam marks error:", error);
    return NextResponse.json(
      { error: "Failed to save the marks" },
      { status: 500 }
    );
  }
}
