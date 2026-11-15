"use client";

import { useQuery } from "@tanstack/react-query";
import type { ExamType } from "@/lib/schema";

/** An exam type as returned by GET /api/exam-types, with its exam count. */
export type ExamTypeWithCount = ExamType & { examCount: number };

/**
 * Shared react-query hook for the exam-types list (cached under
 * ["/api/exam-types"]). Used by the exam form, the exams filters, and the
 * exam setup manager so every consumer shares one request. Pass
 * activeOnly=true for the create-exam dropdown.
 */
export function useExamTypes(activeOnly = false) {
  return useQuery<ExamTypeWithCount[]>({
    queryKey: ["/api/exam-types", { activeOnly }],
    queryFn: async () => {
      const res = await fetch(
        `/api/exam-types${activeOnly ? "?activeOnly=true" : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error("Failed to fetch exam types");
      return res.json();
    },
  });
}
