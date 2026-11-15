/**
 * Pure unit tests for the exam scheduling engine (plan §16.1/§16.2):
 * the shared validator (lib/exams/constraints.ts) and the generator
 * (lib/exams/scheduling.ts). No DB — plain snapshots only.
 */

import { describe, expect, it } from "vitest";
import {
  intervalsOverlap,
  sameDayGap,
  validatePlacement,
  validateTimetable,
  weekdayOf,
} from "@/lib/exams/constraints";
import { computeSoftScore, generateTimetable } from "@/lib/exams/scheduling";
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
    // The generator's output includes locked placements as-is → clean.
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

/* ── computeSoftScore ──────────────────────────────────────────────────── */

describe("computeSoftScore", () => {
  const scoringContext = (preferredPeriod: SchedulingRules["preferredPeriod"]) =>
    baseContext({
      rules: { ...rules, preferredPeriod },
      days: [day("2026-11-20"), day("2026-11-21")],
      sessions: [session("one", ["s1"]), session("two", ["s1"])],
    });

  it("penalizes same-day double exams relative to spread days (S1)", () => {
    const sameDay = computeSoftScore(scoringContext(null), [
      placement("one", "2026-11-20", 540, 600, "r1", "t1"),
      placement("two", "2026-11-20", 660, 720, "r1", "t1"),
    ]);
    const spread = computeSoftScore(scoringContext(null), [
      placement("one", "2026-11-20", 540, 600, "r1", "t1"),
      placement("two", "2026-11-21", 540, 600, "r1", "t1"),
    ]);
    expect(sameDay).toBeGreaterThan(spread);
  });

  it("penalizes period-of-day mismatches (S2)", () => {
    const context = scoringContext("morning");
    const afternoon = computeSoftScore(context, [
      placement("one", "2026-11-20", 840, 900, "r1", "t1"),
    ]);
    const morning = computeSoftScore(context, [
      placement("one", "2026-11-20", 540, 600, "r1", "t1"),
    ]);
    expect(afternoon).toBeGreaterThan(morning);
  });
});

/* ── generateTimetable — feasibility pre-checks ────────────────────────── */

describe("generateTimetable pre-checks", () => {
  it("reports zero rooms as immediate infeasibility", () => {
    const result = generateTimetable(
      baseContext({
        rooms: [],
        sessions: [session("math", cohort("s", 10))],
      })
    );
    expect(result.infeasible).toBe(true);
    expect(result.infeasibleReasons.map((reason) => reason.code)).toContain("no-rooms");
  });

  it("reports zero invigilators as immediate infeasibility", () => {
    const result = generateTimetable(
      baseContext({
        invigilatorIds: [],
        sessions: [session("math", cohort("s", 10))],
      })
    );
    expect(result.infeasible).toBe(true);
    expect(result.infeasibleReasons.map((reason) => reason.code)).toContain("no-invigilators");
  });

  it("reports an empty or past-only window as immediate infeasibility", () => {
    const result = generateTimetable(
      baseContext({
        days: [day("2026-10-31")],
        sessions: [session("math", cohort("s", 10))],
      })
    );
    expect(result.infeasible).toBe(true);
    expect(result.infeasibleReasons.map((reason) => reason.code)).toContain("window-empty");
  });

  it("reports a cohort larger than the biggest room as unschedulable (§16.2-5)", () => {
    const result = generateTimetable(
      baseContext({
        rooms: [
          { id: "r1", name: "Hall A", capacity: 30 },
          { id: "r2", name: "Hall B", capacity: 25 },
        ],
        days: [day("2026-11-20")],
        sessions: [session("math", cohort("s", 40))],
      })
    );
    expect(result.infeasible).toBe(true);
    expect(result.infeasibleReasons.map((reason) => reason.code)).toContain("oversized-cohort");
    expect(result.unscheduled).toHaveLength(1);
    expect(result.unscheduled[0].reasons.map((reason) => reason.code)).toContain(
      "oversized-cohort"
    );
  });

  it("reports insufficient total minutes (parallelism-aware) as infeasible", () => {
    const sessions = Array.from({ length: 20 }, (_, index) =>
      session(`p${index}`, cohort(`c${index}-`, 1), [`class${index}`])
    );
    const result = generateTimetable(
      baseContext({
        rooms: [
          { id: "r1", name: "Hall A", capacity: 40 },
          { id: "r2", name: "Hall B", capacity: 40 },
        ],
        invigilatorIds: ["t1", "t2", "t3"],
        days: [day("2026-11-20", 540, 600)], // one 60-minute slot
        sessions,
      })
    );
    expect(result.infeasible).toBe(true);
    expect(result.infeasibleReasons.map((reason) => reason.code)).toContain(
      "insufficient-total-minutes"
    );
  });

  it("reports cohort density violations (5 papers, 1 day, max 1) (§16.2-4)", () => {
    const result = generateTimetable(
      baseContext({
        rooms: [{ id: "r1", name: "Hall A", capacity: 40 }],
        invigilatorIds: ["t1", "t2"],
        days: [day("2026-11-20")],
        rules: { ...rules, maxExamsPerStudentPerDay: 1 },
        sessions: [
          session("p1", cohort("s", 12), ["c1"]),
          session("p2", cohort("s", 12), ["c1"]),
          session("p3", cohort("s", 12), ["c1"]),
          session("p4", cohort("s", 12), ["c1"]),
          session("p5", cohort("s", 12), ["c1"]),
        ],
      })
    );
    expect(result.infeasible).toBe(true);
    expect(result.infeasibleReasons.map((reason) => reason.code)).toContain("cohort-density");
    expect(result.unscheduled).toHaveLength(5);
  });
});

