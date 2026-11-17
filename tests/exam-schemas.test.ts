/**
 * Zod surface tests for the examination module (plan §16.1): session
 * window/time validations, the manual-placement body, marks bounds and
 * the absent rule, and the correction-reason requirement.
 */

import { describe, expect, it } from "vitest";
import {
  bulkExamMarksSchema,
  correctResultSchema,
  insertExamMarkSchema,
  insertExamSessionSchema,
} from "@/lib/schema";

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
