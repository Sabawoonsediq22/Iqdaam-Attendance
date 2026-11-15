"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Exam, ExamSessionWithDetails } from "@/lib/schema";

/**
 * Wire types: timestamps arrive as ISO strings over the wire, so the types
 * reflect the JSON shape rather than the Drizzle row shape (same convention
 * as ExpenseWithDetails in hooks/use-expenses.ts).
 */
export type ExamWithDetails = Omit<Exam, "createdAt" | "updatedAt" | "resultsPublishedAt"> & {
  examType: string;
  program: string | null;
  createdByName: string;
  sessionCount: number;
  participantCount: number;
  createdAt: string;
  updatedAt: string;
  resultsPublishedAt: string | null;
};

export type ExamSessionRow = Omit<
  ExamSessionWithDetails,
  "createdAt" | "updatedAt"
> & {
  createdAt: string;
  updatedAt: string;
};

export type ExamDetail = Omit<
  Exam,
  "createdAt" | "updatedAt" | "resultsPublishedAt"
> & {
  examType: string;
  program: string | null;
  createdByName: string;
  includedCount: number;
  sessionCount: number;
  createdAt: string;
  updatedAt: string;
  resultsPublishedAt: string | null;
  sessions: ExamSessionRow[];
};

export interface ExamFilters {
  search?: string;
  programId?: string;
  examTypeId?: string;
  status?: string;
  sort?: string;
  order?: string;
  page?: number;
  pageSize?: number;
}

export interface ExamListResponse {
  data: ExamWithDetails[];
  total: number;
  page: number;
  pageSize: number;
  stats: {
    total: number;
    draft: number;
    scheduled: number;
    ongoing: number;
    completed: number;
    cancelled: number;
  };
}

function buildQuery(filters: ExamFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === "" || value === null) continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Shared react-query hook for the paginated exams list. The filter object is
 * part of the cache key, so each filter state gets its own entry and the
 * list refetches server-side whenever filters change (use-expenses pattern).
 */
export function useExams(filters: ExamFilters = {}) {
  return useQuery<ExamListResponse>({
    queryKey: ["/api/exams", filters],
    queryFn: async () => {
      const res = await fetch(`/api/exams${buildQuery(filters)}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Failed to fetch exams");
      return res.json();
    },
  });
}

/** Single-exam detail bundle (exam + sessions) for the exam detail page. */
export function useExamDetail(id: string | null) {
  return useQuery<ExamDetail>({
    queryKey: ["/api/exams", "detail", id],
    queryFn: async () => {
      const res = await fetch(`/api/exams/${id}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch exam");
      return res.json();
    },
    enabled: Boolean(id),
  });
}

/**
 * Invalidates every cache exam mutations can affect: the list, the detail
 * bundle, and the config tables (their exam/session counts).
 */
export function useInvalidateExamData() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["/api/exams"] });
    queryClient.invalidateQueries({ queryKey: ["/api/exam-types"] });
    queryClient.invalidateQueries({ queryKey: ["/api/exam-rooms"] });
  };
}

/* ── Smart scheduling (plan §5.1) ──────────────────────────────────────── */

/** One engine issue, rendered verbatim in the UI. */
export interface ScheduleIssue {
  code: string;
  sessionId?: string;
  otherSessionId?: string;
  message: string;
}

/** One soft-constraint warning or capacity near-miss. */
export interface ScheduleWarning {
  code: string;
  sessionId?: string;
  message: string;
}

/** One proposal placement (session → slot/room/invigilator). */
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
    reasons: ScheduleIssue[];
  }[];
  warnings: ScheduleWarning[];
  score: number;
  infeasible: boolean;
  infeasibleReasons: ScheduleIssue[];
  seed: number;
  lockedSessionIds: string[];
  resourceSummary: {
    availableDays: number;
    rooms: number;
    invigilators: number;
    sessions: number;
  };
}

/** The wizard's generator inputs (plan §5.2). */
export interface GenerateScheduleInput {
  roomIds?: string[];
  invigilatorIds?: string[];
  weekdays?: number[];
  dailySlots?: { start: string; end: string }[];
  maxExamsPerStudentPerDay?: number;
  minRestMinutes?: number;
  roomTurnaroundMinutes?: number;
  preferredPeriod?: "morning" | "afternoon" | null;
  classTeacherFirst?: boolean;
  seed?: number;
}

/** The apply endpoint's response. */
export interface ApplyScheduleResult {
  applied: number;
  reset: number;
  locked: number;
  replacedExisting: boolean;
  examStatus: string;
}

