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
  activeSessionCount: number;
  placedCount: number;
  requiredMarkEntries: number;
  recordedMarkEntries: number;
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
  activeSessionCount: number;
  placedCount: number;
  requiredMarkEntries: number;
  recordedMarkEntries: number;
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
  // Return the refetch promise so mutations can await it before settling —
  // callers then see fresh data the moment `mutateAsync` resolves.
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/exams"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/exam-types"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/exam-rooms"] }),
    ]);
}

/* â”€â”€ Marks & results (plan Â§11) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */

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
    passPercent: number;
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
  totalMarks: string;
  percent: string;
  grade: string | null;
  passed: boolean;
  totalSessions: number;
  scoredSessions: number;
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

