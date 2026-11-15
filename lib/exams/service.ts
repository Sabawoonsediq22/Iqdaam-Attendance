import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  classes,
  examAudits,
  examMarks,
  examParticipants,
  examResults,
  examRooms,
  examSessions,
  examTypes,
  exams,
  programs,
  schedulePrefsSchema,
  studentClasses,
  students,
  teachers,
  users,
} from "@/lib/schema";
import type {
  ExamMarkStatus,
  ExamSession,
  SchedulePrefs,
  StudentExamHistoryItem,
} from "@/lib/schema";
import { addDaysIso, todayIsoDate } from "@/lib/dates";
import { formatTime, minutesToTime, parseTime, timeToMinutes } from "@/lib/time";
import { generateTimetable } from "@/lib/exams/scheduling";
import { validatePlacement, validateTimetable, weekdayOf } from "@/lib/exams/constraints";
import { computeExamResult, findMissingMarks } from "@/lib/exams/marks";
import type { ComputedResult } from "@/lib/exams/marks";
import type {
  LockedPlacement,
  SchedulingContext,
  SchedulingDay,
  SchedulingIssue,
  SchedulingPlacement,
  SchedulingResult,
  SchedulingSession,
} from "@/lib/exams/types";
import {
  examAuditDiff,
  examAuditSnapshot,
  examSessionAuditSnapshot,
} from "@/lib/exams/audit";

/**
 * Error carrying an HTTP status — thrown by exam service functions and
 * converted to a JSON response by the routes (keeps routes thin, plan §13.2).
 * `details` optionally carries structured payloads (e.g. the Apply
 * endpoint's full conflict list) next to the human-readable message.
 */
export class ExamServiceError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status = 400, details?: unknown) {
    super(message);
    this.name = "ExamServiceError";
    this.status = status;
    this.details = details;
  }
}

/** Result of a roster sync, reported to the UI as a toast. */
export interface SyncParticipantsResult {
  /** Net-new roster rows created by this sync. */
  added: number;
  /** Eligible students that were already on the roster (untouched). */
  alreadyPresent: number;
  /** Total distinct students in the derivation set. */
  eligible: number;
  /** The derivation set actually used — persisted into schedulingPrefs. */
  classIds: string[];
}

/**
 * Derives the exam roster from enrollment (plan §10.1).
 *
 * Derivation set: an explicit `classIds` list (validated: every class must
 * exist, and belong to the exam's program when the exam is scoped to one),
 * or — when omitted — every class of the exam's program, or every class in
 * the center when the exam has no program scope.
 *
 * Only net-new enrollments are inserted (`source='auto'`,
 * `status='included'`, `.onConflictDoNothing`). Existing rows are NEVER
 * reverted: an admin's manual `excluded`/`exempt` survives every re-sync.
 * The resolved derivation set is recorded in `exams.schedulingPrefs.classIds`
 * so the scheduling generator (Phase 3) reproduces the same intent.
 */
export async function syncExamParticipants(
  examId: string,
  classIds: string[] | null
): Promise<SyncParticipantsResult> {
  return db.transaction(async (tx) => {
    const [exam] = await tx
      .select({
        id: exams.id,
        programId: exams.programId,
        status: exams.status,
        schedulingPrefs: exams.schedulingPrefs,
      })
      .from(exams)
      .where(eq(exams.id, examId));

    if (!exam) {
      throw new ExamServiceError("Exam not found", 404);
    }

    if (exam.status === "cancelled" || exam.status === "completed") {
      throw new ExamServiceError(
        exam.status === "cancelled"
          ? "A cancelled exam cannot have its roster synced"
          : "A completed exam's roster can no longer change",
        409
      );
    }

    // ── Resolve the derivation set ────────────────────────────────────────
    let derivationClassIds: string[];

    if (classIds && classIds.length > 0) {
      const uniqueIds = Array.from(new Set(classIds));

      const found = await tx
        .select({ id: classes.id, programId: classes.programId })
        .from(classes)
        .where(inArray(classes.id, uniqueIds));

      if (found.length !== uniqueIds.length) {
        throw new ExamServiceError("One or more selected classes no longer exist", 400);
      }

      if (exam.programId) {
        const foreign = found.filter((cls) => cls.programId !== exam.programId);
        if (foreign.length > 0) {
          throw new ExamServiceError(
            "Every selected class must belong to the exam's program",
            400
          );
        }
      }

      derivationClassIds = uniqueIds;
    } else if (exam.programId) {
      const programClasses = await tx
        .select({ id: classes.id })
        .from(classes)
        .where(eq(classes.programId, exam.programId));

      derivationClassIds = programClasses.map((cls) => cls.id);
    } else {
      const allClasses = await tx.select({ id: classes.id }).from(classes);
      derivationClassIds = allClasses.map((cls) => cls.id);
    }

    if (derivationClassIds.length === 0) {
      throw new ExamServiceError(
        exam.programId
          ? "This exam's program has no classes yet — enroll students first."
          : "There are no classes in the center yet — create a class and enroll students first.",
        409
      );
    }

    // ── Eligible students: distinct enrollment across the derivation set ──
    const enrollments = await tx
      .selectDistinct({ studentId: studentClasses.studentId })
      .from(studentClasses)
      .where(inArray(studentClasses.classId, derivationClassIds));

    const eligibleIds = enrollments.map((row) => row.studentId);

    if (eligibleIds.length === 0) {
      // Still record the derivation set — an empty roster is a legitimate
      // state the admin needs to see, not an error to hide.
      await tx
        .update(exams)
        .set({
          schedulingPrefs: {
            ...(isRecord(exam.schedulingPrefs) ? exam.schedulingPrefs : {}),
            classIds: derivationClassIds,
          },
          updatedAt: new Date(),
        })
        .where(eq(exams.id, examId));

      return { added: 0, alreadyPresent: 0, eligible: 0, classIds: derivationClassIds };
    }

    const existing = await tx
      .select({ studentId: examParticipants.studentId })
      .from(examParticipants)
      .where(eq(examParticipants.examId, examId));

    const existingIds = new Set(existing.map((row) => row.studentId));

    const missingIds = eligibleIds.filter((id) => !existingIds.has(id));

    let added = 0;
    // Insert in chunks so a very large derivation set stays within
    // parameter limits; idempotent via the (examId, studentId) unique key.
    for (let i = 0; i < missingIds.length; i += 500) {
      const chunk = missingIds.slice(i, i + 500);
      const inserted = await tx
        .insert(examParticipants)
        .values(
          chunk.map((studentId) => ({
            examId,
            studentId,
            status: "included",
            source: "auto",
            note: null,
          }))
        )
        .onConflictDoNothing()
        .returning({ id: examParticipants.id });
      added += inserted.length;
    }

    await tx
      .update(exams)
      .set({
        schedulingPrefs: {
          ...(isRecord(exam.schedulingPrefs) ? exam.schedulingPrefs : {}),
          classIds: derivationClassIds,
        },
        updatedAt: new Date(),
      })
      .where(eq(exams.id, examId));

    return {
      added,
      alreadyPresent: eligibleIds.length - missingIds.length,
      eligible: eligibleIds.length,
      classIds: derivationClassIds,
    };
  });
}

/**
 * A student's exam history (plan §10.3): every exam they are rostered on
 * (any participant status — the UI badges exclusions), plus the published
 * result snapshot when one exists. One function serves the student profile
 * section today and the Expo student app's exam screens later (plan §14.1).
 */
export async function getStudentExamHistory(
  studentId: string
): Promise<StudentExamHistoryItem[]> {
  const rows = await db
    .select({
      examId: exams.id,
      title: exams.title,
      examType: examTypes.name,
      program: programs.name,
      term: exams.term,
      examStatus: exams.status,
      startDate: exams.startDate,
      endDate: exams.endDate,
      participantStatus: examParticipants.status,
      obtained: examResults.obtained,
      percent: examResults.percent,
      grade: examResults.grade,
      passed: examResults.passed,
      totalSessions: examResults.totalSessions,
      absentSessions: examResults.absentSessions,
    })
    .from(examParticipants)
    .innerJoin(exams, eq(examParticipants.examId, exams.id))
    .innerJoin(examTypes, eq(exams.examTypeId, examTypes.id))
    .leftJoin(programs, eq(exams.programId, programs.id))
    .leftJoin(
      examResults,
      and(
        eq(examResults.examId, exams.id),
        eq(examResults.studentId, studentId)
      )
    )
    .where(eq(examParticipants.studentId, studentId))
    .orderBy(exams.startDate, exams.title);

  return rows.map((row) => ({
    examId: row.examId,
    title: row.title,
    examType: row.examType,
    program: row.program,
    term: row.term,
    examStatus: row.examStatus,
    startDate: row.startDate,
    endDate: row.endDate,
    participantStatus: row.participantStatus,
    result:
      row.obtained !== null && row.percent !== null
        ? {
            obtained: row.obtained,
            percent: row.percent,
            grade: row.grade,
            passed: row.passed ?? false,
            totalSessions: row.totalSessions ?? 0,
            absentSessions: row.absentSessions ?? 0,
          }
        : null,
  }));
}

