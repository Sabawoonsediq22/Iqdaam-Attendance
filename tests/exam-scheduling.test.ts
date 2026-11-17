/**
 * Pure unit tests for the exam timetable constraint validator
 * (lib/exams/constraints.ts) — the shared validator every manual session
 * placement obeys. No DB — plain snapshots only.
 */

import { describe, expect, it } from "vitest";
import {
  intervalsOverlap,
  sameDayGap,
  validatePlacement,
  validateTimetable,
  weekdayOf,
} from "@/lib/exams/constraints";
import type {
  SchedulingContext,
  SchedulingDay,
  SchedulingPlacement,
  SchedulingRules,
  SchedulingSession,
} from "@/lib/exams/types";

/* ── Builders ──────────────────────────────────────────────────────────── */

const rules: SchedulingRules = {
  minRestMinutes: 30,
  maxExamsPerStudentPerDay: 2,
  roomTurnaroundMinutes: 0,
  preferredPeriod: null,
  morningEndsMin: 720, // 12:00
  classTeacherFirst: false,
};

const day = (date: string, startMin = 480, endMin = 1020): SchedulingDay => ({
  date,
  slots: [{ startMin, endMin }],
});

const session = (
  id: string,
  studentIds: string[],
  classIds: string[] = [],
  durationMinutes = 60
): SchedulingSession => ({
  id,
  title: id,
  durationMinutes,
  studentIds,
  classIds,
});

const placement = (
  sessionId: string,
  date: string,
  startMin: number,
  endMin: number,
  roomId = "r1",
  invigilatorId: string | null = "t1"
): SchedulingPlacement => ({
  sessionId,
  date,
  startMin,
  endMin,
  roomId,
  invigilatorId,
});

const baseContext = (overrides: Partial<SchedulingContext> = {}): SchedulingContext => ({
  today: "2026-11-01",
  sessions: [],
  rooms: [
    { id: "r1", name: "Hall A", capacity: 40 },
    { id: "r2", name: "Hall B", capacity: 40 },
    { id: "r3", name: "Hall C", capacity: 40 },
  ],
  invigilatorIds: ["t1", "t2", "t3"],
  days: [day("2026-11-20")],
  rules,
  locked: [],
  ...overrides,
});

const cohort = (prefix: string, size: number): string[] =>
  Array.from({ length: size }, (_, index) => `${prefix}${index + 1}`);

const codes = (issues: { code: string }[]) => issues.map((issue) => issue.code);

/* ── Pure helpers ──────────────────────────────────────────────────────── */

describe("scheduling helpers", () => {
  it("intervalsOverlap treats touching endpoints as non-overlapping", () => {
    expect(intervalsOverlap(540, 600, 600, 660)).toBe(false);
    expect(intervalsOverlap(540, 600, 590, 610)).toBe(true);
    expect(intervalsOverlap(540, 600, 540, 600)).toBe(true);
  });

  it("sameDayGap returns 0 for adjacent sessions and Infinity across dates", () => {
    expect(sameDayGap(placement("a", "2026-11-20", 540, 600), placement("b", "2026-11-20", 600, 660))).toBe(0);
    expect(sameDayGap(placement("a", "2026-11-20", 540, 600), placement("b", "2026-11-20", 630, 690))).toBe(30);
    expect(
      sameDayGap(placement("a", "2026-11-20", 540, 600), placement("b", "2026-11-21", 600, 660))
    ).toBe(Number.POSITIVE_INFINITY);
    expect(sameDayGap(placement("a", "2026-11-20", 540, 660), placement("b", "2026-11-20", 600, 660))).toBe(-1);
  });

  it("weekdayOf maps ISO dates to UTC weekdays", () => {
    expect(weekdayOf("2026-11-20")).toBe(5); // Friday
    expect(weekdayOf("2026-11-22")).toBe(0); // Sunday
  });
});

/* ── validateTimetable — hard constraints ──────────────────────────────── */

