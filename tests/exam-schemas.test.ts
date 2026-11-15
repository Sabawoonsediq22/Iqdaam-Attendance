/**
 * Zod surface tests for the examination module (plan §16.1): session
 * window/time validations, scheduling prefs, the generate/apply bodies,
 * marks bounds and the absent rule, and the correction-reason requirement.
 */

import { describe, expect, it } from "vitest";
import {
  applyScheduleSchema,
  bulkExamMarksSchema,
  correctResultSchema,
  generateScheduleSchema,
  insertExamMarkSchema,
  insertExamSessionSchema,
  schedulePrefsSchema,
  schedulingSlotSchema,
} from "@/lib/schema";
import { todayIsoDate } from "@/lib/dates";

describe("insertExamSessionSchema", () => {
  const validSession = {
    examId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
    title: "Grammar",
    sequence: 1,
    date: "2026-11-20",
    startTime: "9:00 AM",
    endTime: "10:00 AM",
    durationMinutes: 60,
  };

  it("accepts a valid session", () => {
    expect(insertExamSessionSchema.safeParse(validSession).success).toBe(true);
  });

  it("rejects end times at or before the start time", () => {
    for (const [startTime, endTime] of [
      ["9:00 AM", "9:00 AM"],
      ["10:00 AM", "9:00 AM"],
      ["9:00 AM", "8:30 AM"],
    ]) {
      const result = insertExamSessionSchema.safeParse({
        ...validSession,
        startTime,
        endTime,
      });
      expect(result.success).toBe(false);
    }
  });

  it("rejects malformed times and dates", () => {
    expect(
      insertExamSessionSchema.safeParse({ ...validSession, startTime: "25:00 PM" })
        .success
    ).toBe(false);
    expect(
      insertExamSessionSchema.safeParse({ ...validSession, date: "2026-13-01" })
        .success
    ).toBe(false);
  });

  it("bounds the sequence and duration", () => {
    expect(
      insertExamSessionSchema.safeParse({ ...validSession, sequence: 0 }).success
    ).toBe(false);
    expect(
      insertExamSessionSchema.safeParse({ ...validSession, sequence: 51 }).success
    ).toBe(false);
    expect(
      insertExamSessionSchema.safeParse({ ...validSession, durationMinutes: 0 })
        .success
    ).toBe(false);
  });
});

describe("schedulingSlotSchema", () => {
  it("accepts a canonical slot and rejects inverted ones", () => {
    expect(
      schedulingSlotSchema.safeParse({ start: "8:00 AM", end: "1:00 PM" }).success
    ).toBe(true);
    expect(
      schedulingSlotSchema.safeParse({ start: "1:00 PM", end: "8:00 AM" }).success
    ).toBe(false);
    expect(
      schedulingSlotSchema.safeParse({ start: "9:00 AM", end: "9:00 AM" }).success
    ).toBe(false);
  });
});

describe("schedulePrefsSchema", () => {
  it("accepts an empty object (all fields optional)", () => {
    expect(schedulePrefsSchema.safeParse({}).success).toBe(true);
  });

  it("bounds the daily limits and rest values", () => {
    expect(
      schedulePrefsSchema.safeParse({ maxExamsPerStudentPerDay: 0 }).success
    ).toBe(false);
    expect(
      schedulePrefsSchema.safeParse({ maxExamsPerStudentPerDay: 13 }).success
    ).toBe(false);
    expect(
      schedulePrefsSchema.safeParse({ minRestMinutes: -1 }).success
    ).toBe(false);
    expect(
      schedulePrefsSchema.safeParse({ maxExamsPerStudentPerDay: 3 }).success
    ).toBe(true);
  });

  it("rejects invalid weekdays and more than 4 slots", () => {
    expect(schedulePrefsSchema.safeParse({ weekdays: [7] }).success).toBe(false);
    expect(
      schedulePrefsSchema.safeParse({
        dailySlots: Array.from({ length: 5 }, () => ({
          start: "8:00 AM",
          end: "9:00 AM",
        })),
      }).success
    ).toBe(false);
  });

  it("rejects an unknown preferred period", () => {
    expect(
      schedulePrefsSchema.safeParse({ preferredPeriod: "evening" }).success
    ).toBe(false);
  });
});

