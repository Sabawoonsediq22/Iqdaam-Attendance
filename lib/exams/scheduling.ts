/**
 * The exam timetable generator — pure TypeScript, dependency-free
 * (plan §6): constraint-based greedy placement with conflict-aware
 * ordering and bounded backtracking. Receives a plain snapshot
 * (SchedulingContext) and returns a proposal (SchedulingResult) —
 * nothing here touches the DB; only "Apply" persists (plan §5.1).
 *
 * Deterministic: the same context + seed always produce the same
 * timetable; a different seed produces an equally valid alternative.
 */

import {
  intervalsOverlap,
  placementsOverlap,
  sameDayGap,
  sharedStudents,
  validateTimetable,
  weekdayOf,
} from "./constraints";
import type {
  SchedulingContext,
  SchedulingIssue,
  SchedulingPlacement,
  SchedulingResult,
  SchedulingSession,
  SchedulingWarning,
} from "./types";

/** Candidate start times are enumerated at 15-minute granularity. */
const SLOT_STEP_MINUTES = 15;

/** Bounded repair budget (plan §6.3 step 4): guarantees termination. */
const MAX_BACKTRACK_STATES = 200;
const MAX_CANDIDATE_ATTEMPTS = 20000;

/**
 * Soft-constraint weights (plan §7.2). Fixed in code for v1 — tunable
 * weights are a UI trap until the semantics settle.
 */
const W_SPREAD = 8; // S1: each extra same-day exam of a shared student
const W_PERIOD = 3; // S2: period-of-day preference mismatch
const W_COMPACT = 1; // S6: penalty per day offset (compact timetable)
const W_ROOM_BALANCE = 2; // S3: each prior use of the same room
const W_COHORT_ROOM = 2; // S4: switching a cohort's room between papers
const W_BREAK = 1; // S5: tight break before a large cohort
const W_JITTER = 0.01; // seeded tie-break noise

/** mulberry32 — small, fast, deterministic PRNG for seeding. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Internal placement entry: the slot plus resolved participant load. */
interface PlacedEntry {
  placement: SchedulingPlacement;
  studentIds: string[];
  classIds: string[];
  sessionTitle: string;
  isLocked: boolean;
  isExternal: boolean;
}

/** True when two sessions must not overlap: shared student or class. */
function sharesCohort(a: PlacedEntry, b: { studentIds: string[]; classIds: string[] }): boolean {
  if (sharedStudents(a, b).length > 0) return true;
  const set = new Set(a.classIds);
  return b.classIds.some((id) => set.has(id));
}

/** True when the room is free for the window (with turnaround). */
function roomIsFree(
  state: PlacedEntry[],
  roomId: string,
  date: string,
  startMin: number,
  endMin: number,
  turnaround: number
): boolean {
  return !state.some(
    (entry) =>
      entry.placement.roomId === roomId &&
      entry.placement.date === date &&
      (intervalsOverlap(startMin, endMin, entry.placement.startMin, entry.placement.endMin) ||
        (turnaround > 0 &&
          sameDayGap(
            { date, startMin, endMin },
            entry.placement
          ) < turnaround))
  );
}

/** True when the invigilator is free for the window. */
function invigilatorIsFree(
  state: PlacedEntry[],
  invigilatorId: string,
  date: string,
  startMin: number,
  endMin: number
): boolean {
  return !state.some(
    (entry) =>
      entry.placement.invigilatorId === invigilatorId &&
      placementsOverlap(
        { date, startMin, endMin },
        entry.placement
      )
  );
}

/**
 * Number of students in `session` that already sit an exam on `date`
 * (S1 spread penalty input).
 */
function studentsBusyThatDay(
  session: { studentIds: string[] },
  state: PlacedEntry[],
  date: string
): number {
  const busy = new Set<string>();
  for (const entry of state) {
    if (entry.placement.date !== date) continue;
    for (const studentId of sharedStudents(entry, session)) busy.add(studentId);
  }
  return busy.size;
}