/** Type guard for the free-form schedulingPrefs jsonb column. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validates a manually placed exam session (plan §6 hard constraints,
 * applied at session create/update time; the generator re-validates the
 * whole timetable in Phase 3).
 *
 * Rules enforced here:
 * - H1 title uniqueness within the exam (case-insensitive).
 * - H2 the session date sits inside the exam window.
 * - H4/H5 room and invigilator must exist and be active when assigned.
 * - H6 room capacity ≥ included participants (an undersized room is
 *   rejected outright rather than scheduled and overfilled).
 * - H3 within the exam, two sessions sharing a date may not overlap in
 *   time — every included participant sits every session, so any overlap
 *   is automatically a student conflict.
 * - Cross-exam room/invigilator double-booking is blocked the same way.
 *   (Cross-exam student conflicts are the Phase 3 engine's job: deriving
 *   per-student rosters for every other concurrent exam is not a single
 *   query, and manual placement at center scale rarely hits it.)
 *
 * Throws ExamServiceError with a user-ready message; returns nothing.
 */
export async function validateSessionPlacement(options: {
  examId: string;
  sessionId: string | null;
  examStartDate: string;
  examEndDate: string;
  includedCount: number;
  candidate: {
    title: string;
    date: string | null;
    startTime: string | null;
    endTime: string | null;
    roomId: string | null;
    invigilatorId: string | null;
  };
}): Promise<void> {
  const { examId, sessionId, examStartDate, examEndDate, includedCount } =
    options;
  const candidate = options.candidate;

  // ── H1: title uniqueness within the exam ────────────────────────────────
  const titleDupe = await db
    .select({ id: examSessions.id })
    .from(examSessions)
    .where(
      and(
        eq(examSessions.examId, examId),
        sql`lower(${examSessions.title}) = lower(${candidate.title})`,
        sessionId ? ne(examSessions.id, sessionId) : undefined
      )
    )
    .limit(1);

  if (titleDupe.length > 0) {
    throw new ExamServiceError(
      `A session named "${candidate.title}" already exists in this exam`,
      409
    );
  }

  // ── H2: date inside the exam window ─────────────────────────────────────
  if (
    candidate.date &&
    (candidate.date < examStartDate || candidate.date > examEndDate)
  ) {
    throw new ExamServiceError(
      `The session date must fall within the exam window (${examStartDate} → ${examEndDate})`,
      400
    );
  }

  // ── H4: room exists, is active, and fits the participants ───────────────
  if (candidate.roomId) {
    const [room] = await db
      .select({
        id: examRooms.id,
        name: examRooms.name,
        capacity: examRooms.capacity,
        isActive: examRooms.isActive,
      })
      .from(examRooms)
      .where(eq(examRooms.id, candidate.roomId));

    if (!room) {
      throw new ExamServiceError("Selected room does not exist", 400);
    }
    if (!room.isActive) {
      throw new ExamServiceError(
        "This room is inactive. Activate it first or pick another room.",
        409
      );
    }

    if (includedCount > room.capacity) {
      throw new ExamServiceError(
        `${room.name} seats ${room.capacity} but this exam has ${includedCount} included participant${includedCount === 1 ? "" : "s"}. Pick a bigger room.`,
        409
      );
    }
  }

  // ── H5: invigilator exists and is active ────────────────────────────────
  if (candidate.invigilatorId) {
    const [invigilator] = await db
      .select({ id: teachers.id, isActive: teachers.isActive })
      .from(teachers)
      .where(eq(teachers.id, candidate.invigilatorId));

    if (!invigilator) {
      throw new ExamServiceError("Selected invigilator does not exist", 400);
    }
    if (!invigilator.isActive) {
      throw new ExamServiceError(
        "This teacher is inactive and cannot be assigned as invigilator.",
        409
      );
    }
  }

  // Time overlap needs a date and both times.
  const hasInterval =
    candidate.date !== null &&
    candidate.startTime !== null &&
    candidate.endTime !== null;

  if (hasInterval && candidate.startTime && candidate.endTime) {
    const start = parseTime(candidate.startTime);
    const end = parseTime(candidate.endTime);
    if (!start || !end) {
      throw new ExamServiceError("Enter valid session times", 400);
    }
    const startMin = timeToMinutes(start);
    const endMin = timeToMinutes(end);
    if (endMin <= startMin) {
      throw new ExamServiceError(
        "End time must be later than start time",
        400
      );
    }

    const overlaps = (otherStart: string, otherEnd: string) => {
      const otherStartMin = timeToMinutes(parseTime(otherStart)!);
      const otherEndMin = timeToMinutes(parseTime(otherEnd)!);
      return startMin < otherEndMin && otherStartMin < endMin;
    };

    // ── H3: no time overlap with sibling sessions of the same exam ───────
    const siblings = await db
      .select({
        id: examSessions.id,
        title: examSessions.title,
        startTime: examSessions.startTime,
        endTime: examSessions.endTime,
      })
      .from(examSessions)
      .where(
        and(
          eq(examSessions.examId, examId),
          eq(examSessions.date, candidate.date!),
          sessionId ? ne(examSessions.id, sessionId) : undefined
        )
      );

    for (const sibling of siblings) {
      if (
        sibling.startTime &&
        sibling.endTime &&
        overlaps(sibling.startTime, sibling.endTime)
      ) {
        throw new ExamServiceError(
          `This overlaps "${sibling.title}" — every participant sits every session of this exam, so sessions sharing a date cannot overlap.`,
          409
        );
      }
    }

    // ── Cross-exam room double-booking ─────────────────────────────────────
    if (candidate.roomId) {
      const roomClash = await db
        .select({
          id: examSessions.id,
          examTitle: exams.title,
          startTime: examSessions.startTime,
          endTime: examSessions.endTime,
        })
        .from(examSessions)
        .innerJoin(exams, eq(examSessions.examId, exams.id))
        .where(
          and(
            ne(examSessions.examId, examId),
            eq(examSessions.roomId, candidate.roomId),
            eq(examSessions.date, candidate.date!),
            ne(examSessions.status, "cancelled")
          )
        );

      for (const other of roomClash) {
        if (
          other.startTime &&
          other.endTime &&
          overlaps(other.startTime, other.endTime)
        ) {
          throw new ExamServiceError(
            `The room is already booked for "${other.examTitle}" at that time.`,
            409
          );
        }
      }
    }

    // ── Cross-exam invigilator double-booking ──────────────────────────────
    if (candidate.invigilatorId) {
      const invigilatorClash = await db
        .select({
          id: examSessions.id,
          examTitle: exams.title,
          startTime: examSessions.startTime,
          endTime: examSessions.endTime,
        })
        .from(examSessions)
        .innerJoin(exams, eq(examSessions.examId, exams.id))
        .where(
          and(
            ne(examSessions.examId, examId),
            eq(examSessions.invigilatorId, candidate.invigilatorId),
            eq(examSessions.date, candidate.date!),
            ne(examSessions.status, "cancelled")
          )
        );

      for (const other of invigilatorClash) {
        if (
          other.startTime &&
          other.endTime &&
          overlaps(other.startTime, other.endTime)
        ) {
          throw new ExamServiceError(
            `This invigilator is already assigned to "${other.examTitle}" at that time.`,
            409
          );
        }
      }
    }
  }
}

/* ── Smart scheduling (plan §5.1, §6, §8) ──────────────────────────────── */

/** Anything that can run queries: the db client or a transaction. */
type DbExecutor =
  | typeof db
  | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Engine defaults for prefs the admin has not configured (plan §7). */
const SCHEDULING_DEFAULTS = {
  weekdays: [0, 1, 2, 3, 4, 5, 6] as number[],
  dailySlots: [{ start: "8:00 AM", end: "1:00 PM" }],
  maxExamsPerStudentPerDay: 2,
  minRestMinutes: 30,
  roomTurnaroundMinutes: 15,
  preferredPeriod: null as "morning" | "afternoon" | null,
  classTeacherFirst: false,
};

/** Hard cap on generated window length — a defensive guard, not a UI limit. */
const MAX_WINDOW_DAYS = 120;

/** One proposal placement enriched with the display names the UI renders. */
export interface ScheduleProposalPlacement {
  sessionId: string;
  sessionTitle: string;
  date: string;
  startMin: number;
  endMin: number;
  startTime: string;
  endTime: string;
  roomId: string | null;
  roomName: string | null;
  invigilatorId: string | null;
  invigilatorName: string | null;
  locked: boolean;
}

/** The generate endpoint's response — a proposal, never auto-published. */
export interface ScheduleProposal {
  placements: ScheduleProposalPlacement[];
  unscheduled: {
    sessionId: string;
    title: string;
    reasons: SchedulingIssue[];
  }[];
  warnings: SchedulingResult["warnings"];
  score: number;
  infeasible: boolean;
  infeasibleReasons: SchedulingIssue[];
  seed: number;
  lockedSessionIds: string[];
  resourceSummary: {
    availableDays: number;
    rooms: number;
    invigilators: number;
    sessions: number;
  };
}

/** The apply endpoint's response. */
export interface ApplyScheduleResult {
  applied: number;
  reset: number;
  locked: number;
  replacedExisting: boolean;
  examStatus: string;
  /** Users to notify (admins + teachers of participating classes). */
  notifyUserIds: string[];
}

/**
 * Normalizes the free-form schedulingPrefs jsonb against the Zod schema,
 * falling back to defaults for anything missing/invalid.
 */