describe("generateScheduleSchema", () => {
  it("accepts prefs plus an optional seed", () => {
    expect(
      generateScheduleSchema.safeParse({
        weekdays: [1, 2],
        dailySlots: [{ start: "8:00 AM", end: "12:00 PM" }],
        seed: 7,
      }).success
    ).toBe(true);
    expect(generateScheduleSchema.safeParse({ seed: -1 }).success).toBe(false);
    expect(generateScheduleSchema.safeParse({ seed: 2147483648 }).success).toBe(
      false
    );
  });
});

describe("applyScheduleSchema", () => {
  const placement = {
    sessionId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
    date: todayIsoDate(),
    startMin: 540,
    endMin: 600,
    roomId: "room-1",
    invigilatorId: null,
  };

  it("accepts a proposal and bounds placements", () => {
    expect(applyScheduleSchema.safeParse({ placements: [placement] }).success).toBe(
      true
    );
    expect(
      applyScheduleSchema.safeParse({
        placements: Array.from({ length: 501 }, () => placement),
      }).success
    ).toBe(false);
  });

  it("rejects malformed dates and out-of-range minutes", () => {
    expect(
      applyScheduleSchema.safeParse({
        placements: [{ ...placement, date: "20-11-2026" }],
      }).success
    ).toBe(false);
    expect(
      applyScheduleSchema.safeParse({
        placements: [{ ...placement, startMin: 1440 }],
      }).success
    ).toBe(false);
    expect(
      applyScheduleSchema.safeParse({
        placements: [{ ...placement, endMin: 1441 }],
      }).success
    ).toBe(false);
  });
});

describe("insertExamMarkSchema", () => {
  const studentId = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";

  it("accepts a valid present row with marks", () => {
    expect(
      insertExamMarkSchema.safeParse({ studentId, marks: 45.5, status: "present" })
        .success
    ).toBe(true);
  });

  it("defaults the status to present", () => {
    const result = insertExamMarkSchema.safeParse({ studentId, marks: 45.5 });
    expect(result.success && result.data.status).toBe("present");
  });

  it("rejects negative, oversized, or over-precise marks", () => {
    for (const marks of [-1, 10000, 45.555]) {
      expect(
        insertExamMarkSchema.safeParse({ studentId, marks, status: "present" })
          .success
      ).toBe(false);
    }
  });

  it("forbids marks on absent and exempt rows", () => {
    for (const status of ["absent", "exempt"]) {
      expect(
        insertExamMarkSchema.safeParse({ studentId, marks: 10, status }).success
      ).toBe(false);
      expect(
        insertExamMarkSchema.safeParse({ studentId, marks: null, status }).success
      ).toBe(true);
    }
  });

  it("rejects unknown statuses", () => {
    expect(
      insertExamMarkSchema.safeParse({ studentId, status: "late" }).success
    ).toBe(false);
  });
});

describe("bulkExamMarksSchema", () => {
  const studentId = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";

  it("requires at least one entry and caps at 500", () => {
    expect(bulkExamMarksSchema.safeParse({ entries: [] }).success).toBe(false);
    expect(
      bulkExamMarksSchema.safeParse({
        entries: Array.from({ length: 501 }, () => ({ studentId })),
      }).success
    ).toBe(false);
    expect(
      bulkExamMarksSchema.safeParse({ entries: [{ studentId }] }).success
    ).toBe(true);
  });
});

describe("correctResultSchema", () => {
  const studentId = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
  const sessionId = "3f2504e0-4f89-11d3-9a0c-0305e82c3302";

  it("requires a reason of at least 3 characters", () => {
    expect(
      correctResultSchema.safeParse({
        reason: "ab",
        entries: [{ sessionId, studentId, marks: 10 }],
      }).success
    ).toBe(false);
    expect(
      correctResultSchema.safeParse({
        reason: "",
        entries: [{ sessionId, studentId, marks: 10 }],
      }).success
    ).toBe(false);
  });

  it("requires at least one entry", () => {
    expect(
      correctResultSchema.safeParse({ reason: "Wrong paper entered by mistake" })
        .success
    ).toBe(false);
  });

  it("applies the absent/exempt marks rule to correction entries", () => {
    expect(
      correctResultSchema.safeParse({
        reason: "Wrong paper entered by mistake",
        entries: [{ sessionId, studentId, marks: 10, status: "absent" }],
      }).success
    ).toBe(false);
    expect(
      correctResultSchema.safeParse({
        reason: "Wrong paper entered by mistake",
        entries: [{ sessionId, studentId, marks: null, status: "absent" }],
      }).success
    ).toBe(true);
  });
});
