import type { Exam } from "@/lib/schema";
import { buildAuditDiff, type ExpenseSnapshot } from "@/lib/finance";

/**
 * Exam fields that participate in audit diffs. Mirrors
 * `ExpenseSnapshot`/`auditSnapshot` in lib/finance.ts + the expense routes.
 * Object/array values (gradeBands) are JSON-stringified so equality
 * comparisons are stable regardless of object identity.
 */
export type ExamAuditSnapshot = {
  title: string;
  examTypeId: string;
  programId: string | null;
  term: string | null;
  description: string | null;
  startDate: string;
  endDate: string;
  totalMarks: number;
  passingMarks: number;
  gradeBands: string | null;
  status: string;
  cancelReason: string | null;
};

/** Timestamps are stringified so the JSONB snapshots stay diffable. */
export function examAuditSnapshot(row: Exam): ExamAuditSnapshot {
  return {
    title: row.title,
    examTypeId: row.examTypeId,
    programId: row.programId,
    term: row.term,
    description: row.description,
    startDate: row.startDate,
    endDate: row.endDate,
    totalMarks: row.totalMarks,
    passingMarks: row.passingMarks,
    gradeBands: row.gradeBands ? JSON.stringify(row.gradeBands) : null,
    status: row.status,
    cancelReason: row.cancelReason,
  };
}

/**
 * Thin adapter over `buildAuditDiff` (lib/finance.ts), which is generic at
 * runtime — it iterates the keys of `after` and keeps only changed fields.
 * The cast only adapts the nominal type; reuse keeps one diff implementation
 * in the codebase (plan §4.1). Accepts any snapshot of JSON-safe scalars
 * (exam and session snapshots alike).
 */
export function examAuditDiff<
  T extends Record<string, string | number | boolean | null>
>(
  before: T | null,
  after: T
): { before: object | null; after: object } {
  return buildAuditDiff(
    before as unknown as ExpenseSnapshot | null,
    after as unknown as ExpenseSnapshot
  );
}

/** The session fields that participate in audit diffs. */
export type ExamSessionAuditSnapshot = {
  title: string;
  sequence: number;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number;
  roomId: string | null;
  invigilatorId: string | null;
  maxMarks: number | null;
  status: string;
  notes: string | null;
};

export function examSessionAuditSnapshot(
  row: {
    title: string;
    sequence: number;
    date: string | null;
    startTime: string | null;
    endTime: string | null;
    durationMinutes: number;
    roomId: string | null;
    invigilatorId: string | null;
    maxMarks: number | null;
    status: string;
    notes: string | null;
  }
): ExamSessionAuditSnapshot {
  return {
    title: row.title,
    sequence: row.sequence,
    date: row.date,
    startTime: row.startTime,
    endTime: row.endTime,
    durationMinutes: row.durationMinutes,
    roomId: row.roomId,
    invigilatorId: row.invigilatorId,
    maxMarks: row.maxMarks,
    status: row.status,
    notes: row.notes,
  };
}