function normalizePrefs(raw: unknown): SchedulePrefs {
  const parsed = schedulePrefsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : {};
}

/**
 * Builds the pure engine's input snapshot from the DB (plan §13.2): the
 * exam's sessions with their roster load, active rooms/invigilators
 * (filtered by prefs), the available days/slots inside the exam window,
 * the rules, and the locked placements — this exam's sessions pinned by
 * entered marks, plus other exams' scheduled sessions overlapping the
 * window (their shared participants travel with them so the engine can
 * prevent cross-exam student conflicts).
 *
 * Must run inside a transaction so Apply sees a consistent snapshot.
 */
export async function buildSchedulingContext(
  examId: string,
  executor: DbExecutor
): Promise<{
  context: SchedulingContext;
  prefs: SchedulePrefs;
  sessionRows: ExamSession[];
  roster: { studentIds: string[]; classIds: string[]; classTeachers: Record<string, string | null> };
  rooms: { id: string; name: string; capacity: number }[];
  invigilators: { id: string; name: string }[];
}> {
  const [exam] = await executor
    .select({
      id: exams.id,
      title: exams.title,
      programId: exams.programId,
      status: exams.status,
      startDate: exams.startDate,
      endDate: exams.endDate,
      schedulingPrefs: exams.schedulingPrefs,
    })
    .from(exams)
    .where(eq(exams.id, examId));

  if (!exam) {
    throw new ExamServiceError("Exam not found", 404);
  }

  const stored = normalizePrefs(exam.schedulingPrefs);

  // ── Sessions (papers) ────────────────────────────────────────────────────
  const sessionRows = await executor
    .select()
    .from(examSessions)
    .where(and(eq(examSessions.examId, examId), ne(examSessions.status, "cancelled")))
    .orderBy(asc(examSessions.sequence), asc(examSessions.createdAt));

  // ── Roster: included participants + their classes ───────────────────────
  const rosterRows = await executor
    .select({ studentId: examParticipants.studentId })
    .from(examParticipants)
    .where(
      and(eq(examParticipants.examId, examId), eq(examParticipants.status, "included"))
    );
  const rosterStudentIds = rosterRows.map((row) => row.studentId);

  const classRows =
    rosterStudentIds.length > 0
      ? await executor
          .selectDistinct({
            id: classes.id,
            teacherId: classes.teacherId,
          })
          .from(studentClasses)
          .innerJoin(classes, eq(studentClasses.classId, classes.id))
          .where(inArray(studentClasses.studentId, rosterStudentIds))
      : [];

  const classIds = classRows.map((row) => row.id);
  const classTeachers: Record<string, string | null> = {};
  for (const row of classRows) classTeachers[row.id] = row.teacherId;

  const load: { studentIds: string[]; classIds: string[] } = {
    studentIds: rosterStudentIds,
    classIds,
  };

  const sessions: SchedulingSession[] = sessionRows.map((row) => ({
    id: row.id,
    title: row.title,
    durationMinutes: row.durationMinutes,
    ...load,
  }));

  // ── Rooms and invigilators, filtered by the selected resource sets ──────
  const roomRows = await executor
    .select({
      id: examRooms.id,
      name: examRooms.name,
      capacity: examRooms.capacity,
    })
    .from(examRooms)
    .where(
      and(
        eq(examRooms.isActive, true),
        stored.roomIds && stored.roomIds.length > 0
          ? inArray(examRooms.id, stored.roomIds)
          : undefined
      )
    );

  const invigilatorRows = await executor
    .select({ id: teachers.id, name: teachers.name })
    .from(teachers)
    .where(
      and(
        eq(teachers.isActive, true),
        stored.invigilatorIds && stored.invigilatorIds.length > 0
          ? inArray(teachers.id, stored.invigilatorIds)
          : undefined
      )
    );

  // ── Days: window ∩ selected weekdays, each with the daily slots ─────────
  const weekdays = new Set(stored.weekdays?.length ? stored.weekdays : SCHEDULING_DEFAULTS.weekdays);
  const slotSpecs = stored.dailySlots?.length
    ? stored.dailySlots
    : SCHEDULING_DEFAULTS.dailySlots;
  const slots = slotSpecs
    .map((slot) => {
      const start = parseTime(slot.start);
      const end = parseTime(slot.end);
      if (!start || !end) return null;
      const startMin = timeToMinutes(start);
      const endMin = timeToMinutes(end);
      return endMin > startMin ? { startMin, endMin } : null;
    })
    .filter((slot): slot is { startMin: number; endMin: number } => slot !== null);

  const days: SchedulingDay[] = [];
  if (slots.length > 0) {
    const today = todayIsoDate();
    let cursor = exam.startDate;
    for (
      let index = 0;
      index < MAX_WINDOW_DAYS && cursor <= exam.endDate;
      index += 1
    ) {
      if (weekdays.has(weekdayOf(cursor)) && cursor >= today) {
        days.push({ date: cursor, slots: slots.map((slot) => ({ ...slot })) });
      }
      cursor = addDaysIso(cursor, 1);
    }
  }

  // ── Locked placements ────────────────────────────────────────────────────
  const locked: LockedPlacement[] = [];

  // This exam's pinned sessions: any entered marks or a completed session
  // makes the slot immovable (plan §5.1 regeneration rules).
  const markedSessionIds =
    sessionRows.length > 0
      ? new Set(
          (
            await executor
              .selectDistinct({ sessionId: examMarks.sessionId })
              .from(examMarks)
              .innerJoin(examSessions, eq(examMarks.sessionId, examSessions.id))
              .where(eq(examSessions.examId, examId))
          ).map((row) => row.sessionId)
        )
      : new Set<string>();

  for (const row of sessionRows) {
    const isPinned =
      markedSessionIds.has(row.id) || row.status === "completed";
    if (!isPinned) continue;
    if (!row.date || !row.startTime || !row.endTime) continue;
    const start = parseTime(row.startTime);
    const end = parseTime(row.endTime);
    if (!start || !end) continue;
    locked.push({
      sessionId: row.id,
      date: row.date,
      startMin: timeToMinutes(start),
      endMin: timeToMinutes(end),
      roomId: row.roomId,
      invigilatorId: row.invigilatorId,
      studentIds: rosterStudentIds,
      classIds,
    });
  }

  // Other exams' scheduled sessions inside this window — physical resource
  // conflicts always apply; their shared participants travel with them so
  // cross-exam student clashes are caught too.
  const externalRows = await executor
    .select({
      sessionId: examSessions.id,
      examId: exams.id,
      date: examSessions.date,
      startTime: examSessions.startTime,
      endTime: examSessions.endTime,
      roomId: examSessions.roomId,
      invigilatorId: examSessions.invigilatorId,
    })
    .from(examSessions)
    .innerJoin(exams, eq(examSessions.examId, exams.id))
    .where(
      and(
        ne(examSessions.examId, examId),
        ne(exams.status, "cancelled"),
        ne(examSessions.status, "cancelled"),
        sql`${examSessions.date} >= ${exam.startDate}`,
        sql`${examSessions.date} <= ${exam.endDate}`,
        sql`${examSessions.startTime} is not null`,
        sql`${examSessions.endTime} is not null`
      )
    );

  const externalExamIds = Array.from(new Set(externalRows.map((row) => row.examId)));
  const sharedByExam = new Map<string, { studentIds: string[]; classIds: string[] }>();

  if (externalExamIds.length > 0 && rosterStudentIds.length > 0) {
    const rosterSet = new Set(rosterStudentIds);
    const externalParticipants = await executor
      .select({
        examId: examParticipants.examId,
        studentId: examParticipants.studentId,
      })
      .from(examParticipants)
      .where(
        and(
          inArray(examParticipants.examId, externalExamIds),
          eq(examParticipants.status, "included"),
          inArray(examParticipants.studentId, rosterStudentIds)
        )
      );

    const sharedStudentsByExam = new Map<string, string[]>();
    for (const row of externalParticipants) {
      const list = sharedStudentsByExam.get(row.examId) ?? [];
      list.push(row.studentId);
      sharedStudentsByExam.set(row.examId, list);
    }

    for (const [otherExamId, sharedIds] of sharedStudentsByExam) {
      const sharedClasses =
        sharedIds.length > 0
          ? await executor
              .selectDistinct({ classId: studentClasses.classId })
              .from(studentClasses)
              .where(inArray(studentClasses.studentId, sharedIds))
          : [];
      sharedByExam.set(otherExamId, {
        studentIds: sharedIds.filter((id) => rosterSet.has(id)),
        classIds: sharedClasses.map((row) => row.classId),
      });
    }
  }

  for (const row of externalRows) {
    if (!row.date || !row.startTime || !row.endTime) continue;
    const start = parseTime(row.startTime);
    const end = parseTime(row.endTime);
    if (!start || !end) continue;
    const shared = sharedByExam.get(row.examId) ?? { studentIds: [], classIds: [] };
    locked.push({
      sessionId: row.sessionId,
      date: row.date,
      startMin: timeToMinutes(start),
      endMin: timeToMinutes(end),
      roomId: row.roomId,
      invigilatorId: row.invigilatorId,
      studentIds: shared.studentIds,
      classIds: shared.classIds,
      external: true,
    });
  }

  const context: SchedulingContext = {
    today: todayIsoDate(),
    sessions,
    rooms: roomRows,
    invigilatorIds: invigilatorRows.map((row) => row.id),
    days,
    rules: {
      minRestMinutes:
        stored.minRestMinutes ?? SCHEDULING_DEFAULTS.minRestMinutes,
      maxExamsPerStudentPerDay:
        stored.maxExamsPerStudentPerDay ??
        SCHEDULING_DEFAULTS.maxExamsPerStudentPerDay,
      roomTurnaroundMinutes:
        stored.roomTurnaroundMinutes ??
        SCHEDULING_DEFAULTS.roomTurnaroundMinutes,
      preferredPeriod:
        stored.preferredPeriod !== undefined
          ? stored.preferredPeriod
          : SCHEDULING_DEFAULTS.preferredPeriod,
      morningEndsMin: 720,
      classTeacherFirst:
        stored.classTeacherFirst ?? SCHEDULING_DEFAULTS.classTeacherFirst,
    },
    locked,
    classTeachers,
  };

  return {
    context,
    prefs: stored,
    sessionRows,
    roster: { studentIds: rosterStudentIds, classIds, classTeachers },
    rooms: roomRows,
    invigilators: invigilatorRows,
  };
}

