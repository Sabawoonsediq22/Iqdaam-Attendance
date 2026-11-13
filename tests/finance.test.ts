import { describe, expect, it } from "vitest";
import {
  addDecimal,
  buildAuditDiff,
  findRecentDuplicate,
  subtractDecimal,
  sumOutstandingFees,
  sumReceiptIncome,
  sumRecordedExpenses,
  type ExpenseSnapshot,
} from "@/lib/finance";

describe("decimal arithmetic", () => {
  it("adds exactly where floats drift", () => {
    expect(addDecimal("0.1", "0.2")).toBe("0.30");
    expect(addDecimal("1200", "1200.00")).toBe("2400.00");
    expect(addDecimal("0", "0")).toBe("0.00");
  });

  it("subtracts exactly and goes negative correctly", () => {
    expect(subtractDecimal("2", "0.1")).toBe("1.90");
    expect(subtractDecimal("0.00", "5.00")).toBe("-5.00");
    expect(subtractDecimal("0", "0")).toBe("0.00");
  });

  it("handles negative operands", () => {
    expect(addDecimal("-1.50", "0.25")).toBe("-1.25");
    expect(addDecimal("10.00", "-2.50")).toBe("7.50");
  });
});

describe("sumReceiptIncome (signed cash received)", () => {
  it("returns 0.00 for no receipts", () => {
    expect(sumReceiptIncome([])).toBe("0.00");
  });

  it("counts refunds exactly once via the signed sum", () => {
    // A 100 payment plus its -100 refund must net to zero, and partial
    // refunds net correctly — refunds are ordinary negative rows.
    expect(
      sumReceiptIncome([{ amountPaid: "100.00" }, { amountPaid: "-100.00" }])
    ).toBe("0.00");
    expect(
      sumReceiptIncome([
        { amountPaid: "500.00" },
        { amountPaid: "300.00" },
        { amountPaid: "-125.50" },
      ])
    ).toBe("674.50");
  });
});

describe("sumRecordedExpenses", () => {
  it("excludes cancelled expenses from totals", () => {
    expect(
      sumRecordedExpenses([
        { amount: "1000.00", status: "recorded" },
        { amount: "500.00", status: "cancelled" },
        { amount: "250.25", status: "recorded" },
      ])
    ).toBe("1250.25");
  });

  it("returns 0.00 for empty input", () => {
    expect(sumRecordedExpenses([])).toBe("0.00");
  });
});

describe("sumOutstandingFees", () => {
  it("treats null unpaid amounts as zero", () => {
    expect(
      sumOutstandingFees([{ feeUnpaid: "100.00" }, { feeUnpaid: null }])
    ).toBe("100.00");
    expect(sumOutstandingFees([])).toBe("0.00");
  });
});

describe("findRecentDuplicate", () => {
  const base = {
    title: "Monthly Staff Salary",
    amount: "1200.00",
    categoryId: "cat-1",
    paymentDate: "2026-11-13",
    recordedById: "user-1",
  };
  const now = new Date("2026-11-13T12:00:00.000Z");

  const existing = (overrides: Partial<{
    id: string;
    title: string;
    amount: string;
    categoryId: string;
    paymentDate: string;
    recordedBy: string;
    createdAt: Date;
  }> = {}) => ({
    id: "exp-1",
    title: "Monthly Staff Salary",
    amount: "1200.00",
    categoryId: "cat-1",
    paymentDate: "2026-11-13",
    recordedBy: "user-1",
    createdAt: new Date("2026-11-13T08:00:00.000Z"),
    ...overrides,
  });

  it("detects an identical recent expense", () => {
    expect(findRecentDuplicate(base, [existing()], 24, now)).toEqual({
      id: "exp-1",
      title: "Monthly Staff Salary",
      amount: "1200.00",
    });
  });

  it("is case-insensitive on title and exact on amount format", () => {
    expect(
      findRecentDuplicate(
        { ...base, title: "  monthly staff salary  ", amount: "1200" },
        [existing()],
        24,
        now
      )
    ).not.toBeNull();
  });

  it("ignores records by a different user, category, date, or amount", () => {
    expect(
      findRecentDuplicate(base, [existing({ recordedBy: "user-2" })], 24, now)
    ).toBeNull();
    expect(
      findRecentDuplicate(base, [existing({ categoryId: "cat-2" })], 24, now)
    ).toBeNull();
    expect(
      findRecentDuplicate(base, [existing({ paymentDate: "2026-11-12" })], 24, now)
    ).toBeNull();
    expect(
      findRecentDuplicate(base, [existing({ amount: "1300.00" })], 24, now)
    ).toBeNull();
  });

  it("respects the window boundary inclusively", () => {
    const atBoundary = existing({
      createdAt: new Date("2026-11-12T12:00:00.000Z"), // exactly now - 24h
    });
    expect(findRecentDuplicate(base, [atBoundary], 24, now)).not.toBeNull();

    const justOutside = existing({
      createdAt: new Date("2026-11-12T11:59:59.999Z"),
    });
    expect(findRecentDuplicate(base, [justOutside], 24, now)).toBeNull();
  });

  it("returns the most recent match when several match", () => {
    const older = existing({
      id: "exp-old",
      createdAt: new Date("2026-11-13T06:00:00.000Z"),
    });
    const newer = existing({
      id: "exp-new",
      createdAt: new Date("2026-11-13T09:00:00.000Z"),
    });
    expect(findRecentDuplicate(base, [older, newer], 24, now)?.id).toBe(
      "exp-new"
    );
  });
});

describe("buildAuditDiff", () => {
  it("keeps before null and a full after snapshot on creation", () => {
    const after: ExpenseSnapshot = {
      title: "Rent",
      amount: "4000.00",
      status: "recorded",
    };
    expect(buildAuditDiff(null, after)).toEqual({ before: null, after });
  });

  it("records only changed fields on update", () => {
    const before: ExpenseSnapshot = {
      title: "Rent",
      amount: "4000.00",
      notes: null,
      status: "recorded",
    };
    const after: ExpenseSnapshot = {
      title: "Rent",
      amount: "4500.00",
      notes: "Overpaid by mistake",
      status: "recorded",
    };
    expect(buildAuditDiff(before, after)).toEqual({
      before: { amount: "4000.00", notes: null },
      after: { amount: "4500.00", notes: "Overpaid by mistake" },
    });
  });

  it("returns empty diffs when nothing changed", () => {
    const snapshot: ExpenseSnapshot = { title: "Rent", amount: "4000.00" };
    expect(buildAuditDiff(snapshot, { ...snapshot })).toEqual({
      before: {},
      after: {},
    });
  });
});
