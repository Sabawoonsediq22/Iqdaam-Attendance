import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  examMarks,
  examParticipants,
  examRooms,
  examSessions,
  exams,
  normalizeExamSessionBody,
  teachers,
  updateExamSessionSchema,
  users,
} from "@/lib/schema";
import { and, count, eq, getTableColumns } from "drizzle-orm";
import { isUniqueViolation } from "@/lib/pg-errors";
import {
  ExamServiceError,
  advanceExamStatusAfterPlacement,
  validateSessionPlacement,
} from "@/lib/exams/service";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPushes } from "@/lib/push-notifications";
import { formatTime, parseTime, timeToMinutes } from "@/lib/time";

/**
 * PATCH /api/exams/[id]/sessions/[sessionId]
 * Two admin-only modes, dispatched on the body shape:
 *
 * 1. Cancellation: `{ status: "cancelled", note? }` — a session with entered
 *    marks cannot be deleted, so cancellation is the history-preserving path.
 * 2. Field update: title, sequence, schedule, room, invigilator, marks
 *    ceiling, notes — re-validated against the hard constraints (excluding
 *    itself). `maxMarks` locks permanently once results are published.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; sessionId: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id, sessionId } = await params;

    const [exam] = await db
      .select({
        id: exams.id,
        title: exams.title,
        startDate: exams.startDate,
        endDate: exams.endDate,
        status: exams.status,
        resultsPublishedAt: exams.resultsPublishedAt,
      })
      .from(exams)
      .where(eq(exams.id, id));

    if (!exam) {
      return NextResponse.json({ error: "Exam not found" }, { status: 404 });
    }

    const existingRows = await db
      .select()
      .from(examSessions)
      .where(
        and(eq(examSessions.id, sessionId), eq(examSessions.examId, id))
      )
      .limit(1);

    if (existingRows.length === 0) {
      return NextResponse.json(
        { error: "Session not found" },
        { status: 404 }
      );
    }

    const existing = existingRows[0];

    const body = await request.json();

    // ── Mode 1: cancellation ────────────────────────────────────────────────
    if (body && typeof body === "object" && body.status === "cancelled") {
      if (existing.status === "cancelled") {
        return NextResponse.json(
          { error: "This session is already cancelled" },
          { status: 409 }
        );
      }

      const cancelled = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(examSessions)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(eq(examSessions.id, sessionId))
          .returning();

        return row;
      });

      const participants = await db
        .select({ studentId: examParticipants.studentId })
        .from(examParticipants)
        .where(
          and(
            eq(examParticipants.examId, id),
            eq(examParticipants.status, "included")
          )
        );

      await sendStudentPushes(
        participants.map((row) => ({
          studentId: row.studentId,
          title: "Exam session cancelled",
          body: `A session for ${exam.title} was cancelled.`,
          target: "exams" as const,
          targetId: id,
        }))
      );

      return NextResponse.json(cancelled);
    }

    // ── Mode 2: field update ────────────────────────────────────────────────
    if (exam.status === "cancelled") {
      return NextResponse.json(
        { error: "A session of a cancelled exam cannot be edited" },
        { status: 409 }
      );
    }

    const result = updateExamSessionSchema.safeParse(
      normalizeExamSessionBody(body)
    );

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid session data" },
        { status: 400 }
      );
    }

    const data = result.data;

    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { error: "No changes were provided" },
        { status: 400 }
      );
    }

    // Once results are published the marks ceiling is locked — changing it
    // would silently invalidate the published aggregates.
    if (exam.resultsPublishedAt && data.maxMarks !== undefined) {
      return NextResponse.json(
        {
          error:
            "Results are published for this exam — the session's max marks can no longer change. Use the results correction flow instead.",
        },
        { status: 409 }
      );
    }

    // Effective values (partial body merged onto the existing row).
    const effective = {
      title: data.title ?? existing.title,
      date: data.date !== undefined ? data.date || null : existing.date,
      startTime:
        data.startTime !== undefined
          ? data.startTime
            ? formatTime(parseTime(data.startTime)!)
            : null
          : existing.startTime,
      endTime:
        data.endTime !== undefined
          ? data.endTime
            ? formatTime(parseTime(data.endTime)!)
            : null
          : existing.endTime,
      durationMinutes: data.durationMinutes ?? existing.durationMinutes,
      roomId:
        data.roomId !== undefined ? data.roomId || null : existing.roomId,
      invigilatorId:
        data.invigilatorId !== undefined
          ? data.invigilatorId || null
          : existing.invigilatorId,
    };

    // endTime = startTime + duration when both are present.
    if (effective.startTime && effective.endTime) {
      const startMin = timeToMinutes(parseTime(effective.startTime)!);
      const endMin = timeToMinutes(parseTime(effective.endTime)!);
      if (endMin - startMin !== effective.durationMinutes) {
        return NextResponse.json(
          { error: "End time must equal start time plus the duration" },
          { status: 400 }
        );
      }
    }

    const [rosterSize] = await db
      .select({ total: count(examParticipants.id) })
      .from(examParticipants)
      .where(
        and(
          eq(examParticipants.examId, id),
          eq(examParticipants.status, "included")
        )
      );

    try {
      await validateSessionPlacement({
        examId: id,
        sessionId,
        examStartDate: exam.startDate,
        examEndDate: exam.endDate,
        includedCount: rosterSize?.total ?? 0,
        candidate: {
          title: effective.title,
          date: effective.date,
          startTime: effective.startTime,
          endTime: effective.endTime,
          roomId: effective.roomId,
          invigilatorId: effective.invigilatorId,
        },
      });
    } catch (error) {
      if (error instanceof ExamServiceError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status }
        );
      }
      throw error;
    }

    // Session status follows placed-ness: a fully placed paper (date +
    // start + end) is scheduled, an unplaced one is unscheduled. Never
    // touch completed/cancelled — those are set by marks and cancellation.
    const fullyPlaced = Boolean(
      effective.date && effective.startTime && effective.endTime
    );
    const nextStatus =
      existing.status === "completed" || existing.status === "cancelled"
        ? existing.status
        : fullyPlaced
          ? "scheduled"
          : "unscheduled";

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(examSessions)
        .set({
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.sequence !== undefined ? { sequence: data.sequence } : {}),
          ...(data.date !== undefined ? { date: data.date || null } : {}),
          ...(data.startTime !== undefined
            ? { startTime: effective.startTime }
            : {}),
          ...(data.endTime !== undefined
            ? { endTime: effective.endTime }
            : {}),
          ...(data.durationMinutes !== undefined
            ? { durationMinutes: data.durationMinutes }
            : {}),
          ...(data.roomId !== undefined ? { roomId: data.roomId || null } : {}),
          ...(data.invigilatorId !== undefined
            ? { invigilatorId: data.invigilatorId || null }
            : {}),
          ...(data.maxMarks !== undefined
            ? { maxMarks: data.maxMarks ?? null }
            : {}),
          ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
          status: nextStatus,
          updatedAt: new Date(),
        })
        .where(eq(examSessions.id, sessionId))
        .returning();

      return row;
    });

    // Plan §3.3: when this update fully places the session (date + start +
    // end), a draft exam's timetable is defined — move it to scheduled
    // (auto, best-effort notification).
    if (exam.status === "draft" && nextStatus === "scheduled") {
      try {
        const advanced = await advanceExamStatusAfterPlacement(id);
        if (advanced) {
          const [placedCount] = await db
            .select({ total: count(examSessions.id) })
            .from(examSessions)
            .where(eq(examSessions.examId, id));
          const adminUsers = await db
            .select({ id: users.id })
            .from(users)
            .where(eq(users.role, "admin"));
          if (adminUsers.length > 0) {
            await createNotification(
              {
                ...notificationTemplates.examScheduled(
                  exam.title,
                  placedCount?.total ?? 1,
                  session.user.name
                ),
                entityId: id,
              },
              adminUsers.map((user) => user.id)
            );
          }
        }
      } catch (error) {
        console.error(
          "Failed to advance the exam status after placement:",
          error
        );
      }
    }

    const [joined] = await db
      .select({
        ...getTableColumns(examSessions),
        room: examRooms.name,
        invigilator: teachers.name,
      })
      .from(examSessions)
      .leftJoin(examRooms, eq(examSessions.roomId, examRooms.id))
      .leftJoin(teachers, eq(examSessions.invigilatorId, teachers.id))
      .where(eq(examSessions.id, sessionId));

    const participants = await db
      .select({ studentId: examParticipants.studentId })
      .from(examParticipants)
      .where(
        and(
          eq(examParticipants.examId, id),
          eq(examParticipants.status, "included")
        )
      );

    await sendStudentPushes(
      participants.map((row) => ({
        studentId: row.studentId,
        title: "Exam timetable updated",
        body: `The timetable for ${exam.title} was updated. Open Attendly to review it.`,
        target: "exams" as const,
        targetId: id,
      }))
    );

    return NextResponse.json(joined ?? updated);
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "A session with this title already exists in this exam" },
        { status: 409 }
      );
    }
    console.error("Update exam session error:", error);
    return NextResponse.json(
      { error: "Failed to update exam session" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/exams/[id]/sessions/[sessionId]
 * Removes a session (admin only) — but only while no marks reference it.
 * A session with marks is cancelled instead, so the marks history survives.
 */
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string; sessionId: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id, sessionId } = await params;

    const existing = await db
      .select({ id: examSessions.id, title: examSessions.title })
      .from(examSessions)
      .where(
        and(eq(examSessions.id, sessionId), eq(examSessions.examId, id))
      )
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json(
        { error: "Session not found" },
        { status: 404 }
      );
    }

    const marksCount = await db
      .select({ total: count(examMarks.id) })
      .from(examMarks)
      .where(eq(examMarks.sessionId, sessionId));

    if ((marksCount[0]?.total ?? 0) > 0) {
      return NextResponse.json(
        {
          error:
            "This session has entered marks and cannot be deleted. Cancel it instead so the marks history is preserved.",
        },
        { status: 409 }
      );
    }

    await db.delete(examSessions).where(eq(examSessions.id, sessionId));

    const participants = await db
      .select({ studentId: examParticipants.studentId })
      .from(examParticipants)
      .where(
        and(
          eq(examParticipants.examId, id),
          eq(examParticipants.status, "included")
        )
      );

    await sendStudentPushes(
      participants.map((row) => ({
        studentId: row.studentId,
        title: "Exam timetable updated",
        body: "A session was removed from an exam timetable. Open Attendly to review it.",
        target: "exams" as const,
        targetId: id,
      }))
    );

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete exam session error:", error);
    return NextResponse.json(
      { error: "Failed to delete exam session" },
      { status: 500 }
    );
  }
}
