import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { db } from "./db";
import {
  expenseCategories,
  expenses,
  fees,
  receipts,
  students,
} from "./schema";
import {
  addDecimal,
  subtractDecimal,
  type FinancialSummary,
} from "./finance";

/**
 * Build the combined financial overview for a validated `YYYY-MM-DD` range.
 *
 * Shared by GET /api/financial-summary (the Reports "Financial" tab and the
 * dashboard finance cards) and the scheduled-report cron, so the emailed
 * numbers can never drift from the on-screen ones. Pure SQL aggregation — no
 * client-side money arithmetic.
 *
 * Definitions (see the API route's header comment):
 * - netCashReceived = SIGNED SUM(receipts.amountPaid) (refunds are negative)
 * - totalExpenses   = SUM(expenses.amount) WHERE status='recorded'
 * - netBalance      = netCashReceived − totalExpenses
 * - outstandingFees = SUM(fees.feeUnpaid) — a receivable, never income
 */
export async function buildFinancialSummary(
  from: string,
  to: string
): Promise<FinancialSummary> {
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

  return {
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
      income: recentIncomeRows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      expenses: recentExpenseRows,
    },
  };
}

/** The exact net-balance formula, exposed for tests/debug. */
export function financialBalanceFormula(netCashReceived: string, totalExpenses: string) {
  return addDecimal(netCashReceived, `-${totalExpenses}`);
}