/** Runs the engine and returns a proposal (nothing is persisted except prefs). */
export function useGenerateSchedule(examId: string) {
  return useMutation<
    ScheduleProposal,
    Error,
    GenerateScheduleInput
  >({
    mutationFn: async (input) => {
      const res = await fetch(`/api/exams/${examId}/schedule/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to generate the timetable");
      }
      return res.json();
    },
  });
}

/** Applies a proposal inside the server's locked transaction. */
export function useApplySchedule(examId: string) {
  return useMutation<
    ApplyScheduleResult,
    Error,
    {
      placements: {
        sessionId: string;
        date: string;
        startMin: number;
        endMin: number;
        roomId: string | null;
        invigilatorId: string | null;
      }[];
      confirmReplace?: boolean;
    }
  >({
    mutationFn: async (input) => {
      const res = await fetch(`/api/exams/${examId}/schedule/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to apply the timetable");
      }
      return res.json();
    },
  });
}

/* ── Marks & results (plan §11) ────────────────────────────────────────── */

/** One marks-grid row (wire-safe). */
export interface MarksGridRow {
  studentId: string;
  studentName: string;
  fatherName: string;
  studentCode: string | null;
  marks: string | null;
  status: "present" | "absent" | "exempt";
  comment: string | null;
  enteredAt: string | null;
  updatedAt: string | null;
}

/** GET /api/exams/[id]/sessions/[sessionId]/marks response. */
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
  rows: MarksGridRow[];
}

/** One marks-grid cell as submitted by the UI. */
export interface MarksEntryInput {
  studentId: string;
  marks: number | null;
  status: "present" | "absent" | "exempt";
  comment?: string | null;
}

/** The published results list (wire-safe). */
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

/** Loads the marks grid for one session (react-query cached per session). */
export function useExamMarks(examId: string, sessionId: string | null) {
  return useQuery<MarksGridData>({
    queryKey: ["/api/exams", examId, "sessions", sessionId, "marks"],
    enabled: Boolean(sessionId),
    queryFn: async () => {
      const res = await fetch(
        `/api/exams/${examId}/sessions/${sessionId}/marks`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to fetch the marks grid");
      }
      return res.json();
    },
  });
}

/** Bulk-saves one session's marks grid (transaction + audit on the server). */
export function useSaveMarks(examId: string, sessionId: string) {
  const invalidateExamData = useInvalidateExamData();
  return useMutation<{ saved: number }, Error, MarksEntryInput[]>({
    mutationFn: async (entries) => {
      const res = await fetch(
        `/api/exams/${examId}/sessions/${sessionId}/marks`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entries }),
        }
      );
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to save the marks");
      }
      return res.json();
    },
    onSuccess: () => invalidateExamData(),
  });
}

/** The published results list (empty until publication). */
export function useExamResults(examId: string) {
  return useQuery<ExamResultRow[]>({
    queryKey: ["/api/exams", examId, "results"],
    queryFn: async () => {
      const res = await fetch(`/api/exams/${examId}/results`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to fetch the results");
      }
      return res.json();
    },
  });
}

/** Publishes the exam's results (server-enforced readiness precondition). */
export function usePublishResults(examId: string) {
  const invalidateExamData = useInvalidateExamData();
  return useMutation<
    { published: number; withheld: number; missing?: { studentId: string; sessionId: string }[] },
    Error,
    void
  >({
    mutationFn: async () => {
      const res = await fetch(`/api/exams/${examId}/results/publish`, {
        method: "POST",
      });
      if (!res.ok) {
        const result = await res.json();
        const error = new Error(
          result.error || "Failed to publish the results"
        ) as Error & { missing?: { studentId: string; sessionId: string }[] };
        error.missing = result.missing;
        throw error;
      }
      return res.json();
    },
    onSuccess: () => invalidateExamData(),
  });
}

/** Corrects one published result (requires a reason; audited server-side). */
export function useCorrectResult(examId: string) {
  const invalidateExamData = useInvalidateExamData();
  return useMutation<
    ExamResultRow,
    Error,
    {
      studentId: string;
      reason: string;
      entries: (MarksEntryInput & { sessionId: string })[];
    }
  >({
    mutationFn: async ({ studentId, reason, entries }) => {
      const res = await fetch(
        `/api/exams/${examId}/results/${studentId}/correct`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason, entries }),
        }
      );
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to correct the result");
      }
      return res.json();
    },
    onSuccess: () => invalidateExamData(),
  });
}

/* ── Audit history (plan §11.1 / Phase 6) ──────────────────────────────── */

/** One exam audit entry (wire-safe). */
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

/** The exam's append-only audit trail, newest first. */
export function useExamAudits(examId: string) {
  return useQuery<ExamAuditRow[]>({
    queryKey: ["/api/exams", examId, "audits"],
    queryFn: async () => {
      const res = await fetch(`/api/exams/${examId}/audits`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to fetch the audit history");
      }
      return res.json();
    },
  });
}
