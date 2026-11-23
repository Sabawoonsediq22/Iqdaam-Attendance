import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  expenseCategories,
  expenses,
  fees,
  receipts,
  students,
} from "@/lib/schema";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import {
  addDecimal,
  subtractDecimal,
} from "@/lib/finance";
import { isIsoDate, toIsoDate, todayIsoDate } from "@/lib/dates";

/**
 * GET /api/financial-summary?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Combined financial overview (admin only) — the single aggregation
 * endpoint used by both the dashboard finance cards and the Reports
 * "Financial" tab (spec §5.7).
 *
 * Financial definitions (spec §6, decision R-10):
 * - netCashReceived = SIGNED SUM(receipts.amountPaid) — refund receipts are
 *   negative rows, so each refund cancels its original exactly once.
 * - recordedIncome  = SUM(fees.feePaid) (secondary reconciliation figure).
 * - outstandingFees = SUM(fees.feeUnpaid) — NOT income, reported separately.
 * - totalExpenses   = SUM(expenses.amount) WHERE status='recorded' in range.
 * - netBalance      = netCashReceived − totalExpenses.
 *
 * Range semantics: receipts have no business payment date, so income is
 * bucketed by receipt creation date; expenses by payment_date (documented
 * trade-off — same-day recording aligns them).
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    // Default range: first day of the current month → today.
    const now = new Date();
    const defaultFrom = toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1));

    const params = request.nextUrl.searchParams;
    const from = params.get("from") || defaultFrom;
    const to = params.get("to") || todayIsoDate();

    if (!isIsoDate(from) || !isIsoDate(to)) {
      return NextResponse.json(
        { error: "Dates must be in YYYY-MM-DD format" },
        { status: 400 }
      );
    }
    if (from > to) {
      return NextResponse.json(
        { error: "The start date cannot be after the end date" },
        { status: 400 }
      );
    }

    const incomeByMonth = sql<string>`to_char(${receipts.createdAt}::date, 'YYYY-MM')`;
    const expensesByMonth = sql<string>`to_char(${expenses.paymentDate}, 'YYYY-MM')`;
    const incomeInRange = sql`${receipts.createdAt}::date between ${from} and ${to}`;
    const expensesInRange = sql`${expenses.paymentDate} between ${from} and ${to}`;

    const [
      netCashRows,
      expenseTotalRows,
      outstandingRows,
      recordedIncomeRows,
      byCategoryRows,
      monthlyIncomeRows,
      monthlyExpenseRows,
      recentIncomeRows,
      recentExpenseRows,
    ] = await Promise.all([
      db
        .select({
          total: sql<string>`coalesce(sum(${receipts.amountPaid}), 0)`,
        })
        .from(receipts)
        .where(incomeInRange),
      db
        .select({
          total: sql<string>`coalesce(sum(${expenses.amount}), 0)`,
        })
        .from(expenses)
        .where(and(eq(expenses.status, "recorded"), expensesInRange)),
      // Outstanding fees are an all-time receivable snapshot, not a range figure.
      db
        .select({
          total: sql<string>`coalesce(sum(${fees.feeUnpaid}), 0)`,
        })
        .from(fees),
      db
        .select({
          total: sql<string>`coalesce(sum(${fees.feePaid}), 0)`,
        })
        .from(fees),
      db
        .select({
          name: expenseCategories.name,
          total: sql<string>`coalesce(sum(${expenses.amount}), 0)`,
          count: count(),
        })
        .from(expenses)
        .innerJoin(
          expenseCategories,
          eq(expenses.categoryId, expenseCategories.id)
        )
        .where(and(eq(expenses.status, "recorded"), expensesInRange))
        .groupBy(expenseCategories.name)
        .orderBy(desc(sql`sum(${expenses.amount})`)),
      db
        .select({
          month: incomeByMonth,
          income: sql<string>`coalesce(sum(${receipts.amountPaid}), 0)`,
        })
        .from(receipts)
        .where(incomeInRange)
        .groupBy(incomeByMonth)
        .orderBy(asc(incomeByMonth)),
      db
        .select({
          month: expensesByMonth,
          expenses: sql<string>`coalesce(sum(${expenses.amount}), 0)`,
        })
        .from(expenses)
        .where(and(eq(expenses.status, "recorded"), expensesInRange))
        .groupBy(expensesByMonth)
        .orderBy(asc(expensesByMonth)),
      db
        .select({
          id: receipts.id,
          receiptNumber: receipts.receiptNumber,
          amountPaid: receipts.amountPaid,
          isRefund: receipts.isRefund,
          paymentMethod: receipts.paymentMethod,
          createdAt: receipts.createdAt,
          studentName: students.name,
        })
        .from(receipts)
        .innerJoin(fees, eq(receipts.feeId, fees.id))
        .innerJoin(students, eq(fees.studentId, students.id))
        .orderBy(desc(receipts.createdAt))
        .limit(5),
      db
        .select({
          id: expenses.id,
          title: expenses.title,
          amount: expenses.amount,
          paymentDate: expenses.paymentDate,
          paymentMethod: expenses.paymentMethod,
          categoryName: expenseCategories.name,
        })
        .from(expenses)
        .innerJoin(
          expenseCategories,
          eq(expenses.categoryId, expenseCategories.id)
        )
        .where(eq(expenses.status, "recorded"))
        .orderBy(desc(expenses.createdAt))
        .limit(5),
    ]);

    const netCashReceived = netCashRows[0]?.total ?? "0.00";
    const totalExpenses = expenseTotalRows[0]?.total ?? "0.00";
    const netBalance = subtractDecimal(netCashReceived, totalExpenses);

    // Merge the two monthly series into one sorted list; months missing from
    // either side get "0.00".
    const monthMap = new Map<string, { income: string; expenses: string }>();
    for (const row of monthlyIncomeRows) {
      monthMap.set(row.month, { income: row.income, expenses: "0.00" });
    }
    for (const row of monthlyExpenseRows) {
      const entry = monthMap.get(row.month) ?? {
        income: "0.00",
        expenses: "0.00",
      };
      entry.expenses = row.expenses;
      monthMap.set(row.month, entry);
    }
    const monthly = Array.from(monthMap.entries())
      .map(([month, values]) => ({ month, ...values }))
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((row) => ({
        ...row,
        net: subtractDecimal(row.income, row.expenses),
      }));

    return NextResponse.json({
      range: { from, to },
      netCashReceived,
      recordedIncome: recordedIncomeRows[0]?.total ?? "0.00",
      totalExpenses,
      netBalance,
      outstandingFees: outstandingRows[0]?.total ?? "0.00",
      byCategory: byCategoryRows.map((row) => ({
        name: row.name,
        total: row.total,
        count: row.count,
      })),
      monthly,
      recent: {
        income: recentIncomeRows,
        expenses: recentExpenseRows,
      },
      // Exposed for tests/debug: the raw components of netBalance.
      computed: {
        netBalanceFormula: addDecimal(netCashReceived, `-${totalExpenses}`),
      },
    });
  } catch (error) {
    console.error("Financial summary error:", error);
    return NextResponse.json(
      { error: "Failed to compute financial summary" },
      { status: 500 }
    );
  }
}