/** Merges the request prefs over the stored ones, dropping undefined keys. */
function mergePrefs(
  stored: SchedulePrefs,
  input: SchedulePrefs
): SchedulePrefs {
  const patch = Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined)
  );
  return { ...stored, ...patch } as SchedulePrefs;
}

/**
 * Runs the generator against a fresh snapshot and returns a PROPOSAL
 * (plan §5.1 step 5) — nothing is persisted except the merged
 * schedulingPrefs so regeneration reproduces intent.
 */
export async function generateExamSchedule(
  examId: string,
  input: SchedulePrefs & { seed?: number }
): Promise<ScheduleProposal> {
  const seed = input.seed ?? 1;

  return db.transaction(async (tx) => {
    const [exam] = await tx
      .select({ id: exams.id, status: exams.status, schedulingPrefs: exams.schedulingPrefs })
      .from(exams)
      .where(eq(exams.id, examId));

    if (!exam) {
      throw new ExamServiceError("Exam not found", 404);
    }
    if (exam.status === "cancelled" || exam.status === "completed") {
      throw new ExamServiceError(
        exam.status === "cancelled"
          ? "A cancelled exam cannot be scheduled"
          : "A completed exam's timetable can no longer change",
        409
      );
    }

    const stored = normalizePrefs(exam.schedulingPrefs);
    const merged = mergePrefs(stored, input);

    const snapshot = await buildSchedulingContext(examId, tx);

    if (snapshot.context.sessions.length === 0) {
      throw new ExamServiceError(
        "Add at least one session (paper) before generating a timetable",
        409
      );
    }

    const result = generateTimetable(snapshot.context, { seed });

    // Persist the merged prefs (seed excluded) for reproducible regeneration.
    await tx
      .update(exams)
      .set({ schedulingPrefs: merged, updatedAt: new Date() })
      .where(eq(exams.id, examId));

    const roomsById = new Map(snapshot.rooms.map((room) => [room.id, room]));
    const invigilatorsById = new Map(
      snapshot.invigilators.map((teacher) => [teacher.id, teacher.name])
    );
    const sessionsById = new Map(
      snapshot.context.sessions.map((item) => [item.id, item])
    );
    const lockedIds = new Set(
      snapshot.context.locked
        .filter((lock) => !lock.external)
        .map((lock) => lock.sessionId)
    );

    const placements: ScheduleProposalPlacement[] = result.placements.map(
      (placement) => {
        const session = sessionsById.get(placement.sessionId);
        return {
          ...placement,
          sessionTitle: session?.title ?? placement.sessionId,
          startTime: formatTime(minutesToTime(placement.startMin)),
          endTime: formatTime(minutesToTime(placement.endMin)),
          roomName: placement.roomId
            ? roomsById.get(placement.roomId)?.name ?? null
            : null,
          invigilatorName: placement.invigilatorId
            ? invigilatorsById.get(placement.invigilatorId) ?? null
            : null,
          locked: lockedIds.has(placement.sessionId),
        };
      }
    );

    return {
      placements,
      unscheduled: result.unscheduled,
      warnings: result.warnings,
      score: result.score,
      infeasible: result.infeasible,
      infeasibleReasons: result.infeasibleReasons,
      seed,
      lockedSessionIds: Array.from(lockedIds),
      resourceSummary: {
        availableDays: snapshot.context.days.length,
        rooms: snapshot.context.rooms.length,
        invigilators: snapshot.context.invigilatorIds.length,
        sessions: snapshot.context.sessions.length,
      },
    };
  });
}

/**
 * Persists a generated proposal (plan §5.1 step 7 / §8.3): one transaction
 * that locks the exam row, rebuilds the scheduling snapshot from fresh
 * state, re-validates the entire proposal with the shared validator, and
 * only then writes sessions + audits + exam status. On any conflict the
 * transaction throws a 409 ExamServiceError carrying the full issue list —
 * nothing is saved.
 */
export async function applyExamSchedule(
  examId: string,
  placements: SchedulingPlacement[],
  options: { confirmReplace: boolean },
  adminUserId: string
): Promise<ApplyScheduleResult> {
  if (placements.length === 0) {
    throw new ExamServiceError("The proposal is empty — generate a timetable first", 400);
  }

  return db.transaction(async (tx) => {
    const [examBefore] = await tx
      .select()
      .from(exams)
      .where(eq(exams.id, examId))
      .for("update");

    if (!examBefore) {
      throw new ExamServiceError("Exam not found", 404);
    }
    if (examBefore.status === "cancelled" || examBefore.status === "completed") {
      throw new ExamServiceError(
        examBefore.status === "cancelled"
          ? "A cancelled exam cannot be scheduled"
          : "A completed exam's timetable can no longer change",
        409
      );
    }

    const replacedExisting = examBefore.status === "scheduled";
    if (replacedExisting && !options.confirmReplace) {
      throw new ExamServiceError(
        "This exam already has an applied timetable. Tick the confirmation to replace it — participants will be notified of the change.",
        409
      );
    }

    // Fresh snapshot + full re-validation against current state.
    const snapshot = await buildSchedulingContext(examId, tx);

    if (snapshot.context.sessions.length === 0) {
      throw new ExamServiceError(
        "This exam has no sessions to schedule",
        409
      );
    }

    const issues = validateTimetable(snapshot.context, placements);
    if (issues.length > 0) {
      throw new ExamServiceError(
        issues[0].message,
        409,
        issues
      );
    }

    const lockedIds = new Set(
      snapshot.context.locked
        .filter((lock) => !lock.external)
        .map((lock) => lock.sessionId)
    );
    const proposedIds = new Set(placements.map((placement) => placement.sessionId));

    let applied = 0;
    let reset = 0;

    for (const placement of placements) {
      if (lockedIds.has(placement.sessionId)) continue; // already pinned
      const row = snapshot.sessionRows.find(
        (item) => item.id === placement.sessionId
      );
      if (!row) continue;

      const before = examSessionAuditSnapshot(row);
      const next = {
        ...row,
        date: placement.date,
        startTime: formatTime(minutesToTime(placement.startMin)),
        endTime: formatTime(minutesToTime(placement.endMin)),
        roomId: placement.roomId,
        invigilatorId: placement.invigilatorId,
        status: "scheduled",
        updatedAt: new Date(),
      };
      const after = examSessionAuditSnapshot(next);

      const changed =
        before.date !== after.date ||
        before.startTime !== after.startTime ||
        before.endTime !== after.endTime ||
        before.roomId !== after.roomId ||
        before.invigilatorId !== after.invigilatorId ||
        before.status !== after.status;

      await tx
        .update(examSessions)
        .set({
          date: placement.date,
          startTime: after.startTime,
          endTime: after.endTime,
          roomId: placement.roomId,
          invigilatorId: placement.invigilatorId,
          status: "scheduled",
          updatedAt: new Date(),
        })
        .where(eq(examSessions.id, placement.sessionId));

      if (changed) {
        const diff = examAuditDiff(before, after);
        await tx.insert(examAudits).values({
          examId,
          sessionId: placement.sessionId,
          action: replacedExisting ? "rescheduled" : "scheduled",
          changedBy: adminUserId,
          before: diff.before,
          after: diff.after,
          note: null,
        });
      }
      applied += 1;
    }

    // Previously scheduled sessions absent from the proposal go back to
    // unscheduled (e.g. the roster/window changed between generate and
    // apply) — the timetable in the DB always matches the applied proposal.
    for (const row of snapshot.sessionRows) {
      if (proposedIds.has(row.id) || lockedIds.has(row.id)) continue;
      if (row.status !== "scheduled") continue;

      const before = examSessionAuditSnapshot(row);
      const after = {
        ...before,
        date: null,
        startTime: null,
        endTime: null,
        roomId: null,
        invigilatorId: null,
        status: "unscheduled",
      };

      await tx
        .update(examSessions)
        .set({
          date: null,
          startTime: null,
          endTime: null,
          roomId: null,
          invigilatorId: null,
          status: "unscheduled",
          updatedAt: new Date(),
        })
        .where(eq(examSessions.id, row.id));

      const diff = examAuditDiff(before, after);
      await tx.insert(examAudits).values({
        examId,
        sessionId: row.id,
        action: replacedExisting ? "rescheduled" : "scheduled",
        changedBy: adminUserId,
        before: diff.before,
        after: diff.after,
        note: "Removed from the applied timetable",
      });
      reset += 1;
    }

    const [examAfter] = await tx
      .update(exams)
      .set({ status: "scheduled", updatedAt: new Date() })
      .where(eq(exams.id, examId))
      .returning();

    const examDiff = examAuditDiff(
      examAuditSnapshot(examBefore),
      examAuditSnapshot(examAfter)
    );

    await tx.insert(examAudits).values({
      examId,
      action: replacedExisting ? "rescheduled" : "scheduled",
      changedBy: adminUserId,
      before: examDiff.before,
      after: examDiff.after,
      note: replacedExisting
        ? "Timetable regenerated and re-applied"
        : `Timetable applied: ${applied} session${applied === 1 ? "" : "s"} scheduled`,
    });

    // Notification recipients: all admins + staff accounts of the
    // participating classes' teachers (best-effort send happens in the
    // route after commit, expenses-module pattern).
    const adminUsers = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, "admin"));

    const teacherIds = Object.values(snapshot.roster.classTeachers).filter(
      (id): id is string => Boolean(id)
    );

    const teacherUsers =
      teacherIds.length > 0
        ? await tx
            .select({ id: users.id })
            .from(users)
            .where(inArray(users.teacherId, teacherIds))
        : [];

    const notifyUserIds = Array.from(
      new Set([...adminUsers.map((user) => user.id), ...teacherUsers.map((user) => user.id)])
    );

    return {
      applied,
      reset,
      locked: lockedIds.size,
      replacedExisting,
      examStatus: examAfter?.status ?? "scheduled",
      notifyUserIds,
    };
  });
}