/* ── generateTimetable — behavior ──────────────────────────────────────── */

describe("generateTimetable", () => {
  it("places every paper of one class on its own day, conflict-free (§16.2-1)", () => {
    const context = baseContext({
      rooms: [{ id: "r1", name: "Hall A", capacity: 40 }],
      invigilatorIds: ["t1", "t2"],
      days: [day("2026-11-20", 480, 780), day("2026-11-21", 480, 780), day("2026-11-22", 480, 780), day("2026-11-23", 480, 780)],
      rules: { ...rules, preferredPeriod: "morning" },
      sessions: [
        session("grammar", cohort("s", 30), ["c1"]),
        session("reading", cohort("s", 30), ["c1"]),
        session("listening", cohort("s", 30), ["c1"]),
        session("writing", cohort("s", 30), ["c1"]),
      ],
    });
    const result = generateTimetable(context);
    expect(result.infeasible).toBe(false);
    expect(result.unscheduled).toEqual([]);
    expect(result.placements).toHaveLength(4);
    // Mornings only, and each paper on a different day.
    const dates = result.placements.map((placement) => placement.date);
    expect(new Set(dates).size).toBe(4);
    for (const item of result.placements) {
      expect((item.startMin + item.endMin) / 2).toBeLessThanOrEqual(720);
    }
    expect(validateTimetable(context, result.placements)).toEqual([]);
  });

  it("interleaves two classes sharing 10 students within the daily cap (§16.2-2)", () => {
    const shared = cohort("x", 10);
    const classA = [...cohort("a", 20), ...shared];
    const classB = [...cohort("b", 20), ...shared];
    const context = baseContext({
      days: [day("2026-11-20"), day("2026-11-21")],
      sessions: [
        session("a-math", classA, ["cA"]),
        session("a-science", classA, ["cA"]),
        session("b-physics", classB, ["cB"]),
        session("b-chem", classB, ["cB"]),
      ],
    });
    const result = generateTimetable(context);
    expect(result.infeasible).toBe(false);
    expect(result.unscheduled).toEqual([]);
    expect(result.placements).toHaveLength(4);
    expect(validateTimetable(context, result.placements)).toEqual([]);
    // No shared student exceeds the 2-per-day cap.
    const perDay = new Map<string, number>();
    for (const item of result.placements) {
      const loaded = context.sessions.find((s) => s.id === item.sessionId)!;
      for (const studentId of loaded.studentIds) {
        const key = `${item.date}|${studentId}`;
        perDay.set(key, (perDay.get(key) ?? 0) + 1);
      }
    }
    for (const count of perDay.values()) {
      expect(count).toBeLessThanOrEqual(2);
    }
  });

  it("solves the tight window: 5 papers, 2 days, max 3 per day (§16.2-3)", () => {
    const context = baseContext({
      rooms: [{ id: "r1", name: "Hall A", capacity: 40 }],
      invigilatorIds: ["t1", "t2"],
      days: [day("2026-11-20"), day("2026-11-21")],
      rules: { ...rules, maxExamsPerStudentPerDay: 3 },
      sessions: [
        session("p1", cohort("s", 12), ["c1"]),
        session("p2", cohort("s", 12), ["c1"]),
        session("p3", cohort("s", 12), ["c1"]),
        session("p4", cohort("s", 12), ["c1"]),
        session("p5", cohort("s", 12), ["c1"]),
      ],
    });
    const result = generateTimetable(context);
    expect(result.infeasible).toBe(false);
    expect(result.unscheduled).toEqual([]);
    expect(result.placements).toHaveLength(5);
    expect(validateTimetable(context, result.placements)).toEqual([]);
  });

  it("keeps the best partial timetable when invigilators run out (§16.2-6)", () => {
    const context = baseContext({
      rooms: [
        { id: "r1", name: "Hall A", capacity: 40 },
        { id: "r2", name: "Hall B", capacity: 40 },
        { id: "r3", name: "Hall C", capacity: 40 },
        { id: "r4", name: "Hall D", capacity: 40 },
      ],
      invigilatorIds: ["t1", "t2", "t3"],
      days: [day("2026-11-20", 540, 630)], // 9:00–10:30: only one parallel wave fits
      sessions: [
        session("alpha", cohort("a", 5), ["cA"]),
        session("beta", cohort("b", 5), ["cB"]),
        session("gamma", cohort("g", 5), ["cG"]),
        session("delta", cohort("d", 5), ["cD"]),
      ],
    });
    const result = generateTimetable(context);
    expect(result.infeasible).toBe(false);
    expect(result.placements).toHaveLength(3);
    expect(result.unscheduled).toHaveLength(1);
    expect(result.unscheduled[0].reasons.map((reason) => reason.code)).toContain(
      "invigilator-conflict"
    );
    expect(validateTimetable(context, result.placements)).toEqual([]);
  });

  it("places the largest cohort when only one session fits the window", () => {
    const context = baseContext({
      rooms: [
        { id: "r1", name: "Hall A", capacity: 40 },
        { id: "r2", name: "Hall B", capacity: 20 }, // too small for either cohort
      ],
      invigilatorIds: ["t1", "t2"],
      days: [day("2026-11-20", 540, 600)], // exactly 60 minutes
      sessions: [
        session("small", cohort("s", 25), ["cS"]),
        session("big", cohort("b", 40), ["cB"]),
      ],
    });
    const result = generateTimetable(context);
    expect(result.placements).toHaveLength(1);
    expect(result.placements[0].sessionId).toBe("big");
    expect(result.unscheduled).toHaveLength(1);
    expect(result.unscheduled[0].sessionId).toBe("small");
  });

  it("keeps a locked session pinned and plans around it (§16.2-7)", () => {
    const students = cohort("s", 30);
    const lockedReading = {
      sessionId: "reading",
      date: "2026-11-21",
      startMin: 540,
      endMin: 630,
      roomId: "r1",
      invigilatorId: "t1",
      studentIds: students,
      classIds: ["c1"],
    };
    const context = baseContext({
      rooms: [{ id: "r1", name: "Hall A", capacity: 40 }],
      invigilatorIds: ["t1", "t2"],
      days: [day("2026-11-20", 480, 780), day("2026-11-21", 480, 780), day("2026-11-22", 480, 780), day("2026-11-23", 480, 780)],
      locked: [lockedReading],
      sessions: [
        session("grammar", students, ["c1"]),
        session("reading", students, ["c1"], 90),
        session("listening", students, ["c1"]),
        session("writing", students, ["c1"]),
      ],
    });
    const result = generateTimetable(context);
    expect(result.infeasible).toBe(false);
    expect(result.unscheduled).toEqual([]);
    const reading = result.placements.find((item) => item.sessionId === "reading");
    expect(reading).toEqual({
      sessionId: "reading",
      date: "2026-11-21",
      startMin: 540,
      endMin: 630,
      roomId: "r1",
      invigilatorId: "t1",
    });
    expect(result.placements).toHaveLength(4);
    expect(validateTimetable(context, result.placements)).toEqual([]);
  });

  it("reports locked contradictions as infeasibility", () => {
    const context = baseContext({
      days: [day("2026-11-20", 480, 780), day("2026-11-21", 480, 780)],
      locked: [
        { ...placement("reading", "2026-11-20", 540, 600, "r1", "t1"), studentIds: ["s1"], classIds: ["c1"] },
        { ...placement("grammar", "2026-11-20", 540, 600, "r2", "t2"), studentIds: ["s1"], classIds: ["c1"] },
      ],
      sessions: [session("reading", ["s1"], ["c1"]), session("grammar", ["s1"], ["c1"])],
    });
    const result = generateTimetable(context);
    expect(result.infeasible).toBe(true);
    expect(result.infeasibleReasons.map((reason) => reason.code)).toContain("student-overlap");
  });

  it("never places a session on a past date", () => {
    const context = baseContext({
      days: [day("2026-10-31"), day("2026-11-20")],
      sessions: [session("math", cohort("s", 10), ["c1"]), session("chem", cohort("c", 10), ["c2"])],
    });
    const result = generateTimetable(context);
    expect(result.unscheduled).toEqual([]);
    for (const item of result.placements) {
      expect(item.date >= context.today).toBe(true);
    }
    expect(validateTimetable(context, result.placements)).toEqual([]);
  });

  it("is deterministic for the same seed and valid for another seed", () => {
    const context = baseContext({
      days: [day("2026-11-20"), day("2026-11-21"), day("2026-11-22")],
      sessions: Array.from({ length: 6 }, (_, index) =>
        session(`p${index}`, cohort(`c${index}-`, 6), [`class${index}`])
      ),
    });
    const first = generateTimetable(context, { seed: 7 });
    const second = generateTimetable(context, { seed: 7 });
    expect(first).toEqual(second);
    expect(first.unscheduled).toEqual([]);

    const alternative = generateTimetable(context, { seed: 8 });
    expect(alternative.unscheduled).toEqual([]);
    expect(validateTimetable(context, alternative.placements)).toEqual([]);
  });
});
