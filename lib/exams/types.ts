/**
 * Pure TypeScript types for the scheduling engine's inputs and outputs.
 * No Drizzle types leak into the engine (plan §13.2): `lib/exams/service.ts`
 * builds these plain snapshots from the DB and the engine returns data.
 *
 * All times are minutes-since-midnight integers; all dates are canonical
 * `YYYY-MM-DD` text (lib/dates.ts) — the engine does integer arithmetic only.
 */

/** One schedulable paper: an exam session with its participant load. */
export interface SchedulingSession {
  id: string;
  title: string;
  durationMinutes: number;
  /** Included participants only (excluded/exempt never sit the paper). */
  studentIds: string[];
  /** The classes the participants are drawn from (class-level overlap rule). */
  classIds: string[];
}

export interface SchedulingRoom {
  id: string;
  name: string;
  capacity: number;
}

/** One available time window within a day. */
export interface SchedulingSlot {
  startMin: number;
  endMin: number;
}

/** One available date with its daily windows. */
export interface SchedulingDay {
  date: string;
  slots: SchedulingSlot[];
}

export interface SchedulingRules {
  /** H2: minimum same-day gap between exams for any shared student. */
  minRestMinutes: number;
  /** H3: maximum sessions per student per day. */
  maxExamsPerStudentPerDay: number;
  /** H6 supplement: minimum turnaround between sessions in one room. */
  roomTurnaroundMinutes: number;
  /** S2: prefer mornings for long papers / afternoons for short ones. */
  preferredPeriod: "morning" | "afternoon" | null;
  /** Morning ends at this minute (period classification). */
  morningEndsMin: number;
  /** S7: prefer the class teacher as invigilator when free. */
  classTeacherFirst: boolean;
}

/** A concrete slot assignment for one session. */
export interface SchedulingPlacement {
  sessionId: string;
  date: string;
  startMin: number;
  endMin: number;
  /** Locked placements (another exam's session) may have no room yet. */
  roomId: string | null;
  invigilatorId: string | null;
}

/**
 * A session that is already pinned: its own locked slot (marks entered or
 * a confirmed timetable) or another exam's session (cross-exam conflicts).
 * Locked placements are validated, never moved.
 */
export interface LockedPlacement extends SchedulingPlacement {
  /** Participants/class load, when the locked session belongs to this exam. */
  studentIds?: string[];
  classIds?: string[];
  /** Distinguishes another exam's session from this exam's pinned one. */
  external?: boolean;
}

/** A selected class's recurring daily time (S-level warning source, §7.3). */
export interface RecurringClassSchedule {
  classId: string;
  /** 0 = Sunday … 6 = Saturday (UTC weekday of the ISO date). */
  weekday: number;
  startMin: number;
  endMin: number;
}

export interface SchedulingContext {
  /** Today's ISO date (H10: new placements may not be in the past). */
  today: string;
  sessions: SchedulingSession[];
  rooms: SchedulingRoom[];
  /** Available invigilator teacher ids. */
  invigilatorIds: string[];
  days: SchedulingDay[];
  rules: SchedulingRules;
  locked: LockedPlacement[];
  /** classId → class teacher id, for S7. */
  classTeachers?: Record<string, string | null>;
  /** Recurring class timetables, for class-schedule-overlap warnings. */
  recurringClasses?: RecurringClassSchedule[];
}

/** Machine-readable reason codes; the UI renders each as a sentence. */
export type ReasonCode =
  // pre-check / infeasibility
  | "no-rooms"
  | "no-invigilators"
  | "oversized-cohort"
  | "insufficient-total-minutes"
  | "cohort-density"
  | "window-empty"
  | "slot-overflow"
  // hard-rule violations (validator + unscheduled diagnosis)
  | "student-overlap"
  | "min-rest"
  | "max-per-day"
  | "invigilator-conflict"
  | "class-overlap"
  | "room-conflict"
  | "room-capacity"
  | "room-required"
  | "window-compliance"
  | "past-date"
  | "lock-contradiction"
  // generator outcome
  | "no-free-slot";

/** One structured issue: a code plus a ready-to-render sentence. */
export interface SchedulingIssue {
  code: ReasonCode;
  sessionId?: string;
  /** Second session for pairwise conflicts. */
  otherSessionId?: string;
  message: string;
}

/** Soft-constraint violation or heads-up (never blocks Apply). */
export interface SchedulingWarning {
  code:
    | "spread-load"
    | "period-preference"
    | "room-reuse"
    | "cohort-room-change"
    | "capacity-near-miss"
    | "class-schedule-overlap";
  sessionId?: string;
  message: string;
}

export interface SchedulingResult {
  /** Final placements: locked ones first, then generated ones. */
  placements: SchedulingPlacement[];
  /** Sessions that could not be placed, with precise reasons. */
  unscheduled: {
    sessionId: string;
    title: string;
    reasons: SchedulingIssue[];
  }[];
  /** Soft-constraint violations and capacity near-misses. */
  warnings: SchedulingWarning[];
  /** Weighted soft-penalty sum over the final timetable (lower is better). */
  score: number;
  /** True when generation cannot proceed at all (pre-check failure). */
  infeasible: boolean;
  infeasibleReasons: SchedulingIssue[];
}