describe("validateTimetable", () => {
  it("flags overlapping sessions that share a student (H1)", () => {
    const context = baseContext({
      sessions: [session("math", ["s1", "s2"]), session("physics", ["s3", "s1"])],
    });
    const issues = validateTimetable(context, [
      placement("math", "2026-11-20", 540, 600, "r1", "t1"),
      placement("physics", "2026-11-20", 540, 600, "r2", "t2"),
    ]);
    expect(codes(issues)).toContain("student-overlap");
  });

  it("honors the min-rest boundary: exactly 30 ok, 29 and 0 flagged (H2)", () => {
    const context = baseContext({
      rules: { ...rules, minRestMinutes: 30 },
      sessions: [session("math", ["s1"]), session("physics", ["s1"])],
    });
    const placements = (start: number) => [
      placement("math", "2026-11-20", 540, 600, "r1", "t1"),
      placement("physics", "2026-11-20", start, start + 60, "r2", "t2"),
    ];
    expect(validateTimetable(context, placements(630))).toEqual([]); // gap 30
    expect(codes(validateTimetable(context, placements(629)))).toContain("min-rest"); // gap 29
    expect(codes(validateTimetable(context, placements(600)))).toContain("min-rest"); // gap 0
  });

  it("enforces max exams per student per day: 2 ok, 3 blocked (H3)", () => {
    const context = baseContext({
      rules: { ...rules, maxExamsPerStudentPerDay: 2 },
      sessions: [
        session("one", ["s1"]),
        session("two", ["s1"]),
        session("three", ["s1"]),
      ],
    });
    const placements = [
      placement("one", "2026-11-20", 540, 600, "r1", "t1"),
      placement("two", "2026-11-20", 660, 720, "r2", "t2"),
    ];
    expect(validateTimetable(context, placements)).toEqual([]);
    const issues = validateTimetable(context, [
      ...placements,
      placement("three", "2026-11-20", 780, 840, "r3", "t3"),
    ]);
    expect(codes(issues)).toContain("max-per-day");
  });

  it("blocks invigilator double-booking but allows adjacent slots (H4)", () => {
    const context = baseContext({
      sessions: [session("math", ["s1"]), session("physics", ["s2"])],
    });
    const issues = validateTimetable(context, [
      placement("math", "2026-11-20", 540, 600, "r1", "t1"),
      placement("physics", "2026-11-20", 540, 600, "r2", "t1"),
    ]);
    expect(codes(issues)).toContain("invigilator-conflict");
    const adjacent = validateTimetable(context, [
      placement("math", "2026-11-20", 540, 600, "r1", "t1"),
      placement("physics", "2026-11-20", 600, 660, "r2", "t1"),
    ]);
    expect(adjacent).toEqual([]);
  });

  it("blocks room double-booking but allows back-to-back use (H6)", () => {
    const context = baseContext({
      sessions: [session("math", ["s1"]), session("physics", ["s2"])],
    });
    const issues = validateTimetable(context, [
      placement("math", "2026-11-20", 540, 600, "r1", "t1"),
      placement("physics", "2026-11-20", 540, 600, "r1", "t2"),
    ]);
    expect(codes(issues)).toContain("room-conflict");
    const adjacent = validateTimetable(context, [
      placement("math", "2026-11-20", 540, 600, "r1", "t1"),
      placement("physics", "2026-11-20", 600, 660, "r1", "t2"),
    ]);
    expect(adjacent).toEqual([]);
  });

  it("enforces room capacity at the boundary: == capacity ok, +1 flagged (H7)", () => {
    const context = baseContext({
      rooms: [{ id: "r1", name: "Hall A", capacity: 30 }],
      sessions: [session("math", cohort("s", 30)), session("chem", cohort("s", 31))],
    });
    expect(
      validateTimetable(context, [placement("math", "2026-11-20", 540, 600)])
    ).toEqual([]);
    const issues = validateTimetable(context, [
      placement("chem", "2026-11-20", 540, 600),
    ]);
    expect(codes(issues)).toContain("room-capacity");
  });

  it("rejects placements outside the window, overflowing a slot, or in the past (H8/H10)", () => {
    const context = baseContext({
      sessions: [session("math", ["s1"])],
    });
    // Not an available exam day.
    expect(
      codes(validateTimetable(context, [placement("math", "2026-11-25", 540, 600)]))
    ).toContain("window-compliance");
    // Extends past the end of the day's slot (8:00–17:00) — the
    // overnight-span equivalent in minutes-space.
    expect(
      codes(validateTimetable(context, [placement("math", "2026-11-20", 960, 1050)]))
    ).toContain("window-compliance");
    // A 60-minute paper cannot fit a 45-minute slot.
    const narrow = baseContext({
      days: [day("2026-11-20", 540, 585)],
      sessions: [session("math", ["s1"])],
    });
    expect(
      codes(validateTimetable(narrow, [placement("math", "2026-11-20", 540, 600)]))
    ).toContain("window-compliance");
    // Past date for a new placement.
    expect(
      codes(validateTimetable(context, [placement("math", "2026-10-31", 540, 600)]))
    ).toContain("past-date");
  });

  it("accepts a full proposal that re-submits locks, flags moved locks", () => {
    const lockedPlacement = placement("reading", "2026-11-20", 540, 630, "r1", "t1");
    const context = baseContext({
      locked: [{ ...lockedPlacement, studentIds: ["s1"], classIds: ["c1"] }],
      sessions: [session("reading", ["s1"], ["c1"], 90)],
    });
    // A full proposal that re-submits locked placements as-is → clean.
    expect(validateTimetable(context, [lockedPlacement])).toEqual([]);
    // Moving a locked session is a contradiction.
    const moved = validateTimetable(context, [
      placement("reading", "2026-11-20", 660, 750, "r1", "t1"),
    ]);
    expect(codes(moved)).toContain("lock-contradiction");
    // Duplicate re-submission is flagged too.
    expect(
      codes(validateTimetable(context, [lockedPlacement, lockedPlacement]))
    ).toContain("lock-contradiction");
  });

  it("reports overlapping locked sessions instead of silently fixing them", () => {
    const context = baseContext({
      locked: [
        { ...placement("a", "2026-11-20", 540, 600, "r1", "t1"), studentIds: ["s1"] },
        { ...placement("b", "2026-11-20", 540, 600, "r2", "t2"), studentIds: ["s1"] },
      ],
      sessions: [session("a", ["s1"]), session("b", ["s1"])],
    });
    const issues = validateTimetable(context, []);
    expect(codes(issues)).toContain("student-overlap");
  });

  it("validatePlacement returns only the candidate's own issues", () => {
    const context = baseContext({
      sessions: [session("math", ["s1"]), session("physics", ["s1"]), session("chem", ["s2"])],
    });
    const existing = [
      placement("math", "2026-11-20", 540, 600, "r1", "t1"),
      placement("chem", "2026-11-20", 540, 600, "r2", "t2"),
    ];
    const issues = validatePlacement(context, existing, placement("physics", "2026-11-20", 540, 600, "r3", "t3"));
    expect(codes(issues)).toEqual(["student-overlap"]);
    expect(
      validatePlacement(context, existing, placement("physics", "2026-11-20", 660, 720, "r3", "t3"))
    ).toEqual([]);
  });
});

