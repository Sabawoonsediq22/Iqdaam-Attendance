/**
 * Pure result computation for exams (plan §11.2) — mirrors lib/finance.ts:
 * exact decimal-string arithmetic via BigInt cents (never floats), no DB,
 * no React. The publication transaction (lib/exams/service.ts) feeds it
 * plain rows and persists what it returns.
 *
 * House conventions it implements:
 * - `marks` values are decimal strings (numeric(6,2) over the wire).
 * - absent/exempt sessions contribute nothing to obtained marks and are
 *   excluded from the percentage denominator.
 * - a student whose every session is absent/exempt gets a WITHHELD result:
 *   stored with zeros, `passed = false`, `grade = null` — never rendered
 *   as a failing score.
 * - the pass boundary is inclusive: the computed percentage >= examPassPercent
 *   passes (an overall percentage keeps the rule correct for any paper count).
 */

/** BigInt helpers mirroring lib/finance.ts (decimal(6,2)/percent(5,2)). */
const SCALE = 2;

function toCents(value: string): bigint {
  const trimmed = value.trim();
  if (trimmed === "") return BigInt(0);
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [intPart = "0", fracPart = ""] = unsigned.split(".");
  const frac = (fracPart + "00").slice(0, SCALE);
  const digits = BigInt(`${intPart || "0"}${frac}`);
  return negative ? -digits : digits;
}

function fromCents(cents: bigint): string {
  const negative = cents < BigInt(0);
  const abs = negative ? -cents : cents;
  const digits = abs.toString().padStart(3, "0");
  const intPart = digits.slice(0, -SCALE) || "0";
  const fracPart = digits.slice(-SCALE);
  return `${negative ? "-" : ""}${intPart}.${fracPart}`;
}

/** Exact decimal-string addition: addMarksDecimal("0.5", "1.25") → "1.75". */
export function addMarksDecimal(a: string, b: string): string {
  return fromCents(toCents(a) + toCents(b));
}

/**
 * percent = numerator / denominator × 100, rounded half-up to 2 fraction
 * digits — computed entirely in BigInt so 1/3-style ratios never drift.
 */
function percentString(numeratorCents: bigint, denominatorCents: bigint): string {
  if (denominatorCents <= BigInt(0)) return "0.00";
  const scaled = numeratorCents * BigInt(10000); // percent × 100 (hundredths)
  const quotient = scaled / denominatorCents;
  const remainder = scaled % denominatorCents;
  const rounded = remainder * BigInt(2) >= denominatorCents
    ? quotient + BigInt(1)
    : quotient;
  return fromCents(rounded);
}

/** A session's effective ceiling: session.maxMarks ?? exam.totalMarks. */
export function effectiveMaxMarks(session: { maxMarks: number | null }, examTotalMarks: number): number {
  return session.maxMarks ?? examTotalMarks;
}

/** Grade bands ordered highest-first, regardless of entry order. */
export function sortGradeBands<T extends { label: string; minPercent: number }>(
  gradeBands: T[] | null | undefined
): T[] {
  return gradeBands ? [...gradeBands].sort((a, b) => b.minPercent - a.minPercent) : [];
}

/** Highest band whose minPercent ≤ percent (§11.2). */
export function selectGrade(
  percent: string,
  gradeBands: { label: string; minPercent: number }[] | null | undefined
): string | null {
  if (!gradeBands || gradeBands.length === 0) return null;
  const percentCents = toCents(percent);
  for (const band of sortGradeBands(gradeBands)) {
    if (percentCents >= toCents(String(band.minPercent))) return band.label;
  }
  return null;
}

/** One student's marks rows for the exam's non-cancelled sessions. */
export interface ResultInputRow {
  sessionId: string;
  marks: string | null;
  status: string;
}

export interface ResultInput {
  studentId: string;
  rows: ResultInputRow[];
  /** sessionId → effective max marks (session.maxMarks ?? exam.totalMarks). */
  maxMarksBySession: Record<string, number>;
  /** Overall pass threshold percentage (0–100). */
  examPassPercent: number;
  gradeBands: { label: string; minPercent: number }[] | null | undefined;
  totalSessions: number;
}

export interface ComputedResult {
  studentId: string;
  obtained: string;
  /** Sum of effective maxima for the papers that counted. */
  totalMarks: string;
  percent: string;
  grade: string | null;
  passed: boolean;
  totalSessions: number;
  /** Papers that counted toward the percentage (present + marked). */
  scoredSessions: number;
  absentSessions: number;
  /** True when every session was absent/exempt — render as "Withheld". */
  withheld: boolean;
}

/**
 * Computes one student's published result (plan §11.2). Rows for sessions
 * outside the exam (cancelled) are ignored; a missing row for a session
 * inside the exam means the result is not ready — use findMissingMarks.
 */
export function computeExamResult(input: ResultInput): ComputedResult {
  const knownRows = input.rows.filter((row) => row.sessionId in input.maxMarksBySession);

  const scored = knownRows.filter(
    (row) => row.status === "present" && row.marks !== null && row.marks !== undefined
  );
  const absentSessions = knownRows.filter((row) => row.status === "absent").length;

  let obtainedCents = BigInt(0);
  let denominatorCents = BigInt(0);
  for (const row of scored) {
    obtainedCents += toCents(row.marks!);
    denominatorCents += toCents(String(input.maxMarksBySession[row.sessionId]));
  }

  const withheld = input.totalSessions > 0 && scored.length === 0;
  const obtained = fromCents(obtainedCents);
  const percent = withheld ? "0.00" : percentString(obtainedCents, denominatorCents);

  return {
    studentId: input.studentId,
    obtained,
    totalMarks: fromCents(denominatorCents),
    percent,
    grade: withheld ? null : selectGrade(percent, input.gradeBands),
    passed:
      !withheld &&
      input.totalSessions > 0 &&
      toCents(percent) >= toCents(String(input.examPassPercent)),
    totalSessions: input.totalSessions,
    scoredSessions: scored.length,
    absentSessions,
    withheld,
  };
}

/**
 * Publication precondition (plan §11.3): every included participant must
 * have, for every non-cancelled session, either a marks value or an
 * absent/exempt status. Returns the exact missing (studentId, sessionId)
 * pairs the publish endpoint reports as 409 details.
 */
export function findMissingMarks(
  rows: { studentId: string; sessionId: string; marks: string | null; status: string }[],
  sessionIds: string[],
  studentIds: string[]
): { studentId: string; sessionId: string }[] {
  const byKey = new Map<string, { marks: string | null; status: string }>();
  for (const row of rows) {
    byKey.set(`${row.studentId}|${row.sessionId}`, {
      marks: row.marks,
      status: row.status,
    });
  }

  const missing: { studentId: string; sessionId: string }[] = [];
  for (const studentId of studentIds) {
    for (const sessionId of sessionIds) {
      const row = byKey.get(`${studentId}|${sessionId}`);
      if (!row || (row.status === "present" && row.marks === null)) {
        missing.push({ studentId, sessionId });
      }
    }
  }
  return missing;
}
