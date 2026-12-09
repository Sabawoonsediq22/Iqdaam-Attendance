/**
 * Build the class-name suggestion list for the free-text class name input.
 *
 * Suggestions come from exactly one place: the admin-configured promotion
 * series. Skill classes and existing class names are deliberately excluded so
 * the dropdown only offers the names the monthly cron promotes through.
 *
 * Names are trimmed and deduplicated case-insensitively, and anything that is
 * not a non-empty string is ignored (defensive against malformed API data).
 */
export function buildClassNameSuggestions(
  series: readonly string[] | null | undefined
): string[] {
  if (!Array.isArray(series)) return [];

  const seen = new Set<string>();
  const suggestions: string[] = [];

  for (const raw of series) {
    if (typeof raw !== "string") continue;

    const name = raw.trim();
    if (!name) continue;

    const key = name.toLowerCase();
    if (seen.has(key)) continue;

    seen.add(key);
    suggestions.push(name);
  }

  return suggestions;
}
