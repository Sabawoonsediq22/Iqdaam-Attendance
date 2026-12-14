/**
 * Pure unit tests for exam result computation (plan §16.1): decimal-string
 * totals, absent/exempt exclusion, withheld results, grade-band selection,
 * the inclusive pass boundary, and the publication precondition.
 */

import { describe, expect, it } from "vitest";
import {
  addMarksDecimal,
  computeExamResult,
  effectiveMaxMarks,
  findMissingMarks,
  selectGrade,
} from "@/lib/exams/marks";

const bands = [
  { label: "A", minPercent: 90 },
  { label: "B", minPercent: 80 },
  { label: "C", minPercent: 60 },
];

/** Three papers of 50 marks each — total 150. */
const maxMarks = { p1: 50, p2: 50, p3: 50 };
const base = {
  maxMarksBySession: maxMarks,
  examPassPercent: 60,
  gradeBands: bands,
  totalSessions: 3,
};

describe("addMarksDecimal", () => {
  it("sums decimal strings exactly (no float drift)", () => {
    expect(addMarksDecimal("0.1", "0.2")).toBe("0.30");
    expect(addMarksDecimal("12.25", "37.75")).toBe("50.00");
    expect(addMarksDecimal("33.33", "33.34")).toBe("66.67");
  });
});

describe("effectiveMaxMarks", () => {
  it("prefers the session override, else the exam total", () => {
    expect(effectiveMaxMarks({ maxMarks: 25 }, 100)).toBe(25);
    expect(effectiveMaxMarks({ maxMarks: null }, 100)).toBe(100);
  });
});

describe("selectGrade", () => {
  it("picks the highest band whose minPercent is reached", () => {
    expect(selectGrade("95.00", bands)).toBe("A");
    expect(selectGrade("80.00", bands)).toBe("B");
    expect(selectGrade("79.99", bands)).toBe("C");
    expect(selectGrade("59.99", bands)).toBeNull();
  });

  it("sorts bands regardless of entry order", () => {
    const unsorted = [
      { label: "C", minPercent: 60 },
      { label: "A", minPercent: 90 },
      { label: "B", minPercent: 80 },
    ];
    expect(selectGrade("85.00", unsorted)).toBe("B");
    expect(selectGrade("95.00", unsorted)).toBe("A");
  });

  it("returns null when the exam has no bands", () => {
    expect(selectGrade("95.00", null)).toBeNull();
    expect(selectGrade("95.00", [])).toBeNull();
  });
});

