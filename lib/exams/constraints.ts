/**
 * Pure constraint validators + reason builders for exam timetables.
 * The single source of truth for the plan's hard constraints (§7.1, §8.1):
 * the generator, the manual-edit validate endpoint, and the Apply
 * transaction all call `validateTimetable` — they cannot drift apart.
 *
 * Pure module: no DB, no React, no Date-object arithmetic beyond UTC
 * weekday lookup (deterministic, no timezone drift).
 */

import type {
  SchedulingContext,
  SchedulingIssue,
  SchedulingPlacement,
  SchedulingSession,
} from "./types";

/** True when two same-day intervals overlap (half-open logic). */
export function intervalsOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** True when two placements are on the same date and overlap in time. */
export function placementsOverlap(
  a: Pick<SchedulingPlacement, "date" | "startMin" | "endMin">,
  b: Pick<SchedulingPlacement, "date" | "startMin" | "endMin">
): boolean {
  return (
    a.date === b.date &&
    intervalsOverlap(a.startMin, a.endMin, b.startMin, b.endMin)
  );
}

/** Gap in minutes between two same-day, non-overlapping intervals. */
export function sameDayGap(
  a: Pick<SchedulingPlacement, "date" | "startMin" | "endMin">,
  b: Pick<SchedulingPlacement, "date" | "startMin" | "endMin">
): number {
  if (a.date !== b.date) return Number.POSITIVE_INFINITY;
  if (a.endMin <= b.startMin) return b.startMin - a.endMin;
  if (b.endMin <= a.startMin) return a.startMin - b.endMin;
  return -1; // overlapping
}

/** UTC weekday of a `YYYY-MM-DD` string — 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Distinct students shared by two sessions (or undefined loads). */
export function sharedStudents(
  a: { studentIds?: string[] },
  b: { studentIds?: string[] }
): string[] {
  if (!a.studentIds || !b.studentIds) return [];
  const set = new Set(a.studentIds);
  const shared: string[] = [];
  for (const id of b.studentIds) {
    if (set.has(id)) shared.push(id);
  }
  return shared;
}

/** Classes shared by two sessions. */
export function sharedClasses(
  a: { classIds?: string[] },
  b: { classIds?: string[] }
): string[] {
  if (!a.classIds || !b.classIds) return [];
  const set = new Set(a.classIds);
  return b.classIds.filter((id) => set.has(id));
}

const sessionById = (context: SchedulingContext) => {
  const map = new Map<string, SchedulingSession>();
  for (const session of context.sessions) map.set(session.id, session);
  return map;
};

/**
 * Validates a complete candidate timetable — every placement of the exam
 * plus its locked placements (own pinned sessions and other exams'
 * sessions). Returns ALL hard-constraint violations; an empty array means
 * the timetable is applyable.
 *
 * Locks are validated too ("contradictions reported, not silently fixed"):
 * two overlapping locked sessions produce issues, but the past-date rule
 * (H10) deliberately skips locks — a lock in the past already happened.
 */
