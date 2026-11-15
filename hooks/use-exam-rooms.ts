"use client";

import { useQuery } from "@tanstack/react-query";
import type { ExamRoom } from "@/lib/schema";

/** An exam room as returned by GET /api/exam-rooms, with its session count. */
export type ExamRoomWithCount = ExamRoom & { sessionCount: number };

/**
 * Shared react-query hook for the exam-rooms list (cached under
 * ["/api/exam-rooms"]). Used by the exam setup manager and, in later
 * phases, by the scheduling resource step. Pass activeOnly=true for
 * resource-selection surfaces.
 */
export function useExamRooms(activeOnly = false) {
  return useQuery<ExamRoomWithCount[]>({
    queryKey: ["/api/exam-rooms", { activeOnly }],
    queryFn: async () => {
      const res = await fetch(
        `/api/exam-rooms${activeOnly ? "?activeOnly=true" : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error("Failed to fetch exam rooms");
      return res.json();
    },
  });
}
