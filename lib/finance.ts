/**
 * Pure financial helpers for the expense/financial-summary modules.
 *
 * Everything here is a pure function of its inputs so the critical money
 * math can be unit-tested without a database (tests/finance.test.ts).
 *
 * Money rules (see .kilo/plans/expense-management-implementation-spec.md §6):
 * - Money is always a decimal string with exactly 2 fraction digits
 *   ("1200.00"), matching how Postgres numeric(10,2) round-trips through
 *   Drizzle. No float arithmetic ever touches a persisted amount.
 * - Internally amounts are scaled to BigInt cents; add/subtract are exact.
 */

const MONEY_SCALE = 2;

/** `"-12.5" | "12" | "0.25"` → BigInt cents (`-1250`, `1200`, `25`). */
function toCents(value: string): bigint {
  const trimmed = value.trim();
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;

  const [intPart = "0", fracPart = ""] = unsigned.split(".");
  const frac = (fracPart + "00").slice(0, MONEY_SCALE);

  const digits = BigInt(`${intPart || "0"}${frac}`);
  return negative ? -digits : digits;
}

/** BigInt cents → canonical decimal string with 2 fraction digits. */
function fromCents(cents: bigint): string {
  const negative = cents < BigInt(0);
  const abs = negative ? -cents : cents;
  const digits = abs.toString().padStart(3, "0"); // 5 → "005" → "0.05"
  const intPart = digits.slice(0, -MONEY_SCALE) || "0";
  const fracPart = digits.slice(-MONEY_SCALE);
  return `${negative ? "-" : ""}${intPart}.${fracPart}`;
}

/** Exact decimal-string addition: addDecimal("0.1", "0.2") === "0.30". */
export function addDecimal(a: string, b: string): string {
  return fromCents(toCents(a) + toCents(b));
}

/** Exact decimal-string subtraction: subtractDecimal("2", "0.1") === "1.90". */
export function subtractDecimal(a: string, b: string): string {
  return fromCents(toCents(a) - toCents(b));
}

/**
 * Net cash received from receipts: SIGNED sum. Refund receipts are stored as
 * negative-amount rows, so summing every row (including refunds) counts each
 * refund exactly once, cancelling its original payment.
 */
export function sumReceiptIncome(rows: { amountPaid: string }[]): string {
  return rows.reduce(
    (total, row) => addDecimal(total, row.amountPaid ?? "0"),
    "0.00"
  );
}

/** Recorded expense total — cancelled expenses are excluded from all totals. */
export function sumRecordedExpenses(
  rows: { amount: string; status: string }[]
): string {
  return rows
    .filter((row) => row.status === "recorded")
    .reduce((total, row) => addDecimal(total, row.amount ?? "0"), "0.00");
}

/** Sum of outstanding student fees — never counted as received income. */
export function sumOutstandingFees(
  rows: { feeUnpaid: string | null }[]
): string {
  return rows.reduce(
    (total, row) => addDecimal(total, row.feeUnpaid ?? "0"),
    "0.00"
  );
}

export interface DuplicateCandidate {
  title: string;
  amount: string;
  categoryId: string;
  paymentDate: string;
  recordedById: string;
}

export interface ExistingExpenseLike {
  id: string;
  title: string;
  amount: string;
  categoryId: string;
  paymentDate: string;
  recordedBy: string;
  createdAt: Date;
}

/**
 * Finds a recent expense that matches `candidate` closely enough to warn the
 * user about a possible double submission: same title (trimmed,
 * case-insensitive), same amount (compared as exact cents, so "1200" equals
 * "1200.00"), same category and payment date — created by the same user
 * within `windowHours` (default 24) counting back from `now`.
 *
 * Returns the most recent match, or null when nothing matches. This only
 * WARNS (the API answers 409 and the client can confirm-and-resubmit);
 * legitimate repeated expenses are never silently blocked.
 */
export function findRecentDuplicate(
  candidate: DuplicateCandidate,
  existing: ExistingExpenseLike[],
  windowHours = 24,
  now: Date = new Date()
): { id: string; title: string; amount: string } | null {
  const windowMs = windowHours * 60 * 60 * 1000;
  const windowStart = now.getTime() - windowMs;

  const matches = existing
    .filter((row) => {
      if (row.recordedBy !== candidate.recordedById) return false;
      if (row.categoryId !== candidate.categoryId) return false;
      if (row.paymentDate !== candidate.paymentDate) return false;
      if (toCents(row.amount) !== toCents(candidate.amount)) return false;
      if (row.title.trim().toLowerCase() !== candidate.title.trim().toLowerCase())
        return false;
      const created = row.createdAt.getTime();
      // Inclusive at the boundary; ignore rows stamped in the future
      // (clock skew) so they cannot extend the window forward.
      return created >= windowStart && created <= now.getTime() + 60_000;
    })
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const match = matches[0];
  return match
    ? { id: match.id, title: match.title, amount: match.amount }
    : null;
}

/**
 * Shape of GET /api/financial-summary. All money fields are exact decimal
 * strings ("1234.56") straight from SQL SUM over numeric(10,2) columns.
 */
export interface FinancialSummary {
  range: { from: string; to: string };
  /** Signed cash received (receipt payments minus refunds). */
  netCashReceived: string;
  /** SUM(fees.feePaid) — reconciliation figure, not cash. */
  recordedIncome: string;
  /** Recorded (non-cancelled) expenses in the range. */
  totalExpenses: string;
  /** netCashReceived − totalExpenses. */
  netBalance: string;
  /** SUM(fees.feeUnpaid) — receivables, never income. */
  outstandingFees: string;
  byCategory: Array<{ name: string; total: string; count: number }>;
  monthly: Array<{ month: string; income: string; expenses: string; net: string }>;
  recent: {
    income: Array<{
      id: string;
      receiptNumber: string;
      amountPaid: string;
      isRefund: boolean;
      paymentMethod: string;
      createdAt: string;
      studentName: string;
    }>;
    expenses: Array<{
      id: string;
      title: string;
      amount: string;
      paymentDate: string;
      paymentMethod: string;
      categoryName: string;
    }>;
  };
}

/**
 * The expense fields whose changes are worth auditing. Values are
 * JSON-serializable (dates are stored ISO strings / ISO timestamps on the
 * row before reaching this helper).
 */
export type ExpenseSnapshot = Partial<
  Record<
    | "title"
    | "amount"
    | "categoryId"
    | "paymentDate"
    | "paymentMethod"
    | "recipient"
    | "notes"
    | "status"
    | "cancelReason"
    | "cancelledAt"
    | "cancelledBy",
    string | null | undefined
  >
>;

/**
 * Builds the before/after snapshots for an audit row.
 *
 * - `before === null` (creation): `{ before: null, after: fullSnapshot }`.
 * - otherwise: both sides contain ONLY the keys whose value actually
 *   changed, so audit rows stay small and diffable.
 */
export function buildAuditDiff(
  before: ExpenseSnapshot | null,
  after: ExpenseSnapshot
): { before: object | null; after: object } {
  if (before === null) {
    return {
      before: null,
      after: after as Record<string, string | null | undefined>,
    };
  }

  const changed: Record<string, string | null | undefined> = {};
  const changedAfter: Record<string, string | null | undefined> = {};

  for (const key of Object.keys(after) as (keyof ExpenseSnapshot)[]) {
    if (before[key] !== after[key]) {
      changed[key] = before[key];
      changedAfter[key] = after[key];
    }
  }

  return { before: changed, after: changedAfter };
}
