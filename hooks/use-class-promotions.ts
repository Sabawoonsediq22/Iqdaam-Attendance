"use client";

import { useQuery } from "@tanstack/react-query";

/** Shape returned by GET /api/class-promotions. */
export interface ClassPromotionSeries {
  /** Ordered steps; empty until an admin sets the series up. */
  steps: string[];
}

/**
 * Shared react-query hook for the ordered class promotion series (cached under
 * ["/api/class-promotions"]). Used by the editor dialog and the class-name
 * suggestion field.
 *
 * The response is normalized here so consumers never receive `undefined`
 * entries (which used to crash the suggestion list).
 */
export function useClassPromotions() {
  return useQuery<ClassPromotionSeries>({
    queryKey: ["/api/class-promotions"],
    queryFn: async () => {
      const res = await fetch("/api/class-promotions", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch the promotion series");

      const body: unknown = await res.json();
      const rawSteps =
        body && typeof body === "object"
          ? (body as { steps?: unknown }).steps
          : undefined;

      const steps = Array.isArray(rawSteps)
        ? rawSteps.filter((step): step is string => typeof step === "string")
        : [];

      return { steps };
    },
    // The series changes rarely; keep it cached so the class-name suggestions
    // appear immediately in the create/edit dialogs.
    staleTime: 60_000,
  });
}
