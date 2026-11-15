"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ExamParticipantWithStudent } from "@/lib/schema";

/**
 * Wire type: createdAt arrives as an ISO string over the wire (the usual
 * Omit-timestamps convention, hooks/use-exams.ts).
 */
export type ExamParticipantRow = Omit<
  ExamParticipantWithStudent,
  "createdAt"
> & {
  createdAt: string;
};

/**
 * Shared react-query hook for one exam's roster (cached under
 * ["exam-participants", examId]). Used by the participants tab on the exam
 * detail page. Null examId disables the query.
 */
export function useExamParticipants(examId: string | null) {
  return useQuery<ExamParticipantRow[]>({
    queryKey: ["exam-participants", examId],
    queryFn: async () => {
      const res = await fetch(`/api/exams/${examId}/participants`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Failed to fetch participants");
      return res.json();
    },
    enabled: Boolean(examId),
  });
}

/**
 * Invalidates everything a roster mutation can affect: the roster itself,
 * the exam detail bundle (participant counts), and every student's exam
 * history (the profile section and its future Expo app consumer).
 */
export function useInvalidateExamParticipants() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["exam-participants"] });
    queryClient.invalidateQueries({ queryKey: ["/api/exams"] });
    queryClient.invalidateQueries({ queryKey: ["/api/students"] });
  };
}
