"use client";

import { useQuery } from "@tanstack/react-query";
import type { Program } from "@/lib/schema";

/** A program as returned by GET /api/programs, including its class count. */
export type ProgramWithCount = Program & { classCount: number };

/**
 * Shared react-query hook for the programs list (cached under
 * ["/api/programs"]). Used by the programs page, the class forms, and the
 * classes filter so every consumer shares one request.
 */
export function usePrograms() {
  return useQuery<ProgramWithCount[]>({
    queryKey: ["/api/programs"],
    queryFn: async () => {
      const res = await fetch("/api/programs", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch programs");
      return res.json();
    },
  });
}