/** Counts each room's prior uses (S3 room-balance penalty input). */
function roomUsage(state: PlacedEntry[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const entry of state) {
    if (!entry.placement.roomId) continue;
    usage.set(entry.placement.roomId, (usage.get(entry.placement.roomId) ?? 0) + 1);
  }
  return usage;
}

/**
 * Soft-penalty sum over a complete timetable (S1–S4, S6; lower is better).
 * Exported so the UI can display the score and the Apply flow can compare
 * alternatives.
 */
export function computeSoftScore(
  context: SchedulingContext,
  placements: SchedulingPlacement[]
): number {
  const sessionsById = new Map(context.sessions.map((s) => [s.id, s]));
  const entries: PlacedEntry[] = [
    ...context.locked.map((lock) => ({
      placement: lock,
      studentIds: lock.studentIds ?? [],
      classIds: lock.classIds ?? [],
      sessionTitle: "",
      isLocked: true,
      isExternal: Boolean(lock.external),
    })),
    ...placements.map((placement) => {
      const session = sessionsById.get(placement.sessionId);
      return {
        placement,
        studentIds: session?.studentIds ?? [],
        classIds: session?.classIds ?? [],
        sessionTitle: session?.title ?? "",
        isLocked: false,
        isExternal: false,
      };
    }),
  ];

  const daysOrder = new Map(context.days.map((day, index) => [day.date, index]));
  const usage = roomUsage(entries);
  const cohortRoom = new Map<string, string>();

  let score = 0;

  for (const entry of entries) {
    const { placement } = entry;
    const session = sessionsById.get(placement.sessionId);
    const duration = session?.durationMinutes ?? placement.endMin - placement.startMin;

    // S6: compact timetable.
    score += W_COMPACT * (daysOrder.get(placement.date) ?? 0);

    // S2: period preference (default heuristic: long papers in the morning).
    const mid = (placement.startMin + placement.endMin) / 2;
    const mismatch =
      context.rules.preferredPeriod === "morning"
        ? mid > context.rules.morningEndsMin
        : context.rules.preferredPeriod === "afternoon"
          ? mid < context.rules.morningEndsMin
          : duration >= 90
            ? mid > context.rules.morningEndsMin
            : mid < context.rules.morningEndsMin;
    if (mismatch) score += W_PERIOD;

    // S3: room balance (placements without a room contribute nothing).
    if (placement.roomId) {
      score += W_ROOM_BALANCE * Math.max(0, (usage.get(placement.roomId) ?? 1) - 1);
    }

    // S4: keep a cohort's papers in the same room.
    if (placement.roomId) {
      for (const classId of entry.classIds) {
        const previous = cohortRoom.get(classId);
        if (previous && previous !== placement.roomId) score += W_COHORT_ROOM;
        cohortRoom.set(classId, placement.roomId);
      }
    }
  }

  // S1: count students with ≥2 exams on one date.
  const studentDayCount = new Map<string, number>();
  for (const entry of entries) {
    if (entry.studentIds.length === 0) continue;
    for (const studentId of entry.studentIds) {
      const key = `${entry.placement.date}|${studentId}`;
      studentDayCount.set(key, (studentDayCount.get(key) ?? 0) + 1);
    }
  }
  for (const count of studentDayCount.values()) {
    if (count > 1) score += W_SPREAD * (count - 1);
  }

  return score;
}

interface Candidate {
  date: string;
  dayIndex: number;
  startMin: number;
  endMin: number;
  roomId: string;
  invigilatorId: string | null;
  score: number;
}

/** Blocker tallies for one session's failed enumeration (diagnosis input). */
type Blockers = Partial<
  Record<
    | "student-overlap"
    | "class-overlap"
    | "min-rest"
    | "max-per-day"
    | "room-free"
    | "room-capacity"
    | "invigilator-free"
    | "slot-overflow",
    number
  >
>;

/**
 * Enumerates and scores every feasible slot for `session` against the
 * current partial timetable. Starts are stepped at 15-minute granularity
 * inside each available window.
 */
