"use client";

import { useQuery } from "@tanstack/react-query";
import type { StudentExamHistoryItem } from "@/lib/schema";

/**
 * Shared react-query hook for one student's exam history (cached under
 * ["/api/students", studentId, "exams"]). Serves the profile page's exam
 * history section; roster mutations invalidate the parent key in
 * use-invalidate-exam-participants.ts.
 */
export function useStudentExams(studentId: string | null) {
  return useQuery<StudentExamHistoryItem[]>({
    queryKey: ["/api/students", studentId, "exams"],
    queryFn: async () => {
      const res = await fetch(`/api/students/${studentId}/exams`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Failed to fetch exam history");
      return res.json();
    },
    enabled: Boolean(studentId),
  });
}
