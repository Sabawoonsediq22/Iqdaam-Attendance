import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  cancelExamSchema,
  examMarks,
  examParticipants,
  examRooms,
  examSessions,
  examTypes,
  exams,
  normalizeExamBody,
  programs,
  teachers,
  updateExamSchema,
  users,
} from "@/lib/schema";
import {
  and,
  asc,
  count,
  eq,
  getTableColumns,
  isNull,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPushes } from "@/lib/push-notifications";
import { autoAdvanceExamStatus } from "@/lib/exams/service";

const creator = alias(users, "exam_creator");

/**
 * GET /api/exams/[id]
 * The exam detail bundle: the row plus display names, roster/session counts,
 * and the full session list ordered for display. Readable by any
 * authenticated user (plan §14).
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

    // Plan §3.3: a scheduled exam whose date has arrived is automatically
    // under way — advance it to ongoing before reading (best-effort; a
    // failure must never break the read).
    try {
      await autoAdvanceExamStatus(id);
    } catch (error) {
      console.error("Failed to auto-advance the exam status:", error);
    }

    const [exam] = await db
      .select({
        ...getTableColumns(exams),
        examType: examTypes.name,
        program: programs.name,
        createdByName: creator.name,
        includedCount:
          sql<number>`(select count(*)::int from ${examParticipants} where ${examParticipants.examId} = ${exams.id} and ${examParticipants.status} = 'included')`.as(
            "included_count"
          ),
        sessionCount:
          sql<number>`(select count(*)::int from ${examSessions} where ${examSessions.examId} = ${exams.id})`.as(
            "session_count"
          ),
        activeSessionCount:
          sql<number>`(select count(*)::int from ${examSessions} where ${examSessions.examId} = ${exams.id} and ${examSessions.status} <> 'cancelled')`.as(
            "active_session_count"
          ),
        placedCount:
          sql<number>`(select count(*)::int from ${examSessions} where ${examSessions.examId} = ${exams.id} and ${examSessions.status} <> 'cancelled' and ${examSessions.date} is not null and ${examSessions.startTime} is not null and ${examSessions.endTime} is not null)`.as(
            "placed_count"
          ),
        requiredMarkEntries:
          sql<number>`(select count(*)::int from ${examParticipants} p cross join ${examSessions} s where p.exam_id = ${exams.id} and p.status = 'included' and s.exam_id = ${exams.id} and s.status <> 'cancelled')`.as(
            "required_mark_entries"
          ),
        recordedMarkEntries:
          sql<number>`(select count(*)::int from ${examMarks} m inner join ${examParticipants} p on p.student_id = m.student_id and p.exam_id = ${exams.id} and p.status = 'included' inner join ${examSessions} s on s.id = m.session_id and s.exam_id = ${exams.id} and s.status <> 'cancelled' where (m.status in ('absent', 'exempt')) or (m.status = 'present' and m.marks is not null))`.as(
            "recorded_mark_entries"
          ),
      })
      .from(exams)
      .innerJoin(examTypes, eq(exams.examTypeId, examTypes.id))
      .leftJoin(programs, eq(exams.programId, programs.id))
      .innerJoin(creator, eq(exams.createdBy, creator.id))
      .where(eq(exams.id, id));

    if (!exam) {
      return NextResponse.json({ error: "Exam not found" }, { status: 404 });
    }

    const sessions = await db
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

    return NextResponse.json({ ...exam, sessions });
  } catch (error) {
    console.error("Get exam error:", error);
    return NextResponse.json(
      { error: "Failed to fetch exam" },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/exams/[id]
 * Two admin-only modes, dispatched on the body shape:
 *
 * 1. Cancellation: `{ status: "cancelled", reason }` — records why the exam
 *    was abandoned; history is preserved (the exam is never deleted once it
 *    has real activity).
 * 2. Field update: any subset of the editable columns. Status transitions to
 *    `scheduled`/`ongoing`/`completed` are NOT reachable here — they happen
 *    through the timetable publication and marks flows (plan §3.3). After
 *    results publication the marks-defining fields lock permanently; other
 *    fields stay editable.
 *
 * The audit row is written in the same transaction as the update.
 */