/* ── Marks & results (plan §11) ────────────────────────────────────────── */

/** One marks-grid cell as submitted by the UI (post-Zod). */
export interface MarksEntryInput {
  studentId: string;
  marks: number | null;
  status: ExamMarkStatus;
  comment?: string | null;
}

/** GET /api/exams/[id]/sessions/[sid]/marks response (wire-safe). */
export interface MarksGridData {
  session: {
    id: string;
    title: string;
    sequence: number;
    maxMarks: number | null;
    effectiveMaxMarks: number;
    status: string;
    date: string | null;
    startTime: string | null;
    endTime: string | null;
  };
  exam: {
    totalMarks: number;
    passingMarks: number;
    gradeBands: { label: string; minPercent: number }[] | null;
    resultsPublished: boolean;
  };
  rows: {
    studentId: string;
    studentName: string;
    fatherName: string;
    studentCode: string | null;
    marks: string | null;
    status: ExamMarkStatus;
    comment: string | null;
    enteredAt: string | null;
    updatedAt: string | null;
  }[];
}

/** PUT /api/exams/[id]/sessions/[sid]/marks response. */
export interface SaveMarksResult {
  saved: number;
}

/** POST /api/exams/[id]/results/publish response. */
export interface PublishResultsResult {
  published: number;
  withheld: number;
  notifyUserIds: string[];
}

/** GET /api/exams/[id]/results row (wire-safe). */
export interface ExamResultRow {
  studentId: string;
  studentName: string;
  fatherName: string;
  studentCode: string | null;
  obtained: string;
  percent: string;
  grade: string | null;
  passed: boolean;
  totalSessions: number;
  absentSessions: number;
  publishedAt: string;
}

/** Exam columns the marks/results flows read. */
const examMarksContextColumns = {
  id: exams.id,
  title: exams.title,
  status: exams.status,
  totalMarks: exams.totalMarks,
  passingMarks: exams.passingMarks,
  gradeBands: exams.gradeBands,
  resultsPublishedAt: exams.resultsPublishedAt,
  startDate: exams.startDate,
  endDate: exams.endDate,
};

type ExamMarksContextRow = {
  id: string;
  title: string;
  status: string;
  totalMarks: number;
  passingMarks: number;
  gradeBands: unknown;
  resultsPublishedAt: Date | null;
  startDate: string;
  endDate: string;
};

/**
 * Loads the exam + its non-cancelled sessions + the included roster — the
 * shared setup for the marks grid and the publication transaction.
 */
async function loadMarksContext(
  executor: DbExecutor,
  examId: string
): Promise<{
  exam: ExamMarksContextRow;
  sessionRows: (typeof examSessions.$inferSelect)[];
  includedStudentIds: string[];
}> {
  const [exam] = await executor
    .select(examMarksContextColumns)
    .from(exams)
    .where(eq(exams.id, examId));
  if (!exam) throw new ExamServiceError("Exam not found", 404);

  const sessionRows = await executor
    .select()
    .from(examSessions)
    .where(and(eq(examSessions.examId, examId), ne(examSessions.status, "cancelled")))
    .orderBy(asc(examSessions.sequence), asc(examSessions.createdAt));

  const rosterRows = await executor
    .select({ studentId: examParticipants.studentId })
    .from(examParticipants)
    .where(and(eq(examParticipants.examId, examId), eq(examParticipants.status, "included")));

  return {
    exam,
    sessionRows,
    includedStudentIds: rosterRows.map((row) => row.studentId),
  };
}

/**
 * GET /api/exams/[id]/sessions/[sid]/marks — the marks grid: the session's
 * effective ceiling and one row per included participant, left-joined with
 * any saved marks (plan §11.1). Readable by any authenticated user; writes
 * are admin-gated in the route.
 */
export async function getExamMarksGrid(
  examId: string,
  sessionId: string
): Promise<MarksGridData> {
  const { exam, sessionRows, includedStudentIds } = await loadMarksContext(db, examId);

  const session = sessionRows.find((row) => row.id === sessionId);
  if (!session) {
    throw new ExamServiceError("Session not found for this exam", 404);
  }

  const savedMarks =
    includedStudentIds.length > 0
      ? await db
          .select()
          .from(examMarks)
          .where(
            and(
              eq(examMarks.sessionId, sessionId),
              inArray(examMarks.studentId, includedStudentIds)
            )
          )
      : [];

  const marksByStudent = new Map(savedMarks.map((row) => [row.studentId, row]));

  const studentRows =
    includedStudentIds.length > 0
      ? await db
          .select({
            id: students.id,
            name: students.name,
            fatherName: students.fatherName,
            studentCode: students.studentId,
          })
          .from(students)
          .where(inArray(students.id, includedStudentIds))
          .orderBy(asc(students.name))
      : [];

  const toIso = (value: Date | null): string | null =>
    value ? value.toISOString() : null;

  return {
    session: {
      id: session.id,
      title: session.title,
      sequence: session.sequence,
      maxMarks: session.maxMarks,
      effectiveMaxMarks: session.maxMarks ?? exam.totalMarks,
      status: session.status,
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
    },
    exam: {
      totalMarks: exam.totalMarks,
      passingMarks: exam.passingMarks,
      gradeBands: (exam.gradeBands as MarksGridData["exam"]["gradeBands"]) ?? null,
      resultsPublished: exam.resultsPublishedAt !== null,
    },
    rows: studentRows.map((student) => {
      const marks = marksByStudent.get(student.id);
      return {
        studentId: student.id,
        studentName: student.name,
        fatherName: student.fatherName,
        studentCode: student.studentCode,
        marks: marks?.marks ?? null,
        status: (marks?.status as ExamMarkStatus | undefined) ?? "present",
        comment: marks?.comment ?? null,
        enteredAt: toIso(marks?.enteredAt ?? null),
        updatedAt: toIso(marks?.updatedAt ?? null),
      };
    }),
  };
}

/**
 * Normalizes a UI marks number into the decimal-string the numeric(6,2)
 * column stores (house rule: decimal strings over the wire, never floats).
 */
function marksToString(marks: number | null): string | null {
  return marks === null ? null : marks.toFixed(2);
}

/**
 * PUT /api/exams/[id]/sessions/[sid]/marks — bulk upsert inside one
 * transaction (plan §11.1): validates the session and roster, upserts on
 * unique(sessionId, studentId), forces marks NULL for absent/exempt, and
 * writes one exam-level 'marks_entered' audit per save. Rejected after
 * results publication (409) — corrections have their own authorized path.
 */
