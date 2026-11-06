"use client";

import { useQuery } from "@tanstack/react-query";
import type { Teacher } from "@/lib/schema";

/** A teacher as returned by GET /api/teachers, including its class count. */
export type TeacherWithCount = Teacher & { classCount: number };

/**
 * Shared react-query hook for the teachers list (cached under
 * ["/api/teachers"]). Used by the teachers page and the class forms so every
 * consumer shares one request. Inactive teachers are included — callers
 * filter them out of *new* selections but must still resolve an existing
 * assignment.
 */
export function useTeachers() {
  return useQuery<TeacherWithCount[]>({
    queryKey: ["/api/teachers"],
    queryFn: async () => {
      const res = await fetch("/api/teachers", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch teachers");
      return res.json();
    },
  });
}