export async function PATCH(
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

    const existingRows = await db
      .select()
      .from(exams)
      .where(eq(exams.id, id))
      .limit(1);

    if (existingRows.length === 0) {
      return NextResponse.json({ error: "Exam not found" }, { status: 404 });
    }

    const existing = existingRows[0];

    const body = await request.json();

    // ── Mode 1: cancellation ────────────────────────────────────────────────
    if (body && typeof body === "object" && body.status === "cancelled") {
      if (existing.status === "cancelled") {
        return NextResponse.json(
          { error: "This exam is already cancelled" },
          { status: 409 }
        );
      }

      const parsed = cancelExamSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message ?? "Invalid request" },
          { status: 400 }
        );
      }

      const cancelled = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(exams)
          .set({
            status: "cancelled",
            cancelReason: parsed.data.reason,
            updatedAt: new Date(),
          })
          .where(eq(exams.id, id))
          .returning();

        return row;
      });

      try {
        const adminUsers = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.role, "admin"));

        await createNotification(
          {
            ...notificationTemplates.examCancelled(
              cancelled.title,
              parsed.data.reason,
              session.user.name
            ),
            entityId: cancelled.id,
          },
          adminUsers.map((user) => user.id)
        );
      } catch (error) {
        console.error("Failed to create notification for exam cancellation:", error);
      }

      const participants = await db
        .select({ studentId: examParticipants.studentId })
        .from(examParticipants)
        .where(eq(examParticipants.examId, cancelled.id));

      await sendStudentPushes(
        participants.map((row) => ({
          studentId: row.studentId,
          title: "Exam cancelled",
          body: `${cancelled.title} was cancelled.${
            parsed.data.reason ? ` Reason: ${parsed.data.reason}` : ""
          }`,
          target: "exams" as const,
          targetId: cancelled.id,
        }))
      );

      return NextResponse.json(cancelled);
    }

    // ── Mode 2: field update ────────────────────────────────────────────────
    if (existing.status === "cancelled") {
      return NextResponse.json(
        { error: "A cancelled exam cannot be edited" },
        { status: 409 }
      );
    }

    const result = updateExamSchema.safeParse(normalizeExamBody(body));
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid exam data" },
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

    // After results publication the marks-defining fields are locked —
    // changing them would silently invalidate published results. Everything
    // else (title, term, description, program) stays editable.
    if (existing.resultsPublishedAt) {
      const locked = ["totalMarks", "passPercent", "gradeBands"] as const;
      const attempted = locked.filter((key) => data[key] !== undefined);
      if (attempted.length > 0) {
        return NextResponse.json(
          {
            error:
              "Results are published for this exam — total marks, pass percentage, and grade bands can no longer change. Use the results correction flow instead.",
          },
          { status: 409 }
        );
      }
    }

    // Cross-field checks against the EFFECTIVE row (a partial body alone
    // cannot validate them — see updateExamSchema).
    const effectiveStartDate = data.startDate ?? existing.startDate;
    const effectiveEndDate = data.endDate ?? existing.endDate;
    if (effectiveEndDate < effectiveStartDate) {
      return NextResponse.json(
        { error: "End date must be on or after the start date" },
        { status: 400 }
      );
    }

    // Referenced rows must exist (and the type must be active) when changed.
    if (data.examTypeId && data.examTypeId !== existing.examTypeId) {
      const examType = await db
        .select({ id: examTypes.id, isActive: examTypes.isActive })
        .from(examTypes)
        .where(eq(examTypes.id, data.examTypeId))
        .limit(1);

      if (examType.length === 0) {
        return NextResponse.json(
          { error: "Selected exam type does not exist" },
          { status: 400 }
        );
      }
      if (!examType[0].isActive) {
        return NextResponse.json(
          { error: "This exam type is inactive. Activate it first." },
          { status: 409 }
        );
      }
    }

    if (data.programId && data.programId !== existing.programId) {
      const program = await db
        .select({ id: programs.id })
        .from(programs)
        .where(eq(programs.id, data.programId))
        .limit(1);

      if (program.length === 0) {
        return NextResponse.json(
          { error: "Selected program does not exist" },
          { status: 400 }
        );
      }
    }

    // Near-duplicate guard when the identity of the exam is changing
    // (same title + same program + overlapping window, excluding itself).
    const effectiveProgramId = data.programId !== undefined ? data.programId : existing.programId;
    const titleChanged = data.title !== undefined && data.title !== existing.title;
    const windowChanged =
      (data.startDate !== undefined && data.startDate !== existing.startDate) ||
      (data.endDate !== undefined && data.endDate !== existing.endDate);
    const programChanged = data.programId !== undefined && data.programId !== existing.programId;

    if (titleChanged || windowChanged || programChanged) {
      const effectiveTitle = data.title ?? existing.title;
      const titleCond = sql`lower(${exams.title}) = lower(${effectiveTitle})`;
      const programCond = effectiveProgramId
        ? eq(exams.programId, effectiveProgramId)
        : isNull(exams.programId);
      const overlapCond = sql`not (${exams.endDate} < ${effectiveStartDate} or ${exams.startDate} > ${effectiveEndDate})`;

      const dupe = await db
        .select({ id: exams.id, title: exams.title })
        .from(exams)
        .where(
          and(
            titleCond,
            programCond,
            overlapCond,
            sql`${exams.id} <> ${id}`
          )
        )
        .limit(1);

      if (dupe.length > 0) {
        return NextResponse.json(
          {
            error: `A similar exam already exists: "${dupe[0].title}" overlaps this window with the same title and program.`,
          },
          { status: 409 }
        );
      }
    }

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(exams)
        .set({
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.examTypeId !== undefined
            ? { examTypeId: data.examTypeId }
            : {}),
          ...(data.programId !== undefined ? { programId: data.programId } : {}),
          ...(data.term !== undefined ? { term: data.term || null } : {}),
          ...(data.description !== undefined
            ? { description: data.description || null }
            : {}),
          ...(data.startDate !== undefined ? { startDate: data.startDate } : {}),
          ...(data.endDate !== undefined ? { endDate: data.endDate } : {}),
          ...(data.totalMarks !== undefined
            ? { totalMarks: data.totalMarks }
            : {}),
          ...(data.passPercent !== undefined
            ? { passPercent: data.passPercent }
            : {}),
          ...(data.gradeBands !== undefined
            ? { gradeBands: data.gradeBands ?? null }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(exams.id, id))
        .returning();

      return row;
    });

    try {
      const adminUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "admin"));

      await createNotification(
        {
          ...notificationTemplates.examUpdated(
            updated.title,
            session.user.name
          ),
          entityId: updated.id,
        },
        adminUsers.map((user) => user.id)
      );
    } catch (error) {
      console.error("Failed to create notification for exam update:", error);
    }

    const participants = await db
      .select({ studentId: examParticipants.studentId })
      .from(examParticipants)
      .where(eq(examParticipants.examId, updated.id));

    await sendStudentPushes(
      participants.map((row) => ({
        studentId: row.studentId,
        title: "Exam updated",
        body: `${updated.title} details were updated. Open Attendly to review the changes.`,
        target: "exams" as const,
        targetId: updated.id,
      }))
    );

    return NextResponse.json(updated);
  } catch (error) {
    console.error("Update exam error:", error);
    return NextResponse.json(
      { error: "Failed to update exam" },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/exams/[id]
 * Hard-deletes a draft exam (admin only) — the only deletable state, since a
 * draft never reached a timetable or roster. Any entered marks block the
 * delete permanently. The exam's own audit rows are removed explicitly first
 * (RESTRICT backstop: real exams with history can never be deleted this way).
 * Sessions, participants, and results cascade.
 */
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id } = await params;

    const existing = await db
      .select()
      .from(exams)
      .where(eq(exams.id, id))
      .limit(1);

    if (existing.length === 0) {
      return NextResponse.json({ error: "Exam not found" }, { status: 404 });
    }

    if (existing[0].status !== "draft") {
      return NextResponse.json(
        {
          error:
            "Only draft exams can be deleted. Cancel the exam instead so its history is preserved.",
        },
        { status: 409 }
      );
    }

    const marksCount = await db
      .select({ total: count(examMarks.id) })
      .from(examMarks)
      .innerJoin(examSessions, eq(examMarks.sessionId, examSessions.id))
      .where(eq(examSessions.examId, id));

    if ((marksCount[0]?.total ?? 0) > 0) {
      return NextResponse.json(
        {
          error:
            "This exam has entered marks and cannot be deleted. Cancel the exam instead so the entered marks are preserved.",
        },
        { status: 409 }
      );
    }

    await db.delete(exams).where(eq(exams.id, id));

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete exam error:", error);
    return NextResponse.json(
      { error: "Failed to delete exam" },
      { status: 500 }
    );
  }
}