export async function saveExamMarks(
  examId: string,
  sessionId: string,
  entries: MarksEntryInput[],
  adminUserId: string
): Promise<SaveMarksResult> {
  if (entries.length === 0) {
    throw new ExamServiceError("No marks entries were submitted", 400);
  }

  return db.transaction(async (tx) => {
    const { sessionRows, includedStudentIds } = await loadMarksContext(tx, examId);

    const [exam] = await tx
      .select({ resultsPublishedAt: exams.resultsPublishedAt })
      .from(exams)
      .where(eq(exams.id, examId));

    if (exam?.resultsPublishedAt) {
      throw new ExamServiceError(
        "Results for this exam are already published — use an authorized correction instead",
        409
      );
    }

    const session = sessionRows.find((row) => row.id === sessionId);
    if (!session) {
      throw new ExamServiceError("Session not found for this exam", 404);
    }
    if (session.status === "cancelled") {
      throw new ExamServiceError("Marks cannot be entered for a cancelled session", 409);
    }

    const rosterSet = new Set(includedStudentIds);
    const invalid = entries.filter((entry) => !rosterSet.has(entry.studentId));
    if (invalid.length > 0) {
      throw new ExamServiceError(
        `${invalid.length} entr${invalid.length === 1 ? "y is" : "ies are"} not on this exam's included roster`,
        400
      );
    }

    const now = new Date();
    for (const entry of entries) {
      const normalized = {
        marks: entry.status === "present" ? marksToString(entry.marks) : null,
        status: entry.status,
        comment: entry.comment?.trim() || null,
      };

      await tx
        .insert(examMarks)
        .values({
          sessionId,
          studentId: entry.studentId,
          ...normalized,
          enteredBy: adminUserId,
          enteredAt: now,
          updatedBy: adminUserId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [examMarks.sessionId, examMarks.studentId],
          set: {
            ...normalized,
            updatedBy: adminUserId,
            updatedAt: now,
          },
        });
    }

    await tx.insert(examAudits).values({
      examId,
      sessionId,
      action: "marks_entered",
      changedBy: adminUserId,
      before: null,
      after: null,
      note: `${entries.length} entr${entries.length === 1 ? "y" : "ies"} saved for "${session.title}"`,
    });

    return { saved: entries.length };
  });
}

/**
 * Computes one student's result and upserts their exam_results row — shared
 * by publication and authorized corrections so both paths obey identical
 * semantics (plan §11.2).
 */
async function computeAndUpsertResult(
  tx: DbExecutor,
  exam: ExamMarksContextRow,
  sessionRows: (typeof examSessions.$inferSelect)[],
  studentId: string,
  publishedBy: string
): Promise<ComputedResult> {
  const maxMarksBySession: Record<string, number> = {};
  for (const session of sessionRows) {
    maxMarksBySession[session.id] = session.maxMarks ?? exam.totalMarks;
  }

  const rows = await tx
    .select({
      sessionId: examMarks.sessionId,
      marks: examMarks.marks,
      status: examMarks.status,
    })
    .from(examMarks)
    .where(
      and(
        eq(examMarks.studentId, studentId),
        inArray(
          examMarks.sessionId,
          sessionRows.map((session) => session.id)
        )
      )
    );

  const computed = computeExamResult({
    studentId,
    rows,
    maxMarksBySession,
    examPassingMarks: exam.passingMarks,
    gradeBands: (exam.gradeBands as { label: string; minPercent: number }[] | null) ?? null,
    totalSessions: sessionRows.length,
  });

  const now = new Date();
  await tx
    .insert(examResults)
    .values({
      examId: exam.id,
      studentId,
      obtained: computed.obtained,
      percent: computed.percent,
      grade: computed.grade,
      passed: computed.passed,
      totalSessions: computed.totalSessions,
      absentSessions: computed.absentSessions,
      publishedAt: now,
      publishedBy,
    })
    .onConflictDoUpdate({
      target: [examResults.examId, examResults.studentId],
      set: {
        obtained: computed.obtained,
        percent: computed.percent,
        grade: computed.grade,
        passed: computed.passed,
        totalSessions: computed.totalSessions,
        absentSessions: computed.absentSessions,
        publishedAt: now,
        publishedBy,
      },
    });

  return computed;
}

/**
 * Collects notification recipients for exam mutations: all admins plus the
 * staff accounts of the participating classes' teachers (best-effort send
 * happens in the route after commit — expenses-module pattern).
 */
async function examNotifyUserIds(
  tx: DbExecutor,
  examId: string
): Promise<string[]> {
  const adminUsers = await tx
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, "admin"));

  const teacherIds = (
    await tx
      .selectDistinct({ teacherId: classes.teacherId })
      .from(examParticipants)
      .innerJoin(studentClasses, eq(examParticipants.studentId, studentClasses.studentId))
      .innerJoin(classes, eq(studentClasses.classId, classes.id))
      .where(and(eq(examParticipants.examId, examId), eq(examParticipants.status, "included")))
  )
    .map((row) => row.teacherId)
    .filter((id): id is string => Boolean(id));

  const teacherUsers =
    teacherIds.length > 0
      ? await tx
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.teacherId, teacherIds))
      : [];

  return Array.from(
    new Set([...adminUsers.map((user) => user.id), ...teacherUsers.map((user) => user.id)])
  );
}

/**
 * POST /api/exams/[id]/results/publish — the results publication
 * transaction (plan §11.3): locks the exam row, verifies the readiness
 * precondition (every included participant × every non-cancelled session
 * covered), computes every result via the pure engine, upserts
 * exam_results, stamps the exam (resultsPublishedAt/By + status completed),
 * and audits. Missing marks → 409 carrying the exact pairs as details.
 */
export async function publishExamResults(
  examId: string,
  adminUserId: string
): Promise<PublishResultsResult> {
  return db.transaction(async (tx) => {
    const [examBefore] = await tx
      .select()
      .from(exams)
      .where(eq(exams.id, examId))
      .for("update");

    if (!examBefore) throw new ExamServiceError("Exam not found", 404);
    if (examBefore.resultsPublishedAt) {
      throw new ExamServiceError("Results for this exam are already published", 409);
    }
    if (examBefore.status !== "ongoing" && examBefore.status !== "completed") {
      throw new ExamServiceError(
        "Results can only be published for an ongoing or completed exam",
        409
      );
    }

    const { exam, sessionRows, includedStudentIds } = await loadMarksContext(tx, examId);

    if (sessionRows.length === 0) {
      throw new ExamServiceError("This exam has no sessions to score", 409);
    }
    if (includedStudentIds.length === 0) {
      throw new ExamServiceError("This exam has no included participants", 409);
    }

    const marksRows = await tx
      .select({
        studentId: examMarks.studentId,
        sessionId: examMarks.sessionId,
        marks: examMarks.marks,
        status: examMarks.status,
      })
      .from(examMarks)
      .where(
        inArray(
          examMarks.sessionId,
          sessionRows.map((session) => session.id)
        )
      );

    const missing = findMissingMarks(
      marksRows,
      sessionRows.map((session) => session.id),
      includedStudentIds
    );
    if (missing.length > 0) {
      throw new ExamServiceError(
        `Marks are missing for ${missing.length} participant/session ${
          missing.length === 1 ? "pair" : "pairs"
        } — complete the marks grids first`,
        409,
        missing
      );
    }

    let withheld = 0;
    for (const studentId of includedStudentIds) {
      const computed = await computeAndUpsertResult(
        tx,
        exam,
        sessionRows,
        studentId,
        adminUserId
      );
      if (computed.withheld) withheld += 1;
    }

    const [examAfter] = await tx
      .update(exams)
      .set({
        resultsPublishedAt: new Date(),
        resultsPublishedBy: adminUserId,
        status: "completed",
        updatedAt: new Date(),
      })
      .where(eq(exams.id, examId))
      .returning();

    const diff = examAuditDiff(
      examAuditSnapshot(examBefore),
      examAuditSnapshot(examAfter)
    );

    await tx.insert(examAudits).values({
      examId,
      action: "results_published",
      changedBy: adminUserId,
      before: diff.before,
      after: diff.after,
      note: `${includedStudentIds.length} result${
        includedStudentIds.length === 1 ? "" : "s"
      } published`,
    });

    const notifyUserIds = await examNotifyUserIds(tx, examId);

    return {
      published: includedStudentIds.length,
      withheld,
      notifyUserIds,
    };
  });
}

/**
 * GET /api/exams/[id]/results — the published result list with student
 * display names (plan §11.1). Empty until the exam's results are published.
 */
export async function getExamResults(examId: string): Promise<ExamResultRow[]> {
  const rows = await db
    .select({
      studentId: examResults.studentId,
      studentName: students.name,
      fatherName: students.fatherName,
      studentCode: students.studentId,
      obtained: examResults.obtained,
      percent: examResults.percent,
      grade: examResults.grade,
      passed: examResults.passed,
      totalSessions: examResults.totalSessions,
      absentSessions: examResults.absentSessions,
      publishedAt: examResults.publishedAt,
    })
    .from(examResults)
    .innerJoin(students, eq(examResults.studentId, students.id))
    .where(eq(examResults.examId, examId))
    .orderBy(asc(students.name));

  return rows.map((row) => ({
    ...row,
    publishedAt: row.publishedAt.toISOString(),
  }));
}

/** One correction entry: targets a specific session (post-Zod). */
export interface CorrectionEntryInput extends MarksEntryInput {
  sessionId: string;
}

/**
 * Manual-edit conflict check (plan §8.1 entry point 2): re-runs the shared
 * validator for ONE candidate placement against the exam's current
 * timetable — its scheduled sessions at their slots plus the context's
 * locks (merged inside the validator). The candidate's own current slot is
 * excluded by validatePlacement, so a move is judged against everything
 * else. Pure check: nothing is written.
 */
