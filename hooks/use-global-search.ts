"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

/** A student hit returned by GET /api/search. */
export interface GlobalSearchStudent {
  id: string;
  studentId: string | null;
  name: string;
  fatherName: string;
  gender: string;
  avatar: string | null;
}

/** A teacher hit returned by GET /api/search. */
export interface GlobalSearchTeacher {
  id: string;
  name: string;
  email: string | null;
  specialization: string | null;
  avatar: string | null;
}

/** A class hit returned by GET /api/search. */
export interface GlobalSearchClass {
  id: string;
  name: string;
  time: string;
  endTime: string | null;
  teacher: string;
}

/** A program hit returned by GET /api/search. */
export interface GlobalSearchProgram {
  id: string;
  name: string;
  description: string | null;
}

export interface GlobalSearchResults {
  students: GlobalSearchStudent[];
  teachers: GlobalSearchTeacher[];
  classes: GlobalSearchClass[];
  programs: GlobalSearchProgram[];
}

export const EMPTY_GLOBAL_SEARCH: GlobalSearchResults = {
  students: [],
  teachers: [],
  classes: [],
  programs: [],
};

/**
 * Shared react-query hook for the global palette search. Cached per query so
 * re-opening the palette or typing the same term again does not refetch.
 *
 * Queries shorter than two characters are skipped (the palette shows quick
 * navigation instead); that mirrors the minimum enforced by the API route.
 */
export function useGlobalSearch(query: string) {
  const q = query.trim();

  return useQuery<GlobalSearchResults>({
    queryKey: ["/api/search", q],
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
        cache: "no-store",
        signal,
      });
      if (!res.ok) throw new Error("Search failed");
      return res.json();
    },
    enabled: q.length >= 2,
    // Keep the previous matches visible while the next keystroke loads, so the
    // list does not flash empty on every character.
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}
