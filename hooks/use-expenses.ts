"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Expense } from "@/lib/schema";

/**
 * An expense as returned by GET /api/expenses — the row plus the joined
 * category, the recorder/canceller display names, and the attachment count.
 * Timestamps arrive as ISO strings over the wire, so the type reflects the
 * JSON shape rather than the Drizzle row shape.
 */
export type ExpenseWithDetails = Omit<
  Expense,
  "createdAt" | "updatedAt" | "cancelledAt"
> & {
  category: { id: string; name: string };
  recordedByName: string;
  cancelledByName: string | null;
  attachmentCount: number;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
};

export interface ExpenseFilters {
  search?: string;
  categoryId?: string;
  status?: string;
  paymentMethod?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: string;
  order?: string;
  page?: number;
  pageSize?: number;
}

export interface ExpenseListResponse {
  data: ExpenseWithDetails[];
  total: number;
  page: number;
  pageSize: number;
}

function buildQuery(filters: ExpenseFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === "" || value === null) continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * Shared react-query hook for the paginated expenses list. The filter object
 * is part of the cache key, so each filter state gets its own entry and the
 * list refetches server-side whenever filters change.
 */
export function useExpenses(filters: ExpenseFilters = {}) {
  return useQuery<ExpenseListResponse>({
    queryKey: ["/api/expenses", filters],
    queryFn: async () => {
      const res = await fetch(`/api/expenses${buildQuery(filters)}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Failed to fetch expenses");
      return res.json();
    },
  });
}

/**
 * Invalidates every cache that expense mutations can affect: the list, the
 * categories (their expense counts), the financial summary and the activity
 * feed (the API records an expense notification).
 */
export function useInvalidateExpenseData() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["/api/expenses"] });
    queryClient.invalidateQueries({ queryKey: ["/api/expense-categories"] });
    queryClient.invalidateQueries({ queryKey: ["/api/financial-summary"] });
    queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
    queryClient.invalidateQueries({
      queryKey: ["/api/notifications/unread"],
    });
  };
}
