"use client";

import { useQuery } from "@tanstack/react-query";
import type { ExpenseCategory } from "@/lib/schema";

/** A category as returned by GET /api/expense-categories. */
export type ExpenseCategoryWithCount = ExpenseCategory & {
  expenseCount: number;
};

/**
 * Shared react-query hook for the expense-categories list (cached under
 * ["/api/expense-categories"]). Used by the expenses page, the expense form
 * and the category manager so every consumer shares one request. Pass
 * activeOnly=true for the create-expense dropdown.
 */
export function useExpenseCategories(activeOnly = false) {
  return useQuery<ExpenseCategoryWithCount[]>({
    queryKey: ["/api/expense-categories", { activeOnly }],
    queryFn: async () => {
      const res = await fetch(
        `/api/expense-categories${activeOnly ? "?activeOnly=true" : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error("Failed to fetch expense categories");
      return res.json();
    },
  });
}
