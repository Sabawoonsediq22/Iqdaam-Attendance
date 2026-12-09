import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { and, count, eq, inArray } from "drizzle-orm";
import {
  examMarks,
  examParticipants,
  examSessions,
  exams,
  examParticipantUpdateSchema,
} from "@/lib/schema";
import { sendStudentPush } from "@/lib/push-notifications";

/**
 * PATCH /api/exams/[id]/participants/[pid]
 * Individual roster control (admin only, plan §10.2):
 * - `excluded` — vanishes from sessions, marks grids, conflicts, capacity.
 * - `exempt` — listed on rosters/results as exempt; never scheduled.
 * - `included` — back on the roster (no note required).
 * Exclusions and exemptions REQUIRE a note (why is recorded on the row).
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; pid: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id, pid } = await params;

    const [exam] = await db
      .select({ id: exams.id, status: exams.status, title: exams.title })
      .from(exams)
      .where(eq(exams.id, id));

    if (!exam) {
      return NextResponse.json({ error: "Exam not found" }, { status: 404 });
    }

    if (exam.status === "cancelled" || exam.status === "completed") {
      return NextResponse.json(
        {
          error:
            exam.status === "cancelled"
              ? "A cancelled exam's roster can no longer change"
              : "A completed exam's roster can no longer change",
        },
        { status: 409 }
      );
    }

    const existing = await db
      .select()
      .from(examParticipants)
      .where(and(eq(examParticipants.id, pid), eq(examParticipants.examId, id)))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json(
        { error: "Participant not found" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const result = examParticipantUpdateSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 }
      );
    }

    const { status, note } = result.data;

    // Exclusions/exemptions must carry a reason — it is displayed on the
    // roster and survives re-syncs.
    if (
      (status === "excluded" || status === "exempt") &&
      !(note && note.trim().length >= 3)
    ) {
      return NextResponse.json(
        {
          error:
            status === "excluded"
              ? "A reason is required to exclude a participant"
              : "A reason is required to exempt a participant",
        },
        { status: 400 }
      );
    }

    const [updated] = await db
      .update(examParticipants)
      .set({
        status,
        note:
          status === "included"
            ? // Re-including clears the exclusion/exemption note.
              null
            : note!.trim(),
      })
      .where(eq(examParticipants.id, pid))
      .returning();

    // Backfill the marks-row status for this exam's sessions that already
    // have a marks-grid row for this student (exempt → 'exempt',
    // re-included → 'present'). Marks VALUES are never touched here — that
    // is the marks flow's job. Other exams' marks rows are not affected.
    if (status !== "excluded") {
      await db
        .update(examMarks)
        .set({ status: status === "exempt" ? "exempt" : "present" })
        .where(
          and(
            eq(examMarks.studentId, updated.studentId),
            inArray(
              examMarks.sessionId,
              db
                .select({ id: examSessions.id })
                .from(examSessions)
                .where(eq(examSessions.examId, id))
            )
          )
        );
    }

    await sendStudentPush({
      studentId: updated.studentId,
      title: "Exam roster updated",
      body: `Your status for ${exam.title} is now ${updated.status}.`,
      target: "exams",
      targetId: id,
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error("Update exam participant error:", error);
    return NextResponse.json(
      { error: "Failed to update participant" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/exams/[id]/participants/[pid]
 * Removes a MANUALLY added participant (admin only) — auto rows are managed
 * by sync/exclusion, never deleted. A participant with entered marks is
 * rejected so marks history stays consistent.
 */
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string; pid: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id, pid } = await params;

    const existing = await db
      .select()
      .from(examParticipants)
      .where(and(eq(examParticipants.id, pid), eq(examParticipants.examId, id)))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json(
        { error: "Participant not found" },
        { status: 404 }
      );
    }

    if (existing[0].source === "auto") {
      return NextResponse.json(
        {
          error:
            "Legacy enrollment-derived participants cannot be deleted — exclude them instead.",
        },
        { status: 409 }
      );
    }

    const marksCount = await db
      .select({ total: count(examMarks.id) })
      .from(examMarks)
      .where(
        and(
          eq(examMarks.studentId, existing[0].studentId),
          inArray(
            examMarks.sessionId,
            db
              .select({ id: examSessions.id })
              .from(examSessions)
              .where(eq(examSessions.examId, id))
          )
        )
      );

    if ((marksCount[0]?.total ?? 0) > 0) {
      return NextResponse.json(
        { error: "This participant has entered marks — exclude them instead." },
        { status: 409 }
      );
    }

    await db
      .delete(examParticipants)
      .where(eq(examParticipants.id, pid));

    await sendStudentPush({
      studentId: existing[0].studentId,
      title: "Exam roster updated",
      body: "You were removed from an exam roster.",
      target: "exams",
      targetId: id,
    });

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete exam participant error:", error);
    return NextResponse.json(
      { error: "Failed to remove participant" },
      { status: 500 }
    );
  }
}
