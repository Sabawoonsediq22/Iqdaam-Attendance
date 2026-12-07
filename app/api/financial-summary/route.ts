import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import {
  buildFinancialSummary,
  financialBalanceFormula,
} from "@/lib/financial-summary";
import { isIsoDate, toIsoDate, todayIsoDate } from "@/lib/dates";

/**
 * GET /api/financial-summary?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Combined financial overview (admin only) — the single aggregation
 * endpoint used by both the dashboard finance cards and the Reports
 * "Financial" tab (spec §5.7). The aggregation itself lives in
 * lib/financial-summary.ts so scheduled emails share the same numbers.
 *
 * Financial definitions (spec §6, decision R-10):
 * - netCashReceived = SIGNED SUM(receipts.amountPaid) — refund receipts are
 *   negative rows, so each refund cancels its original exactly once.
 * - recordedIncome  = SUM(fees.feePaid) (secondary reconciliation figure).
 * - outstandingFees = SUM(fees.feeUnpaid) — NOT income, money still owed.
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

    const summary = await buildFinancialSummary(from, to);

    return NextResponse.json({
      ...summary,
      // Exposed for tests/debug: the raw components of netBalance.
      computed: {
        netBalanceFormula: financialBalanceFormula(
          summary.netCashReceived,
          summary.totalExpenses
        ),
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