function enumerateCandidates(
  context: SchedulingContext,
  session: SchedulingSession,
  state: PlacedEntry[],
  daysOrder: Map<string, number>,
  rng: () => number
): { candidates: Candidate[]; blockers: Blockers } {
  const candidates: Candidate[] = [];
  const blockers: Blockers = {};
  const bump = (code: keyof Blockers) => {
    blockers[code] = (blockers[code] ?? 0) + 1;
  };

  const participants = session.studentIds.length;
  const usage = roomUsage(state);
  const cohortRoom = new Map<string, string>();
  for (const entry of state) {
    if (!entry.placement.roomId) continue;
    for (const classId of entry.classIds) cohortRoom.set(classId, entry.placement.roomId);
  }

  for (const day of context.days) {
    if (day.date < context.today) continue; // H10
    const sameDate = state.filter((entry) => entry.placement.date === day.date);

    for (const slot of day.slots) {
      if (slot.endMin - slot.startMin < session.durationMinutes) {
        bump("slot-overflow");
        continue;
      }

      for (
        let startMin = slot.startMin;
        startMin + session.durationMinutes <= slot.endMin;
        startMin += SLOT_STEP_MINUTES
      ) {
        const endMin = startMin + session.durationMinutes;
        let blocked = false;

        // H1/H5 overlap + H2 rest against same-date linked sessions.
        for (const entry of sameDate) {
          if (!sharesCohort(entry, session)) continue;
          if (placementsOverlap({ date: day.date, startMin, endMin }, entry.placement)) {
            bump(sharedStudents(entry, session).length > 0 ? "student-overlap" : "class-overlap");
            blocked = true;
            break;
          }
          const gap = sameDayGap({ date: day.date, startMin, endMin }, entry.placement);
          if (
            sharedStudents(entry, session).length > 0 &&
            gap >= 0 &&
            gap < context.rules.minRestMinutes
          ) {
            bump("min-rest");
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        // H3: daily cap per shared student.
        for (const entry of sameDate) {
          const shared = sharedStudents(entry, session);
          if (shared.length === 0) continue;
          for (const studentId of shared) {
            const alreadyToday = sameDate.filter((other) =>
              other.studentIds.includes(studentId)
            ).length;
            if (alreadyToday + 1 > context.rules.maxExamsPerStudentPerDay) {
              bump("max-per-day");
              blocked = true;
              break;
            }
          }
          if (blocked) break;
        }
        if (blocked) continue;

        // H7/H6: rooms big enough and free for the window.
        const freeRooms = context.rooms
          .filter((room) => room.capacity >= participants)
          .filter((room) =>
            roomIsFree(
              state,
              room.id,
              day.date,
              startMin,
              endMin,
              context.rules.roomTurnaroundMinutes
            )
          );

        if (freeRooms.length === 0) {
          const biggest = Math.max(0, ...context.rooms.map((room) => room.capacity));
          bump(participants > biggest ? "room-capacity" : "room-free");
          continue;
        }

        // H4: a free invigilator.
        const freeInvigilators = context.invigilatorIds.filter((id) =>
          invigilatorIsFree(state, id, day.date, startMin, endMin)
        );
        if (freeInvigilators.length === 0) {
          bump("invigilator-free");
          continue;
        }

        // ── Score this candidate (soft penalties + seeded jitter) ────────
        let score = 0;
        const dayIndex = daysOrder.get(day.date) ?? 0;

        score += W_COMPACT * dayIndex; // S6

        const mid = (startMin + endMin) / 2;
        const prefersMorning =
          context.rules.preferredPeriod === "morning" ||
          (context.rules.preferredPeriod === null &&
            session.durationMinutes >= 90);
        const wantsAfternoon =
          context.rules.preferredPeriod === "afternoon" ||
          (context.rules.preferredPeriod === null &&
            session.durationMinutes < 90);
        if (prefersMorning && mid > context.rules.morningEndsMin) score += W_PERIOD;
        if (wantsAfternoon && mid < context.rules.morningEndsMin) score += W_PERIOD;

        score += W_SPREAD * studentsBusyThatDay(session, state, day.date); // S1

        // Best room: least-used, cohort-stable, preferring bigger when tied.
        let bestRoom = freeRooms[0];
        let bestRoomScore = Number.POSITIVE_INFINITY;
        for (const room of freeRooms) {
          let roomScore =
            W_ROOM_BALANCE * (usage.get(room.id) ?? 0);
          for (const classId of session.classIds) {
            if (cohortRoom.get(classId) && cohortRoom.get(classId) !== room.id) {
              roomScore += W_COHORT_ROOM;
            }
          }
          // Tie-break: waste as little capacity as possible.
          roomScore += (room.capacity - participants) / 1000;
          if (roomScore < bestRoomScore) {
            bestRoomScore = roomScore;
            bestRoom = room;
          }
        }
        score += bestRoomScore;

        // S5: a tight break before a big cohort is mildly penalized.
        for (const entry of sameDate) {
          if (
            sharedStudents(entry, session).length > 0 &&
            entry.studentIds.length >= 10
          ) {
            const gap = sameDayGap(
              { date: day.date, startMin, endMin },
              entry.placement
            );
            if (gap >= 0 && gap < 2 * context.rules.minRestMinutes) {
              score += W_BREAK;
            }
          }
        }

        // S7: class teacher first, else least-loaded free invigilator.
        let invigilatorId: string | null = null;
        if (context.rules.classTeacherFirst) {
          const classTeacher = session.classIds
            .map((classId) => context.classTeachers?.[classId] ?? null)
            .find((id): id is string => Boolean(id));
          if (
            classTeacher &&
            context.invigilatorIds.includes(classTeacher) &&
            invigilatorIsFree(state, classTeacher, day.date, startMin, endMin)
          ) {
            invigilatorId = classTeacher;
          }
        }
        if (!invigilatorId) {
          const load = new Map<string, number>();
          for (const entry of state) {
            if (entry.placement.invigilatorId) {
              load.set(
                entry.placement.invigilatorId,
                (load.get(entry.placement.invigilatorId) ?? 0) + 1
              );
            }
          }
          invigilatorId = freeInvigilators.reduce((best, id) =>
            (load.get(id) ?? 0) < (load.get(best) ?? 0) ? id : best
          , freeInvigilators[0]);
        }

        score += rng() * W_JITTER; // seeded tie-break

        candidates.push({
          date: day.date,
          dayIndex,
          startMin,
          endMin,
          roomId: bestRoom.id,
          invigilatorId,
          score,
        });
      }
    }
  }

  // Stable sort: score ascending (jitter makes exact ties vanishingly rare,
  // and the seeded PRNG keeps the order deterministic).
  candidates.sort((a, b) => a.score - b.score);

  return { candidates, blockers };
}

/** Turns a session's blocker tallies into precise unscheduled reasons. */
function blockersToReasons(
  session: SchedulingSession,
  blockers: Blockers,
  context: SchedulingContext
): SchedulingIssue[] {
  const reasons: SchedulingIssue[] = [];
  const participants = session.studentIds.length;
  const biggestRoom = Math.max(0, ...context.rooms.map((room) => room.capacity));

  if ((blockers["slot-overflow"] ?? 0) > 0) {
    reasons.push({
      code: "slot-overflow",
      sessionId: session.id,
      message: `"${session.title}" runs ${session.durationMinutes} min but no available window is that long. Extend a daily slot or shorten the paper.`,
    });
  }
  if (participants > biggestRoom) {
    reasons.push({
      code: "oversized-cohort",
      sessionId: session.id,
      message: `"${session.title}" has ${participants} participants but the largest available room seats ${biggestRoom}. Add a bigger room, or split this paper into two sessions.`,
    });
  }
  if ((blockers["student-overlap"] ?? 0) > 0) {
    reasons.push({
      code: "student-overlap",
      sessionId: session.id,
      message: `Every candidate slot for "${session.title}" overlapped another session sharing these participants. Add days or widen the daily windows.`,
    });
  }
  if ((blockers["max-per-day"] ?? 0) > 0) {
    reasons.push({
      code: "max-per-day",
      sessionId: session.id,
      message: `Placing "${session.title}" would exceed the ${context.rules.maxExamsPerStudentPerDay}-exams-per-day limit for its participants. Raise the daily limit or add days.`,
    });
  }
  if ((blockers["min-rest"] ?? 0) > 0) {
    reasons.push({
      code: "min-rest",
      sessionId: session.id,
      message: `No candidate slot leaves the required ${context.rules.minRestMinutes} min of rest around the other exams these students sit that day.`,
    });
  }
  if ((blockers["room-capacity"] ?? 0) > 0 || (blockers["room-free"] ?? 0) > 0) {
    reasons.push({
      code: "room-conflict",
      sessionId: session.id,
      message: `No suitable room was free at any candidate time for "${session.title}". Add rooms, extend the window, or move sibling papers.`,
    });
  }
  if ((blockers["invigilator-free"] ?? 0) > 0) {
    reasons.push({
      code: "invigilator-conflict",
      sessionId: session.id,
      message: `No invigilator was free at any candidate time for "${session.title}". Add invigilators or widen the window.`,
    });
  }
  if (reasons.length === 0) {
    reasons.push({
      code: "no-free-slot",
      sessionId: session.id,
      message: `"${session.title}" could not be placed in the remaining conflict-free slots within the window.`,
    });
  }
  return reasons;
}

/**
 * Runs the full generation pipeline (plan §6.3): feasibility pre-checks →
 * most-constrained-first ordering → greedy placement → bounded repair.
 * Returns a proposal; nothing is persisted.
 */
export function generateTimetable(
  context: SchedulingContext,
  options: { seed?: number } = {}
): SchedulingResult {
  const seed = options.seed ?? 1;
  const rng = mulberry32(seed);

  const sessionsById = new Map(context.sessions.map((session) => [session.id, session]));
  const infeasibleReasons: SchedulingIssue[] = [];

  // ── Step 1: feasibility pre-checks ───────────────────────────────────────
  const futureDays = context.days.filter((day) => day.date >= context.today);

  if (context.sessions.length > 0 && futureDays.length === 0) {
    infeasibleReasons.push({
      code: "window-empty",
      message:
        "There are no available exam days in the window at or after today. Add days or move the exam window forward.",
    });
  }

  if (
    context.sessions.length > 0 &&
    futureDays.length > 0 &&
    context.rooms.length === 0
  ) {
    infeasibleReasons.push({
      code: "no-rooms",
      message: "No active rooms are configured. Every scheduled session needs one room.",
    });
  }

  if (
    context.sessions.length > 0 &&
    futureDays.length > 0 &&
    context.invigilatorIds.length === 0
  ) {
    infeasibleReasons.push({
      code: "no-invigilators",
      message: "No active teachers are available to invigilate. Add invigilators or assign them later.",
    });
  }

  const biggestRoom = Math.max(0, ...context.rooms.map((room) => room.capacity));

  // Sessions that can never be placed, with the reason.
  const unschedulable = new Map<string, SchedulingIssue[]>();
  for (const session of context.sessions) {
    const participants = session.studentIds.length;
    if (participants > biggestRoom) {
      const reason: SchedulingIssue = {
        code: "oversized-cohort",
        sessionId: session.id,
        message: `"${session.title}" has ${participants} participants but the largest available room seats ${biggestRoom}. Add a bigger room, or split this paper into two sessions.`,
      };
      unschedulable.set(session.id, [reason]);
      infeasibleReasons.push(reason);
      continue;
    }
    const longestSlot = Math.max(
      0,
      ...futureDays.flatMap((day) => day.slots.map((slot) => slot.endMin - slot.startMin))
    );
    if (futureDays.length > 0 && session.durationMinutes > longestSlot) {
      const reason: SchedulingIssue = {
        code: "slot-overflow",
        sessionId: session.id,
        message: `"${session.title}" runs ${session.durationMinutes} min but the longest available window is ${longestSlot} min.`,
      };
      unschedulable.set(session.id, [reason]);
      infeasibleReasons.push(reason);
    }
  }

  // Cohort-density estimate: sessions per class vs days × daily cap.
  const perClassSessions = new Map<string, number>();
  for (const session of context.sessions) {
    for (const classId of session.classIds) {
      perClassSessions.set(classId, (perClassSessions.get(classId) ?? 0) + 1);
    }
  }
  for (const [classId, count] of perClassSessions) {
    if (count > context.rules.maxExamsPerStudentPerDay * futureDays.length) {
      infeasibleReasons.push({
        code: "cohort-density",
        message: `The cohort of class ${classId} sits ${count} papers but the window allows at most ${context.rules.maxExamsPerStudentPerDay * futureDays.length} under the daily cap. Raise the limit or add days.`,
      });
    }
  }

  // Total-minutes estimate — parallelism-aware: at most
  // min(#rooms, #invigilators) sessions can ever run at the same minute,
  // so a naïve "sum of durations vs window minutes" bound would falsely
  // reject windows where disjoint cohorts sit papers in parallel.
  const totalNeeded = context.sessions.reduce((sum, s) => sum + s.durationMinutes, 0);
  const windowMinutes = futureDays.reduce(
    (sum, day) =>
      sum + day.slots.reduce((slotSum, slot) => slotSum + (slot.endMin - slot.startMin), 0),
    0
  );
  const maxConcurrent = Math.max(
    1,
    Math.min(context.rooms.length, context.invigilatorIds.length)
  );
  if (totalNeeded > windowMinutes * maxConcurrent) {
    infeasibleReasons.push({
      code: "insufficient-total-minutes",
      message: `${context.sessions.length} papers need ${totalNeeded} exam-minutes in total, but the window offers at most ${windowMinutes * maxConcurrent} (${windowMinutes} window-minutes × ${maxConcurrent} parallel session${maxConcurrent === 1 ? "" : "s"}). Add days, extend daily slots, or shorten durations.`,
    });
  }

  // Locked contradictions: validate the locked set alone.
  const lockIssues = validateTimetable(context, []).filter(
    (issue) => issue.code !== "room-required" || context.locked.length > 0
  );
  for (const issue of lockIssues) {
    if (
      issue.code === "room-required" ||
      issue.code === "window-compliance" ||
      issue.code === "room-capacity" ||
      issue.code === "student-overlap" ||
      issue.code === "class-overlap" ||
      issue.code === "room-conflict" ||
      issue.code === "invigilator-conflict" ||
      issue.code === "min-rest" ||
      issue.code === "max-per-day" ||
      issue.code === "lock-contradiction"
    ) {
      infeasibleReasons.push({
        ...issue,
        code: issue.code === "room-required" ? "lock-contradiction" : issue.code,
        message: `Locked session conflict: ${issue.message}`,
      });
    }
  }

  const infeasible = infeasibleReasons.length > 0;

  // Pre-check failure: return the structured infeasibility immediately —
  // the solver never runs against a provably impossible window (plan §6.3).
  // Locked placements are still reported exactly as pinned.
  if (infeasible) {
    const lockedPlacements: SchedulingPlacement[] = context.locked.map((lock) => ({
      sessionId: lock.sessionId,
      date: lock.date,
      startMin: lock.startMin,
      endMin: lock.endMin,
      roomId: lock.roomId,
      invigilatorId: lock.invigilatorId,
    }));
    const unscheduled = context.sessions
      .filter(
        (session) =>
          !lockedPlacements.some((placement) => placement.sessionId === session.id)
      )
      .map((session) => ({
        sessionId: session.id,
        title: session.title,
        reasons: unschedulable.get(session.id) ?? infeasibleReasons,
      }));
    return {
      placements: lockedPlacements,
      unscheduled,
      warnings: [],
      score: computeSoftScore(context, []),
      infeasible: true,
      infeasibleReasons,
    };
  }

  // Locked placements stay exactly as pinned (validated above).
  const lockedEntries: PlacedEntry[] = context.locked.map((lock) => ({
    placement: lock,
    studentIds: lock.studentIds ?? [],
    classIds: lock.classIds ?? [],
    sessionTitle: sessionsById.get(lock.sessionId)?.title ?? "",
    isLocked: !lock.external,
    isExternal: Boolean(lock.external),
  }));

  // ── Step 2: ordering — most constrained first ────────────────────────────
  const studentSets = new Map(
    context.sessions.map((session) => [session.id, new Set(session.studentIds)])
  );
  const linkCount = (sessionId: string): number => {
    const own = studentSets.get(sessionId)!;
    let count = 0;
    for (const [otherId, other] of studentSets) {
      if (otherId === sessionId) continue;
      for (const studentId of other) {
        if (own.has(studentId)) {
          count += 1;
          break;
        }
      }
    }
    return count;
  };

  const toPlace = context.sessions
    .filter((session) => !unschedulable.has(session.id))
    .filter((session) => !context.locked.some((lock) => lock.sessionId === session.id))
    .sort((a, b) => {
      const participants = (b.studentIds.length - a.studentIds.length) ||
        (linkCount(b.id) - linkCount(a.id)) ||
        (b.durationMinutes - a.durationMinutes) ||
        (a.title.localeCompare(b.title)) ||
        (rng() - 0.5);
      return participants;
    });

  // ── Steps 3–4: greedy placement with bounded repair ──────────────────────
  const daysOrder = new Map(context.days.map((day, index) => [day.date, index]));
  const state: PlacedEntry[] = [...lockedEntries];
  const unscheduledDiagnosis = new Map<string, SchedulingIssue[]>();

  let attempts = 0;
  let backtrackBudget = MAX_BACKTRACK_STATES;

  // Deepest partial timetable reached during the bounded search. When the
  // budget or attempt cap runs out, this state is kept rather than letting
  // the unwind discard every successfully placed session.
  let bestState: PlacedEntry[] = [...lockedEntries];
  let bestPlacedCount = 0;

  const place = (index: number): boolean => {
    if (index >= toPlace.length) return true;

    const session = toPlace[index];
    const { candidates, blockers } = enumerateCandidates(
      context,
      session,
      state,
      daysOrder,
      rng
    );

    if (candidates.length === 0) {
      unscheduledDiagnosis.set(session.id, blockersToReasons(session, blockers, context));
      return false;
    }

    for (const candidate of candidates) {
      if (attempts >= MAX_CANDIDATE_ATTEMPTS) {
        unscheduledDiagnosis.set(
          session.id,
          blockersToReasons(session, blockers, context)
        );
        return false;
      }
      attempts += 1;

      const entry: PlacedEntry = {
        placement: {
          sessionId: session.id,
          date: candidate.date,
          startMin: candidate.startMin,
          endMin: candidate.endMin,
          roomId: candidate.roomId,
          invigilatorId: candidate.invigilatorId,
        },
        studentIds: session.studentIds,
        classIds: session.classIds,
        sessionTitle: session.title,
        isLocked: false,
        isExternal: false,
      };

      state.push(entry);
      if (state.length - lockedEntries.length > bestPlacedCount) {
        bestPlacedCount = state.length - lockedEntries.length;
        bestState = [...state];
      }
      const success = place(index + 1);
      if (success) return true;

      // Bounded repair: undo and try the next-best candidate while the
      // backtracking budget lasts.
      state.pop();
      if (backtrackBudget <= 0) {
        unscheduledDiagnosis.set(
          session.id,
          blockersToReasons(session, blockers, context)
        );
        return false;
      }
      backtrackBudget -= 1;
    }

    unscheduledDiagnosis.set(session.id, blockersToReasons(session, blockers, context));
    return false;
  };

  place(0);

  // ── Step 5: assemble the result ───────────────────────────────────────────
  const placements: SchedulingPlacement[] = [
    ...context.locked.map((lock) => ({
      sessionId: lock.sessionId,
      date: lock.date,
      startMin: lock.startMin,
      endMin: lock.endMin,
      roomId: lock.roomId,
      invigilatorId: lock.invigilatorId,
    })),
    ...bestState
      .filter((entry) => !entry.isLocked && !entry.isExternal)
      .map((entry) => entry.placement),
  ];

  const unscheduled = context.sessions
    .filter(
      (session) =>
        !placements.some((placement) => placement.sessionId === session.id)
    )
    .map((session) => ({
      sessionId: session.id,
      title: session.title,
      reasons:
        unschedulable.get(session.id) ??
        unscheduledDiagnosis.get(session.id) ?? [
          {
            code: "no-free-slot" as const,
            sessionId: session.id,
            message: `"${session.title}" could not be placed in the remaining conflict-free slots within the window.`,
          },
        ],
    }));

  // Post-hoc soft warnings over the final timetable.
  const warnings = buildWarnings(context, placements);

  return {
    placements,
    unscheduled,
    warnings,
    score: computeSoftScore(context, placements),
    infeasible,
    infeasibleReasons,
  };
}

/**
 * Post-generation soft warnings (plan §7.2/§7.3): spread load, period
 * mismatches, capacity near-misses, and recurring class-schedule clashes.
 */
function buildWarnings(
  context: SchedulingContext,
  placements: SchedulingPlacement[]
): SchedulingWarning[] {
  const warnings: SchedulingWarning[] = [];
  const sessionsById = new Map(context.sessions.map((session) => [session.id, session]));
  const roomsById = new Map(context.rooms.map((room) => [room.id, room]));

  // S1: students sitting more than one exam on the same day.
  const perDay = new Map<string, Map<string, string[]>>();
  for (const placement of placements) {
    const session = sessionsById.get(placement.sessionId);
    if (!session) continue;
    let students = perDay.get(placement.date);
    if (!students) {
      students = new Map();
      perDay.set(placement.date, students);
    }
    for (const studentId of session.studentIds) {
      const list = students.get(studentId) ?? [];
      list.push(placement.sessionId);
      students.set(studentId, list);
    }
  }
  for (const [date, students] of perDay) {
    const multi = [...students.values()].filter((list) => list.length > 1).length;
    if (multi > 0) {
      warnings.push({
        code: "spread-load",
        message: `${multi} student${multi === 1 ? "" : "s"} sit more than one exam on ${date} (within the daily limit, but consider spreading them).`,
      });
    }
  }

  // S2: period-of-day mismatches.
  let periodMismatches = 0;
  for (const placement of placements) {
    const session = sessionsById.get(placement.sessionId);
    if (!session) continue;
    const mid = (placement.startMin + placement.endMin) / 2;
    const mismatch =
      context.rules.preferredPeriod === "morning"
        ? mid > context.rules.morningEndsMin
        : context.rules.preferredPeriod === "afternoon"
          ? mid < context.rules.morningEndsMin
          : session.durationMinutes >= 90
            ? mid > context.rules.morningEndsMin
            : mid < context.rules.morningEndsMin;
    if (mismatch) periodMismatches += 1;
  }
  if (periodMismatches > 0) {
    warnings.push({
      code: "period-preference",
      message: `${periodMismatches} session${periodMismatches === 1 ? "" : "s"} landed outside the preferred period of day.`,
    });
  }

  // H7 near-miss: participants close to the room's capacity.
  for (const placement of placements) {
    const session = sessionsById.get(placement.sessionId);
    const room = placement.roomId ? roomsById.get(placement.roomId) : undefined;
    if (!session || !room) continue;
    const participants = session.studentIds.length;
    if (participants > room.capacity * 0.9 && participants <= room.capacity) {
      warnings.push({
        code: "capacity-near-miss",
        sessionId: session.id,
        message: `"${session.title}" fills ${participants}/${room.capacity} seats in ${room.name} — a small roster change would overflow it.`,
      });
    }
  }

  // §7.3: recurring class schedules are a soft warning, not a hard block.
  for (const placement of placements) {
    const session = sessionsById.get(placement.sessionId);
    if (!session || !context.recurringClasses) continue;
    const weekday = weekdayOf(placement.date);
    for (const recurring of context.recurringClasses) {
      if (
        session.classIds.includes(recurring.classId) &&
        recurring.weekday === weekday &&
        intervalsOverlap(
          placement.startMin,
          placement.endMin,
          recurring.startMin,
          recurring.endMin
        )
      ) {
        warnings.push({
          code: "class-schedule-overlap",
          sessionId: session.id,
          message: `"${session.title}" overlaps a recurring class time of class ${recurring.classId} on ${placement.date} — regular classes may need to be cancelled that day.`,
        });
      }
    }
  }

  return warnings;
}
