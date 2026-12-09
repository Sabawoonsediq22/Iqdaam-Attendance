import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  examParticipants,
  examRooms,
  examSessions,
  exams,
  insertExamSessionSchema,
  normalizeExamSessionBody,
  teachers,
  users,
} from "@/lib/schema";
import { and, asc, count, eq, getTableColumns } from "drizzle-orm";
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
 * GET /api/exams/[id]/sessions
 * Lists the exam's sessions ordered for display. Readable by any
 * authenticated user; the detail bundle (GET /api/exams/[id]) also embeds
 * this list — the dedicated endpoint exists for the tabs' focused refetches.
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

    const { params } = context;
    const { id } = await params;

    const data = await db
      .select({
        ...getTableColumns(examSessions),
        room: examRooms.name,
        invigilator: teachers.name,
      })
      .from(examSessions)
      .leftJoin(examRooms, eq(examSessions.roomId, examRooms.id))
      .leftJoin(teachers, eq(examSessions.invigilatorId, teachers.id))
      .where(eq(examSessions.examId, id))
      .orderBy(asc(examSessions.sequence), asc(examSessions.createdAt));

    return NextResponse.json(data);
  } catch (error) {
    console.error("Get exam sessions error:", error);
    return NextResponse.json(
      { error: "Failed to fetch exam sessions" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/exams/[id]/sessions
 * Adds a session (paper) to the exam (admin only). Manual placements are
 * validated against the plan's hard constraints (title uniqueness, window,
 * capacity, no time overlaps within the exam, no room/invigilator
 * double-booking) before the row is written with its audit entry.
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

    if (exam.status === "cancelled" || exam.status === "completed") {
      return NextResponse.json(
        {
          error:
            exam.status === "cancelled"
              ? "A cancelled exam cannot take new sessions"
              : "A completed exam can no longer take new sessions",
        },
        { status: 409 }
      );
    }

    const body = await request.json();
    const result = insertExamSessionSchema.safeParse(
      normalizeExamSessionBody({ ...body, examId: id })
    );

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid session data" },
        { status: 400 }
      );
    }

    const data = result.data;

    // Canonical `h:mm A` storage regardless of what the picker submitted.
    const startParsed = data.startTime ? parseTime(data.startTime) : null;
    const endParsed = data.endTime ? parseTime(data.endTime) : null;
    const startTime = startParsed ? formatTime(startParsed) : null;
    const endTime = endParsed ? formatTime(endParsed) : null;

    // endTime = startTime + duration (plan §13.3 cross-field rule).
    if (startParsed && endParsed) {
      if (
        timeToMinutes(endParsed) - timeToMinutes(startParsed) !==
        data.durationMinutes
      ) {
        return NextResponse.json(
          { error: "End time must equal start time plus the duration" },
          { status: 400 }
        );
      }
    }

    // The included roster size drives the room-capacity check.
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
        sessionId: null,
        examStartDate: exam.startDate,
        examEndDate: exam.endDate,
        includedCount: rosterSize?.total ?? 0,
        candidate: {
          title: data.title,
          date: data.date || null,
          startTime,
          endTime,
          roomId: data.roomId || null,
          invigilatorId: data.invigilatorId || null,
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

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(examSessions)
        .values({
          examId: id,
          title: data.title,
          sequence: data.sequence,
          date: data.date || null,
          startTime,
          endTime,
          durationMinutes: data.durationMinutes,
          roomId: data.roomId || null,
          invigilatorId: data.invigilatorId || null,
          maxMarks: data.maxMarks ?? null,
          notes: data.notes || null,
          // Fully placed (date + start + end) at creation = scheduled.
          status:
            data.date && startTime && endTime ? "scheduled" : "unscheduled",
        })
        .returning();

      return row;
    });

    const [joined] = await db
      .select({
        ...getTableColumns(examSessions),
        room: examRooms.name,
        invigilator: teachers.name,
      })
      .from(examSessions)
      .leftJoin(examRooms, eq(examSessions.roomId, examRooms.id))
      .leftJoin(teachers, eq(examSessions.invigilatorId, teachers.id))
      .where(eq(examSessions.id, created.id));

    // Plan §3.3: the first fully-placed session publishes the v1 timetable —
    // a draft exam moves to scheduled (auto, best-effort notification).
    try {
      const advanced = await advanceExamStatusAfterPlacement(id);
      if (advanced && exam.status === "draft") {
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
      console.error("Failed to advance the exam status after placement:", error);
    }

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
        body: `A session for ${exam.title} was scheduled. Open Attendly to see the timetable.`,
        target: "exams" as const,
        targetId: id,
      }))
    );

    return NextResponse.json(joined ?? created, { status: 201 });
  } catch (error) {
    // Backstop for concurrent creates racing the per-exam title uniqueness.
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "A session with this title already exists in this exam" },
        { status: 409 }
      );
    }
    console.error("Create exam session error:", error);
    return NextResponse.json(
      { error: "Failed to create exam session" },
      { status: 500 }
    );
  }
}