describe("computeExamResult", () => {
  it("totals marks and computes percent across papers", () => {
    const result = computeExamResult({
      ...base,
      studentId: "s1",
      rows: [
        { sessionId: "p1", marks: "45.50", status: "present" },
        { sessionId: "p2", marks: "40.25", status: "present" },
        { sessionId: "p3", marks: "49.25", status: "present" },
      ],
    });
    expect(result.obtained).toBe("135.00");
    expect(result.totalMarks).toBe("150.00");
    expect(result.percent).toBe("90.00");
    expect(result.grade).toBe("A");
    expect(result.passed).toBe(true);
    expect(result.scoredSessions).toBe(3);
    expect(result.absentSessions).toBe(0);
    expect(result.withheld).toBe(false);
  });

  it("excludes absent and exempt sessions from the denominator", () => {
    const result = computeExamResult({
      ...base,
      studentId: "s2",
      rows: [
        { sessionId: "p1", marks: "45.00", status: "present" },
        { sessionId: "p2", marks: null, status: "absent" },
        { sessionId: "p3", marks: null, status: "exempt" },
      ],
    });
    // 45/50 = 90% — the absent and exempt papers contribute nothing to the
    // denominator, and the pass rule compares that overall percentage against
    // examPassPercent, so the single scored paper passes.
    expect(result.obtained).toBe("45.00");
    expect(result.totalMarks).toBe("50.00");
    expect(result.percent).toBe("90.00");
    expect(result.passed).toBe(true);
    expect(result.scoredSessions).toBe(1);
    expect(result.absentSessions).toBe(1);
  });

  it("stores a withheld result when every session was missed", () => {
    const result = computeExamResult({
      ...base,
      studentId: "s3",
      rows: [
        { sessionId: "p1", marks: null, status: "absent" },
        { sessionId: "p2", marks: null, status: "absent" },
        { sessionId: "p3", marks: null, status: "exempt" },
      ],
    });
    expect(result.withheld).toBe(true);
    expect(result.obtained).toBe("0.00");
    expect(result.percent).toBe("0.00");
    expect(result.grade).toBeNull();
    expect(result.passed).toBe(false);
    expect(result.absentSessions).toBe(2);
  });

  it("passes at the inclusive percentage boundary", () => {
    const result = computeExamResult({
      ...base,
      studentId: "s4",
      rows: [
        { sessionId: "p1", marks: "45.00", status: "present" },
        { sessionId: "p2", marks: "45.00", status: "present" },
        { sessionId: "p3", marks: "0.00", status: "present" },
      ],
    });
    expect(result.obtained).toBe("90.00");
    expect(result.percent).toBe("60.00");
    expect(result.passed).toBe(true);
    expect(result.grade).toBe("C");
  });

  it("fails just below the boundary", () => {
    const result = computeExamResult({
      ...base,
      studentId: "s5",
      rows: [
        { sessionId: "p1", marks: "44.99", status: "present" },
        { sessionId: "p2", marks: "45.00", status: "present" },
        { sessionId: "p3", marks: "0.00", status: "present" },
      ],
    });
    expect(result.obtained).toBe("89.99");
    expect(result.passed).toBe(false);
  });

  it("ignores rows for sessions outside the exam (cancelled papers)", () => {
    const result = computeExamResult({
      ...base,
      studentId: "s6",
      rows: [
        { sessionId: "p1", marks: "50.00", status: "present" },
        { sessionId: "p2", marks: "50.00", status: "present" },
        { sessionId: "dropped", marks: "50.00", status: "present" },
      ],
    });
    expect(result.obtained).toBe("100.00");
    // The scored sessions are p1+p2 (100 marks) — the dropped row is ignored.
    expect(result.percent).toBe("100.00");
    expect(result.totalSessions).toBe(3);
  });

  it("handles per-session maxMarks overrides", () => {
    const result = computeExamResult({
      ...base,
      maxMarksBySession: { p1: 20, p2: 50, p3: 30 },
      studentId: "s7",
      rows: [
        { sessionId: "p1", marks: "10.00", status: "present" },
        { sessionId: "p2", marks: "25.00", status: "present" },
        { sessionId: "p3", marks: "15.00", status: "present" },
      ],
    });
    expect(result.obtained).toBe("50.00");
    expect(result.percent).toBe("50.00");
    expect(result.passed).toBe(false);
  });

  it("rounds percentages half-up without float drift", () => {
    const result = computeExamResult({
      ...base,
      studentId: "s8",
      rows: [
        { sessionId: "p1", marks: "33.33", status: "present" },
        { sessionId: "p2", marks: "0.00", status: "present" },
        { sessionId: "p3", marks: "0.00", status: "present" },
      ],
    });
    // 33.33/150 = 22.22% exactly.
    expect(result.percent).toBe("22.22");
  });
});

describe("findMissingMarks", () => {
  const sessionIds = ["p1", "p2", "p3"];
  const students = ["s1", "s2"];

  it("flags every (student, session) pair without marks or a status", () => {
    const missing = findMissingMarks(
      [
        { studentId: "s1", sessionId: "p1", marks: "40.00", status: "present" },
        { studentId: "s1", sessionId: "p2", marks: null, status: "absent" },
        // s1/p3 missing entirely; s2 has nothing.
      ],
      sessionIds,
      students
    );
    expect(missing).toContainEqual({ studentId: "s1", sessionId: "p3" });
    expect(missing).toContainEqual({ studentId: "s2", sessionId: "p1" });
    expect(missing).toContainEqual({ studentId: "s2", sessionId: "p2" });
    expect(missing).toContainEqual({ studentId: "s2", sessionId: "p3" });
    expect(missing).toHaveLength(4);
  });

  it("treats a present row with null marks as missing", () => {
    const missing = findMissingMarks(
      [
        { studentId: "s1", sessionId: "p1", marks: null, status: "present" },
        { studentId: "s1", sessionId: "p2", marks: "10.00", status: "present" },
        { studentId: "s1", sessionId: "p3", marks: null, status: "exempt" },
      ],
      sessionIds,
      ["s1"]
    );
    expect(missing).toEqual([{ studentId: "s1", sessionId: "p1" }]);
  });

  it("returns empty when everything is covered", () => {
    const rows = sessionIds.flatMap((sessionId) =>
      students.map((studentId) => ({
        studentId,
        sessionId,
        marks: "40.00",
        status: "present",
      }))
    );
    expect(findMissingMarks(rows, sessionIds, students)).toEqual([]);
  });
});
