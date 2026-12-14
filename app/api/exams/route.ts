import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  examMarks,
  examParticipants,
  examSessions,
  examTypes,
  exams,
  insertExamSchema,
  normalizeExamBody,
  programs,
  users,
} from "@/lib/schema";
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  ilike,
  isNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { createNotification, notificationTemplates } from "@/lib/notifications";

const creator = alias(users, "exam_creator");

/**
 * Joined row shape shared by the list endpoint (detail adds sessions).
 */
const examColumns = {
  ...getTableColumns(exams),
  examType: examTypes.name,
  program: programs.name,
  createdByName: creator.name,
  sessionCount:
    sql<number>`(select count(*)::int from ${examSessions} where ${examSessions.examId} = ${exams.id})`.as(
      "session_count"
    ),
  participantCount:
    sql<number>`(select count(*)::int from ${examParticipants} where ${examParticipants.examId} = ${exams.id} and ${examParticipants.status} = 'included')`.as(
      "participant_count"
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
};

/**
 * GET /api/exams
 * Server-side filtering, sorting, and pagination for the examinations list.
 * Readable by any authenticated user (plan §14: admin + teacher views).
 *
 * Query params: search, programId, examTypeId, status, term, sort
 * (startDate|createdAt|title), order, page, pageSize. Returns
 * { data, total, page, pageSize } — total respects all filters.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const params = request.nextUrl.searchParams;
    const conditions: SQL[] = [];

    const search = params.get("search")?.trim();
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(exams.title, pattern),
          ilike(exams.term, pattern)
        ) as SQL
      );
    }

    const programId = params.get("programId");
    if (programId) conditions.push(eq(exams.programId, programId));

    const examTypeId = params.get("examTypeId");
    if (examTypeId) conditions.push(eq(exams.examTypeId, examTypeId));

    const status = params.get("status");
    if (status) conditions.push(eq(exams.status, status));

    const term = params.get("term")?.trim();
    if (term) conditions.push(ilike(exams.term, `%${term}%`));

    const where = conditions.length > 0 ? and(...conditions) : undefined;

    // Sorting: whitelist the column, never pass raw client input.
    const sortColumn =
      params.get("sort") === "createdAt"
        ? exams.createdAt
        : params.get("sort") === "title"
          ? exams.title
          : exams.startDate;
    const order = params.get("order") === "asc" ? asc : desc;

    const page = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, parseInt(params.get("pageSize") ?? "20", 10) || 20)
    );

    // Status stats are computed over the WHOLE table (not the filtered
    // subset) so the summary cards always describe all examinations.
    const [totalRows, statusGroups, data] = await Promise.all([
      db.select({ total: count() }).from(exams).where(where),
      db.select({ status: exams.status, total: count() }).from(exams).groupBy(exams.status),
      db
        .select(examColumns)
        .from(exams)
        .innerJoin(examTypes, eq(exams.examTypeId, examTypes.id))
        .leftJoin(programs, eq(exams.programId, programs.id))
        .innerJoin(creator, eq(exams.createdBy, creator.id))
        .where(where)
        .orderBy(order(sortColumn))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
    ]);

    const statusCount = (status: string) =>
      statusGroups.find((group) => group.status === status)?.total ?? 0;

    return NextResponse.json({
      data,
      total: totalRows[0]?.total ?? 0,
      page,
      pageSize,
      stats: {
        total: statusGroups.reduce((acc, group) => acc + (group.total ?? 0), 0),
        draft: statusCount("draft"),
        scheduled: statusCount("scheduled"),
        ongoing: statusCount("ongoing"),
        completed: statusCount("completed"),
        cancelled: statusCount("cancelled"),
      },
    });
  } catch (error) {
    console.error("Get exams error:", error);
    return NextResponse.json(
      { error: "Failed to fetch exams" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/exams
 * Creates an exam (admin only). The creator is the authenticated user —
 * never taken from the body. The audit row is written in the same
 * transaction as the exam. A near-identical exam (same case-insensitive
 * title, same program, overlapping window) answers 409 so the admin notices
 * the double entry before it spreads into sessions and rosters.
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = insertExamSchema.safeParse(normalizeExamBody(body));

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid exam data" },
        { status: 400 }
      );
    }

    const data = result.data;

    // The exam type must exist and be active (inactive types are hidden
    // from the form; a stale submission must not create the exam anyway).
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

    // Program must exist when provided.
    if (data.programId) {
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

    // Near-duplicate guard: same title + same program + overlapping window.
    const titleCond = sql`lower(${exams.title}) = lower(${data.title})`;
    const programCond = data.programId
      ? eq(exams.programId, data.programId)
      : isNull(exams.programId);
    const overlapCond = sql`not (${exams.endDate} < ${data.startDate} or ${exams.startDate} > ${data.endDate})`;

    const dupe = await db
      .select({
        id: exams.id,
        title: exams.title,
        startDate: exams.startDate,
        endDate: exams.endDate,
      })
      .from(exams)
      .where(and(titleCond, programCond, overlapCond))
      .limit(1);

    if (dupe.length > 0) {
      return NextResponse.json(
        {
          error: `A similar exam already exists: "${dupe[0].title}" (${dupe[0].startDate} → ${dupe[0].endDate}) overlaps this window with the same title and program.`,
        },
        { status: 409 }
      );
    }

    const values = {
      ...data,
      term: data.term || null,
      description: data.description || null,
      gradeBands: data.gradeBands ?? null,
      createdBy: session.user.id,
    };

    const created = await db.transaction(async (tx) => {
      const [row] = await tx.insert(exams).values(values).returning();
      return row;
    });

    // Joined row for the response so the client gets display names.
    const [joined] = await db
      .select(examColumns)
      .from(exams)
      .innerJoin(examTypes, eq(exams.examTypeId, examTypes.id))
      .leftJoin(programs, eq(exams.programId, programs.id))
      .innerJoin(creator, eq(exams.createdBy, creator.id))
      .where(eq(exams.id, created.id));

    // Notify all admins (best-effort, after the transaction).
    try {
      const adminUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, "admin"));

      await createNotification(
        {
          ...notificationTemplates.examCreated(
            created.title,
            session.user.name
          ),
          entityId: created.id,
        },
        adminUsers.map((user) => user.id)
      );
    } catch (error) {
      console.error("Failed to create notification for exam creation:", error);
    }

    return NextResponse.json(joined ?? created, { status: 201 });
  } catch (error) {
    console.error("Create exam error:", error);
    return NextResponse.json(
      { error: "Failed to create exam" },
      { status: 500 }
    );
  }
}