export async function validateSessionMove(
  examId: string,
  candidate: SchedulingPlacement
): Promise<{ valid: boolean; issues: SchedulingIssue[] }> {
  const { context, sessionRows } = await buildSchedulingContext(examId, db);

  if (!context.sessions.some((session) => session.id === candidate.sessionId)) {
    throw new ExamServiceError("Session not found for this exam", 404);
  }

  const existing: SchedulingPlacement[] = [];
  for (const row of sessionRows) {
    if (!row.date || !row.startTime || !row.endTime) continue;
    const start = parseTime(row.startTime);
    const end = parseTime(row.endTime);
    if (!start || !end) continue;
    existing.push({
      sessionId: row.id,
      date: row.date,
      startMin: timeToMinutes(start),
      endMin: timeToMinutes(end),
      roomId: row.roomId,
      invigilatorId: row.invigilatorId,
    });
  }

  const issues = validatePlacement(context, existing, candidate);
  return { valid: issues.length === 0, issues };
}

/** GET /api/exams/[id]/audits row (wire-safe). */
export interface ExamAuditRow {
  id: string;
  action: string;
  changedByName: string;
  changedAt: string;
  sessionId: string | null;
  sessionTitle: string | null;
  note: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/**
 * GET /api/exams/[id]/audits — the exam's append-only audit trail (plan
 * §11.1/§16), newest first, with actor names and the changed-field
 * snapshots the UI renders as before → after chips. Session titles are
 * resolved where the referenced session still exists.
 */
export async function getExamAudits(
  examId: string,
  limit = 200
): Promise<ExamAuditRow[]> {
  const rows = await db
    .select({
      id: examAudits.id,
      action: examAudits.action,
      changedByName: users.name,
      changedAt: examAudits.changedAt,
      sessionId: examAudits.sessionId,
      sessionTitle: examSessions.title,
      note: examAudits.note,
      before: examAudits.before,
      after: examAudits.after,
    })
    .from(examAudits)
    .innerJoin(users, eq(examAudits.changedBy, users.id))
    .leftJoin(examSessions, eq(examAudits.sessionId, examSessions.id))
    .where(eq(examAudits.examId, examId))
    .orderBy(desc(examAudits.changedAt))
    .limit(limit);

  return rows.map((row) => ({
    ...row,
    changedAt: row.changedAt.toISOString(),
    before: (row.before as Record<string, unknown> | null) ?? null,
    after: (row.after as Record<string, unknown> | null) ?? null,
  }));
}

/* ── Reports (plan §15.1) ──────────────────────────────────────────────── */

export const EXAM_REPORT_KINDS = [
  "timetable",
  "class-schedule",
  "student-schedule",
  "invigilator-duty",
  "room-allocation",
  "exam-attendance",
  "results",
  "class-performance",
  "pass-fail-stats",
] as const;

export type ExamReportKind = (typeof EXAM_REPORT_KINDS)[number];

/**
 * The exportable table: matches lib/report-export.ts's ExportTable minus
 * the filename (the client adds it), so the server stays export-agnostic.
 */
export interface ExamReportTable {
  title: string;
  subtitle?: string;
  columns: string[];
  rows: (string | number)[][];
}

/** Plan §11.2: withheld = no grade, no pass, zero total. */
const isWithheldResult = (row: {
  passed: boolean;
  grade: string | null;
  obtained: string;
  percent: string;
}): boolean =>
  !row.passed && row.grade === null && row.obtained === "0.00" && row.percent === "0.00";

/**
 * GET /api/exams/[id]/reports/[kind] — assembles one of the nine exam
 * reports (plan §15.1) as a plain table the client exports via the shared
 * lib/report-export.ts helpers. Pure read; no writes, no audit.
 */
export async function getExamReport(
  examId: string,
  kind: ExamReportKind,
  filters: { classId?: string; studentId?: string }
): Promise<ExamReportTable> {
  const { exam, sessionRows, includedStudentIds } = await loadMarksContext(db, examId);

  const scheduled = sessionRows
    .filter((row) => row.date && row.startTime)
    .sort((a, b) =>
      a.date === b.date
        ? timeToMinutes(parseTime(a.startTime!)!) - timeToMinutes(parseTime(b.startTime!)!)
        : a.date!.localeCompare(b.date!)
    );

  const roomIds = Array.from(
    new Set(scheduled.map((row) => row.roomId).filter((id): id is string => Boolean(id)))
  );
  const invigilatorIds = Array.from(
    new Set(
      scheduled
        .map((row) => row.invigilatorId)
        .filter((id): id is string => Boolean(id))
    )
  );

  const roomsById = new Map<string, string>();
  if (roomIds.length > 0) {
    for (const row of await db
      .select({ id: examRooms.id, name: examRooms.name })
      .from(examRooms)
      .where(inArray(examRooms.id, roomIds))) {
      roomsById.set(row.id, row.name);
    }
  }

  const invigilatorsById = new Map<string, string>();
  if (invigilatorIds.length > 0) {
    for (const row of await db
      .select({ id: teachers.id, name: teachers.name })
      .from(teachers)
      .where(inArray(teachers.id, invigilatorIds))) {
      invigilatorsById.set(row.id, row.name);
    }
  }

  const baseTitle = exam.title;

  switch (kind) {
    case "timetable": {
      return {
        title: `Examination Timetable — ${baseTitle}`,
        subtitle: `${exam.startDate} → ${exam.endDate}`,
        columns: ["Date", "Time", "Session", "Duration (min)", "Room", "Invigilator", "Status"],
        rows: scheduled.map((row) => [
          row.date!,
          `${row.startTime} – ${row.endTime}`,
          row.title,
          row.durationMinutes,
          row.roomId ? roomsById.get(row.roomId) ?? "—" : "—",
          row.invigilatorId ? invigilatorsById.get(row.invigilatorId) ?? "—" : "—",
          row.status,
        ]),
      };
    }

    case "class-schedule": {
      if (!filters.classId) {
        throw new ExamServiceError("A class must be selected for the class schedule", 400);
      }
      const [klass] = await db
        .select({ name: classes.name })
        .from(classes)
        .where(eq(classes.id, filters.classId));
      if (!klass) throw new ExamServiceError("Class not found", 404);

      return {
        title: `Class Schedule — ${klass.name}`,
        subtitle: `${baseTitle} · ${exam.startDate} → ${exam.endDate}`,
        columns: ["Date", "Time", "Session", "Duration (min)", "Room", "Invigilator"],
        rows: scheduled.map((row) => [
          row.date!,
          `${row.startTime} – ${row.endTime}`,
          row.title,
          row.durationMinutes,
          row.roomId ? roomsById.get(row.roomId) ?? "—" : "—",
          row.invigilatorId ? invigilatorsById.get(row.invigilatorId) ?? "—" : "—",
        ]),
      };
    }

    case "student-schedule": {
      const targetIds = filters.studentId
        ? includedStudentIds.filter((id) => id === filters.studentId)
        : includedStudentIds;
      const studentsById = await studentNamesById(targetIds);

      const rows: (string | number)[][] = [];
      for (const studentId of targetIds) {
        const student = studentsById.get(studentId);
        if (!student) continue;
        for (const session of scheduled) {
          rows.push([
            student.name,
            student.code ?? "—",
            session.date!,
            `${session.startTime} – ${session.endTime}`,
            session.title,
            session.roomId ? roomsById.get(session.roomId) ?? "—" : "—",
          ]);
        }
      }
      return {
        title: "Student Schedules",
        subtitle: `${baseTitle} · ${targetIds.length} student${targetIds.length === 1 ? "" : "s"}`,
        columns: ["Student", "Code", "Date", "Time", "Session", "Room"],
        rows,
      };
    }

    case "invigilator-duty": {
      return {
        title: "Invigilator Duty Schedule",
        subtitle: baseTitle,
        columns: ["Invigilator", "Date", "Time", "Session", "Room"],
        rows: scheduled
          .filter((row) => row.invigilatorId)
          .map((row) => [
            invigilatorsById.get(row.invigilatorId!) ?? "—",
            row.date!,
            `${row.startTime} – ${row.endTime}`,
            row.title,
            row.roomId ? roomsById.get(row.roomId) ?? "—" : "—",
          ]),
      };
    }

    case "room-allocation": {
      return {
        title: "Room Allocation",
        subtitle: baseTitle,
        columns: ["Room", "Date", "Time", "Session", "Invigilator", "Participants"],
        rows: scheduled.map((row) => [
          row.roomId ? roomsById.get(row.roomId) ?? "—" : "—",
          row.date!,
          `${row.startTime} – ${row.endTime}`,
          row.title,
          row.invigilatorId ? invigilatorsById.get(row.invigilatorId) ?? "—" : "—",
          includedStudentIds.length,
        ]),
      };
    }

    case "exam-attendance": {
      const marksRows = await db
        .select({
          sessionId: examMarks.sessionId,
          studentId: examMarks.studentId,
          status: examMarks.status,
        })
        .from(examMarks)
        .where(
          inArray(
            examMarks.sessionId,
            sessionRows.map((session) => session.id)
          )
        );
      const studentsById = await studentNamesById(
        Array.from(new Set(marksRows.map((row) => row.studentId)))
      );
      const sessionsById = new Map(sessionRows.map((row) => [row.id, row]));

      return {
        title: "Exam Attendance",
        subtitle: baseTitle,
        columns: ["Session", "Date", "Student", "Code", "Status"],
        rows: marksRows
          .map((row) => {
            const session = sessionsById.get(row.sessionId);
            const student = studentsById.get(row.studentId);
            return [
              session?.title ?? row.sessionId,
              session?.date ?? "—",
              student?.name ?? row.studentId,
              student?.code ?? "—",
              row.status,
            ] as (string | number)[];
          })
          .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[2]).localeCompare(String(b[2]))),
      };
    }

