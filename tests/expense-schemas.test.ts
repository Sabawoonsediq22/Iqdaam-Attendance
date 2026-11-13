import { describe, expect, it } from "vitest";
import {
  cancelExpenseSchema,
  insertExpenseCategorySchema,
  insertExpenseSchema,
  updateExpenseSchema,
  PAYMENT_METHODS,
} from "@/lib/schema";
import { addDaysIso, todayIsoDate } from "@/lib/dates";

const validExpense = {
  title: "November Office Rent",
  amount: "1200.00",
  categoryId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301",
  paymentDate: todayIsoDate(),
  paymentMethod: "cash",
};

describe("insertExpenseSchema", () => {
  it("accepts a valid expense", () => {
    const result = insertExpenseSchema.safeParse(validExpense);
    expect(result.success).toBe(true);
  });

  it("accepts every shared payment method", () => {
    for (const method of PAYMENT_METHODS) {
      const result = insertExpenseSchema.safeParse({
        ...validExpense,
        paymentMethod: method,
      });
      expect(result.success).toBe(true);
    }
  });

  it("rejects non-positive, oversized, and over-precise amounts", () => {
    for (const amount of ["0", "0.00", "-5.00", "100000000", "10.999"]) {
      const result = insertExpenseSchema.safeParse({ ...validExpense, amount });
      expect(result.success).toBe(false);
    }
  });

  it("rejects invalid or future payment dates", () => {
    const tomorrow = addDaysIso(todayIsoDate(), 1);
    for (const paymentDate of ["2026-02-30", "not-a-date", tomorrow]) {
      const result = insertExpenseSchema.safeParse({
        ...validExpense,
        paymentDate,
      });
      expect(result.success).toBe(false);
    }
  });

  it("rejects unknown payment methods", () => {
    const result = insertExpenseSchema.safeParse({
      ...validExpense,
      paymentMethod: "crypto",
    });
    expect(result.success).toBe(false);
  });

  it("strips spoofed server-set columns instead of accepting them", () => {
    const result = insertExpenseSchema.safeParse({
      ...validExpense,
      status: "cancelled",
      recordedBy: "someone-else",
      cancelReason: "spoofed",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      const parsed = result.data as Record<string, unknown>;
      expect(parsed.status).toBeUndefined();
      expect(parsed.recordedBy).toBeUndefined();
      expect(parsed.cancelReason).toBeUndefined();
    }
  });

  it("requires a category and a title", () => {
    expect(
      insertExpenseSchema.safeParse({ ...validExpense, categoryId: "" }).success
    ).toBe(false);
    expect(
      insertExpenseSchema.safeParse({ ...validExpense, title: "x" }).success
    ).toBe(false);
  });
});

describe("updateExpenseSchema", () => {
  it("is partial", () => {
    expect(updateExpenseSchema.safeParse({ amount: "99.99" }).success).toBe(
      true
    );
  });

  it("strips the confirmDuplicate escape hatch from PATCH bodies", () => {
    const result = updateExpenseSchema.safeParse({
      amount: "99.99",
      confirmDuplicate: true,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect("confirmDuplicate" in result.data).toBe(false);
    }
  });
});

describe("cancelExpenseSchema", () => {
  it("requires a meaningful reason", () => {
    expect(cancelExpenseSchema.safeParse({ reason: "" }).success).toBe(false);
    expect(cancelExpenseSchema.safeParse({ reason: "no" }).success).toBe(false);
    expect(cancelExpenseSchema.safeParse({ reason: "wrong month" }).success).toBe(
      true
    );
  });
});

describe("insertExpenseCategorySchema", () => {
  it("accepts a valid category and trims description rules", () => {
    expect(
      insertExpenseCategorySchema.safeParse({ name: "Staff Salaries" }).success
    ).toBe(true);
    expect(
      insertExpenseCategorySchema.safeParse({ name: "R" }).success
    ).toBe(false);
    expect(
      insertExpenseCategorySchema.safeParse({ name: "Rent", description: "" })
        .success
    ).toBe(true);
  });
});