export function validateTimetable(
  context: SchedulingContext,
  placements: SchedulingPlacement[]
): SchedulingIssue[] {
  const issues: SchedulingIssue[] = [];
  const sessions = sessionById(context);
  const lockedById = new Map(context.locked.map((lock) => [lock.sessionId, lock]));

  // Every generated placement must reference a real, unlocked session, and
  // a session may only appear once across placements + locks. A placement
  // for a locked session is accepted when it re-submits the lock's exact
  // slot (Apply revalidates full proposals that include the locks) and
  // reported as a contradiction when it tries to move it.
  const seen = new Set<string>();

  const generated: SchedulingPlacement[] = [];
  for (const placement of placements) {
    const lock = lockedById.get(placement.sessionId);
    if (lock) {
      const identical =
        lock.date === placement.date &&
        lock.startMin === placement.startMin &&
        lock.endMin === placement.endMin &&
        lock.roomId === placement.roomId &&
        (lock.invigilatorId ?? null) === (placement.invigilatorId ?? null);
      if (!identical) {
        issues.push({
          code: "lock-contradiction",
          sessionId: placement.sessionId,
          message: `Session ${placement.sessionId} is locked and its slot cannot be changed.`,
        });
      } else if (seen.has(placement.sessionId)) {
        issues.push({
          code: "lock-contradiction",
          sessionId: placement.sessionId,
          message: `Session ${placement.sessionId} appears more than once in the timetable.`,
        });
      }
      seen.add(placement.sessionId);
      continue; // the locked entry below already represents this session
    }
    if (seen.has(placement.sessionId)) {
      issues.push({
        code: "lock-contradiction",
        sessionId: placement.sessionId,
        message: `Session ${placement.sessionId} appears more than once in the timetable.`,
      });
      continue;
    }
    seen.add(placement.sessionId);
    if (!sessions.has(placement.sessionId)) {
      issues.push({
        code: "lock-contradiction",
        sessionId: placement.sessionId,
        message: `Placement references unknown session ${placement.sessionId}.`,
      });
    }
    generated.push(placement);
  }

  // Everything under validation: locked entries + generated placements,
  // with session loads resolved (own sessions from context, locks carry
  // theirs).
  const all = [
    ...context.locked.map((lock) => ({
      placement: lock as SchedulingPlacement,
      studentIds: lock.studentIds ?? [],
      classIds: lock.classIds ?? [],
      isLocked: true,
      isExternal: Boolean(lock.external),
    })),
    ...generated.map((placement) => {
      const session = sessions.get(placement.sessionId);
      return {
        placement,
        studentIds: session?.studentIds ?? [],
        classIds: session?.classIds ?? [],
        isLocked: false,
        isExternal: false,
      };
    }),
  ];

  const roomsById = new Map(context.rooms.map((room) => [room.id, room]));
  const today = context.today;

  // ── Per-session checks (capacity, room required, window, past date) ────
  for (const entry of all) {
    const { placement } = entry;
    const session = sessions.get(placement.sessionId);

    // Room required (v1) — external locks may legitimately have no room yet;
    // they constrain nothing and are validated by their own exam.
    if (!placement.roomId) {
      if (!entry.isExternal) {
        issues.push({
          code: "room-required",
          sessionId: placement.sessionId,
          message: "Every scheduled session needs exactly one room (v1).",
        });
      }
    } else {
      const room = roomsById.get(placement.roomId);
      if (!room) {
        issues.push({
          code: "room-required",
          sessionId: placement.sessionId,
          message: `Assigned room ${placement.roomId} does not exist.`,
        });
      } else {
        const participants = entry.studentIds.length;
        if (participants > room.capacity) {
          issues.push({
            code: "room-capacity",
            sessionId: placement.sessionId,
            message: `${session?.title ?? placement.sessionId} has ${participants} participants but ${room.name} seats ${room.capacity}.`,
          });
        }
      }
    }

    // H8: window compliance — date exists with a slot containing the span.
    // Another exam's session may legitimately fall outside this exam's own
    // window, so external locks are exempt from this check only.
    const day = context.days.find((candidate) => candidate.date === placement.date);
    if (!entry.isExternal) {
      if (!day) {
        issues.push({
          code: "window-compliance",
          sessionId: placement.sessionId,
          message: `${placement.date} is not an available exam day.`,
        });
      } else {
        const fits = day.slots.some(
          (slot) =>
            placement.startMin >= slot.startMin &&
            placement.endMin <= slot.endMin
        );
        if (!fits) {
          issues.push({
            code: "window-compliance",
            sessionId: placement.sessionId,
            message: `${session?.title ?? placement.sessionId} does not fit inside any available time window on ${placement.date}.`,
          });
        }
      }
    }

    // H10: new placements never in the past (locks already happened).
    if (!entry.isLocked && placement.date < today) {
      issues.push({
        code: "past-date",
        sessionId: placement.sessionId,
        message: `${session?.title ?? placement.sessionId} is placed on ${placement.date}, which is in the past.`,
      });
    }
  }

  // ── Pairwise checks ─────────────────────────────────────────────────────
  for (let i = 0; i < all.length; i += 1) {
    for (let j = i + 1; j < all.length; j += 1) {
      const a = all[i];
      const b = all[j];
      const labelA = sessions.get(a.placement.sessionId)?.title ?? a.placement.sessionId;
      const labelB = sessions.get(b.placement.sessionId)?.title ?? b.placement.sessionId;

      if (!placementsOverlap(a.placement, b.placement)) {
        // H2 still applies to non-overlapping same-day pairs (rest gap).
        if (a.placement.date === b.placement.date) {
          const gap = sameDayGap(a.placement, b.placement);
          const shared = sharedStudents(a, b);
          if (
            shared.length > 0 &&
            gap >= 0 &&
            gap < context.rules.minRestMinutes
          ) {
            issues.push({
              code: "min-rest",
              sessionId: a.placement.sessionId,
              otherSessionId: b.placement.sessionId,
              message: `"${labelA}" and "${labelB}" share ${shared.length} student${shared.length === 1 ? "" : "s"} with only ${gap} min between them — at least ${context.rules.minRestMinutes} min rest is required.`,
            });
          }
        }
        continue;
      }

      // H1: student overlap.
      const shared = sharedStudents(a, b);
      if (shared.length > 0) {
        issues.push({
          code: "student-overlap",
          sessionId: a.placement.sessionId,
          otherSessionId: b.placement.sessionId,
          message: `"${labelA}" and "${labelB}" overlap in time and share ${shared.length} student${shared.length === 1 ? "" : "s"}.`,
        });
      }

      // H5: class overlap (cohort-level shortcut of the same rule).
      if (sharedClasses(a, b).length > 0) {
        issues.push({
          code: "class-overlap",
          sessionId: a.placement.sessionId,
          otherSessionId: b.placement.sessionId,
          message: `"${labelA}" and "${labelB}" overlap in time and draw from the same class.`,
        });
      }

      // H6: room conflict.
      if (a.placement.roomId && a.placement.roomId === b.placement.roomId) {
        issues.push({
          code: "room-conflict",
          sessionId: a.placement.sessionId,
          otherSessionId: b.placement.sessionId,
          message: `"${labelA}" and "${labelB}" are booked into the same room at the same time.`,
        });
      }

      // H4: invigilator conflict.
      if (
        a.placement.invigilatorId &&
        a.placement.invigilatorId === b.placement.invigilatorId
      ) {
        issues.push({
          code: "invigilator-conflict",
          sessionId: a.placement.sessionId,
          otherSessionId: b.placement.sessionId,
          message: `The same invigilator is assigned to "${labelA}" and "${labelB}" at the same time.`,
        });
      }
    }
  }

  // ── H3: max exams per student per day ───────────────────────────────────
  const perDay = new Map<string, Map<string, string[]>>(); // date → student → sessionIds
  for (const entry of all) {
    if (entry.studentIds.length === 0) continue;
    let students = perDay.get(entry.placement.date);
    if (!students) {
      students = new Map();
      perDay.set(entry.placement.date, students);
    }
    for (const studentId of entry.studentIds) {
      const list = students.get(studentId) ?? [];
      list.push(entry.placement.sessionId);
      students.set(studentId, list);
    }
  }
  for (const [date, students] of perDay) {
    for (const [studentId, sessionIds] of students) {
      if (sessionIds.length > context.rules.maxExamsPerStudentPerDay) {
        issues.push({
          code: "max-per-day",
          sessionId: sessionIds[0],
          message: `Student ${studentId} would sit ${sessionIds.length} exams on ${date} — the daily limit is ${context.rules.maxExamsPerStudentPerDay}.`,
        });
      }
    }
  }

  return issues;
}

/**
 * Validates a single candidate placement against a (mostly complete)
 * timetable — the manual-edit entry point (§8.1). Returns only the issues
 * the candidate participates in; empty means the move is safe.
 */
export function validatePlacement(
  context: SchedulingContext,
  placements: SchedulingPlacement[],
  candidate: SchedulingPlacement
): SchedulingIssue[] {
  const others = placements.filter(
    (placement) => placement.sessionId !== candidate.sessionId
  );
  return validateTimetable(context, [...others, candidate]).filter(
    (issue) =>
      issue.sessionId === candidate.sessionId ||
      issue.otherSessionId === candidate.sessionId
  );
}
