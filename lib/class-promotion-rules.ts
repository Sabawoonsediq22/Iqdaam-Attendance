export interface PromotionCandidate {
  id: string;
  name: string;
  /** `YYYY-MM-DD`; null when the class has no recorded start date. */
  startDate: string | null;
}

export interface PlannedPromotion {
  id: string;
  from: string;
  to: string;
}

/**
 * True when `name` is one of the configured promotion steps. Matching is
 * case-insensitive and ignores surrounding whitespace. Non-string values
 * (malformed API data) are treated as "not in the series".
 */
export function isInPromotionSeries(
  name: string,
  series: readonly string[]
): boolean {
  if (typeof name !== "string" || !Array.isArray(series)) return false;

  const key = name.trim().toLowerCase();
  if (!key) return false;

  return series.some(
    (step) =>
      typeof step === "string" && step.trim().toLowerCase() === key
  );
}

/** Shared message for the client form and the API routes. */
export const CLASS_END_DATE_REQUIRED_MESSAGE =
  "End date is required for classes in the promotion series";

/**
 * Classes in the promotion series are month-scoped, so they must record an end
 * date. Returns the error message, or null when the value is acceptable.
 */
export function validateSeriesEndDate(
  name: string,
  endDate: string | null | undefined,
  series: readonly string[]
): string | null {
  if (!isInPromotionSeries(name, series)) return null;
  if (!endDate) return CLASS_END_DATE_REQUIRED_MESSAGE;
  return null;
}

/** True when a class that started on `startDate` has been running a month. */
function hasCompletedMonth(startDate: string, today: Date): boolean {
  // Parse `YYYY-MM-DD` in local time so the month comparison cannot shift
  // across the day boundary like `new Date("YYYY-MM-DD")` (UTC) can.
  const start = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(start.getTime())) return false;

  const months =
    (today.getFullYear() - start.getFullYear()) * 12 +
    (today.getMonth() - start.getMonth());

  return months >= 1;
}

/**
 * Work out which classes should move up the series today, without touching
 * the database. Pure so the promotion rules are easy to test and reason about.
 *
 * A class is promoted when:
 *  - its name occurs in the configured series (case-insensitive),
 *  - it is not the final step,
 *  - it has a start date at least one calendar month ago.
 *
 * Classes that are not in the series are never promoted — including every
 * class when no series has been configured yet.
 */
export function planPromotions(
  candidates: readonly PromotionCandidate[],
  series: readonly string[],
  today: Date = new Date()
): PlannedPromotion[] {
  if (series.length < 2) return [];

  const indexByName = new Map<string, number>();

  series.forEach((name, index) => {
    if (typeof name !== "string") return;
    const key = name.trim().toLowerCase();
    if (key) indexByName.set(key, index);
  });

  const promotions: PlannedPromotion[] = [];

  for (const candidate of candidates) {
    if (typeof candidate.name !== "string") continue;

    const index = indexByName.get(candidate.name.trim().toLowerCase());
    if (index === undefined) continue; // not part of the series
    if (index === series.length - 1) continue; // final step stays put
    if (!candidate.startDate) continue;
    if (!hasCompletedMonth(candidate.startDate, today)) continue;

    const nextName = series[index + 1]?.trim();
    if (!nextName || nextName === candidate.name) continue;

    promotions.push({ id: candidate.id, from: candidate.name, to: nextName });
  }

  return promotions;
}