    case "results": {
      const rows = await db
        .select({
          studentId: examResults.studentId,
          studentName: students.name,
          studentCode: students.studentId,
          obtained: examResults.obtained,
          percent: examResults.percent,
          grade: examResults.grade,
          passed: examResults.passed,
        })
        .from(examResults)
        .innerJoin(students, eq(examResults.studentId, students.id))
        .where(eq(examResults.examId, examId))
        .orderBy(asc(students.name));

      if (rows.length === 0) {
        throw new ExamServiceError(
          "Results are not published yet — publish them before generating result sheets",
          409
        );
      }

      return {
        title: "Result Sheets",
        subtitle: `${baseTitle} · passing ${exam.passingMarks} marks`,
        columns: ["Student", "Code", "Obtained", "Percent", "Grade", "Result"],
        rows: rows.map((row) => [
          row.studentName,
          row.studentCode ?? "—",
          isWithheldResult(row) ? "Withheld" : row.obtained,
          isWithheldResult(row) ? "—" : `${row.percent}%`,
          row.grade ?? "—",
          isWithheldResult(row) ? "Withheld" : row.passed ? "Passed" : "Failed",
        ]),
      };
    }

    case "class-performance": {
      const rows = await db
        .select({
          studentId: examResults.studentId,
          percent: examResults.percent,
          passed: examResults.passed,
          grade: examResults.grade,
          obtained: examResults.obtained,
        })
        .from(examResults)
        .where(eq(examResults.examId, examId));

      if (rows.length === 0) {
        throw new ExamServiceError(
          "Results are not published yet — publish them before generating performance summaries",
          409
        );
      }

      const enrollments = await db
        .select({
          studentId: studentClasses.studentId,
          className: classes.name,
        })
        .from(studentClasses)
        .innerJoin(classes, eq(studentClasses.classId, classes.id))
        .where(
          inArray(
            studentClasses.studentId,
            rows.map((row) => row.studentId)
          )
        );

      // A student can belong to several classes — they count in each (same
      // convention as the participants' class tooltip).
      const byClass = new Map<string, { percents: number[]; passed: number; withheld: number }>();
      const classOf = new Map<string, string[]>();
      for (const row of enrollments) {
        const list = classOf.get(row.studentId) ?? [];
        list.push(row.className);
        classOf.set(row.studentId, list);
      }

      for (const result of rows) {
        const classNames = classOf.get(result.studentId) ?? ["Unassigned"];
        for (const className of classNames) {
          const bucket = byClass.get(className) ?? { percents: [], passed: 0, withheld: 0 };
          const withheld = isWithheldResult(result);
          if (!withheld) bucket.percents.push(Number(result.percent));
          if (withheld) bucket.withheld += 1;
          else if (result.passed) bucket.passed += 1;
          byClass.set(className, bucket);
        }
      }

      return {
        title: "Class Performance Summary",
        subtitle: baseTitle,
        columns: ["Class", "Students", "Average %", "Pass Rate %", "Withheld"],
        rows: Array.from(byClass.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([className, bucket]) => {
            const count = bucket.percents.length + bucket.withheld;
            const avg =
              bucket.percents.length > 0
                ? bucket.percents.reduce((sum, value) => sum + value, 0) /
                  bucket.percents.length
                : 0;
            return [
              className,
              count,
              Math.round(avg * 100) / 100,
              bucket.percents.length > 0
                ? Math.round((bucket.passed / bucket.percents.length) * 10000) / 100
                : 0,
              bucket.withheld,
            ];
          }),
      };
    }

    case "pass-fail-stats": {
      const rows = await db
        .select({
          passed: examResults.passed,
          grade: examResults.grade,
          obtained: examResults.obtained,
          percent: examResults.percent,
        })
        .from(examResults)
        .where(eq(examResults.examId, examId));

      if (rows.length === 0) {
        throw new ExamServiceError(
          "Results are not published yet — publish them before generating statistics",
          409
        );
      }

      const passed = rows.filter((row) => row.passed).length;
      const failed = rows.filter(
        (row) => !row.passed && !isWithheldResult(row)
      ).length;
      const withheld = rows.filter((row) => isWithheldResult(row)).length;
      const total = rows.length;

      return {
        title: "Pass/Fail Statistics",
        subtitle: baseTitle,
        columns: ["Outcome", "Count", "Share %"],
        rows: [
          ["Passed", passed, Math.round((passed / total) * 10000) / 100],
          ["Failed", failed, Math.round((failed / total) * 10000) / 100],
          ["Withheld", withheld, Math.round((withheld / total) * 10000) / 100],
          ["Total", total, 100],
        ],
      };
    }
  }
}

/** Loads display names for a set of student IDs. */
async function studentNamesById(
  studentIds: string[]
): Promise<Map<string, { name: string; code: string | null }>> {
  const map = new Map<string, { name: string; code: string | null }>();
  if (studentIds.length === 0) return map;
  for (const row of await db
    .select({ id: students.id, name: students.name, code: students.studentId })
    .from(students)
    .where(inArray(students.id, studentIds))) {
    map.set(row.id, { name: row.name, code: row.code });
  }
  return map;
}

/**
 * POST /api/exams/[id]/results/[studentId]/correct — authorized
 * post-publication correction (plan §11.1): requires a published result, a
 * reason, and entries whose sessions belong to this exam; updates
 * exam_marks, recomputes that student's exam_results row in the same
 * transaction, and writes a 'result_corrected' audit carrying the
 * before/after scores + reason.
 */
export async function correctExamResult(
  examId: string,
  studentId: string,
  input: { reason: string; entries: CorrectionEntryInput[] },
  adminUserId: string
): Promise<ExamResultRow> {
  return db.transaction(async (tx) => {
    const [examBefore] = await tx
      .select()
      .from(exams)
      .where(eq(exams.id, examId))
      .for("update");

    if (!examBefore) throw new ExamServiceError("Exam not found", 404);
    if (!examBefore.resultsPublishedAt) {
      throw new ExamServiceError(
        "Results must be published before corrections are possible",
        409
      );
    }

    const { exam, sessionRows } = await loadMarksContext(tx, examId);

    const [participant] = await tx
      .select({ id: examParticipants.id })
      .from(examParticipants)
      .where(
        and(eq(examParticipants.examId, examId), eq(examParticipants.studentId, studentId))
      );
    if (!participant) {
      throw new ExamServiceError("Student is not on this exam's roster", 404);
    }

    const sessionsById = new Map(sessionRows.map((session) => [session.id, session]));
    for (const entry of input.entries) {
      const session = sessionsById.get(entry.sessionId);
      if (!session) {
        throw new ExamServiceError(
          "A correction entry references a session that does not belong to this exam",
          400
        );
      }
      if (session.status === "cancelled") {
        throw new ExamServiceError(
          `Session "${session.title}" is cancelled and cannot be corrected`,
          409
        );
      }
    }

    // Before/after score snapshots for the audit trail (plan §11.1: the
    // originally published values stay reconstructable from exam_audits).
    const [resultBefore] = await tx
      .select({
        obtained: examResults.obtained,
        percent: examResults.percent,
        grade: examResults.grade,
        passed: examResults.passed,
      })
      .from(examResults)
      .where(and(eq(examResults.examId, examId), eq(examResults.studentId, studentId)));

    const now = new Date();
    for (const entry of input.entries) {
      const normalized = {
        marks: entry.status === "present" ? marksToString(entry.marks) : null,
        status: entry.status,
        comment: entry.comment?.trim() || null,
      };
      await tx
        .insert(examMarks)
        .values({
          sessionId: entry.sessionId,
          studentId,
          ...normalized,
          enteredBy: adminUserId,
          enteredAt: now,
          updatedBy: adminUserId,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [examMarks.sessionId, examMarks.studentId],
          set: { ...normalized, updatedBy: adminUserId, updatedAt: now },
        });
    }

    const computed = await computeAndUpsertResult(
      tx,
      exam,
      sessionRows,
      studentId,
      adminUserId
    );

    await tx.insert(examAudits).values({
      examId,
      action: "result_corrected",
      changedBy: adminUserId,
      before: resultBefore ?? null,
      after: {
        obtained: computed.obtained,
        percent: computed.percent,
        grade: computed.grade,
        passed: computed.passed,
      },
      note: input.reason,
    });

    const [student] = await tx
      .select({
        name: students.name,
        fatherName: students.fatherName,
        studentCode: students.studentId,
      })
      .from(students)
      .where(eq(students.id, studentId));

    return {
      studentId,
      studentName: student?.name ?? "",
      fatherName: student?.fatherName ?? "",
      studentCode: student?.studentCode ?? null,
      obtained: computed.obtained,
      percent: computed.percent,
      grade: computed.grade,
      passed: computed.passed,
      totalSessions: computed.totalSessions,
      absentSessions: computed.absentSessions,
      publishedAt: now.toISOString(),
    };
  });
}
