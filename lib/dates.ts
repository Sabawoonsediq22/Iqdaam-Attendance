/**
 * Calendar-date helpers shared by the teacher schema (validation) and the
 * teachers UI (display, badges, filtering). Everything works on the canonical
 * `YYYY-MM-DD` text format produced by `<input type="date">`, so values
 * round-trip exactly as the user picked them — no timezone drift.
 */

const pad = (value: number) => String(value).padStart(2, "0");

/** A `Date` as a local-timezone `YYYY-MM-DD` string. */
export function toIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Today's local calendar date as `YYYY-MM-DD`. */
export function todayIsoDate(): string {
  return toIsoDate(new Date());
}

/** True when `value` is a real calendar date in `YYYY-MM-DD` form. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  // Rejects impossible dates such as 2026-02-30 (they roll over in JS).
  return parsed.toISOString().slice(0, 10) === value;
}

/** `iso` shifted by whole days, rolled over correctly across months/years. */
export function addDaysIso(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return toIsoDate(new Date(year, month - 1, day + days));
}

/** Human-friendly date, e.g. "12 Mar 2024" (locale-aware month name). */
export function formatIsoDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Whole days from today until `iso` (negative when already past). */
export function daysUntilIso(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return 0;
  const [todayYear, todayMonth, todayDay] = todayIsoDate().split("-").map(Number);
  const target = new Date(year, month - 1, day).getTime();
  const today = new Date(todayYear, todayMonth - 1, todayDay).getTime();
  return Math.round((target - today) / 86_400_000);
}

/** How far ahead a contract still counts as "expiring soon". */
export const CONTRACT_EXPIRING_DAYS = 30;

export type ContractState = "none" | "valid" | "expiring" | "expired";

/**
 * Status of a contract expiry date: `none` when the teacher has no contract
 * date on record, `expired` when it is in the past, `expiring` when it falls
 * within the next {@link CONTRACT_EXPIRING_DAYS} days (inclusive), otherwise
 * `valid`. Lexicographic comparison is safe because both sides are ISO dates.
 */
export function getContractState(
  expiry: string | null | undefined,
  today: string = todayIsoDate()
): ContractState {
  if (!expiry) return "none";
  if (expiry < today) return "expired";
  if (expiry <= addDaysIso(today, CONTRACT_EXPIRING_DAYS)) return "expiring";
  return "valid";
}
