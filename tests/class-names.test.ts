import { describe, expect, it } from "vitest";
import { buildClassNameSuggestions } from "@/lib/class-names";

describe("buildClassNameSuggestions", () => {
  it("returns exactly the configured series in order", () => {
    const series = ["Level 1", "Level 2", "Level 3"];

    expect(buildClassNameSuggestions(series)).toEqual(series);
  });

  it("deduplicates case-insensitively and keeps the first casing", () => {
    const suggestions = buildClassNameSuggestions([
      "Step 1",
      "step 1",
      "STEP 1",
      "Step 2",
    ]);

    expect(
      suggestions.filter((name) => name.toLowerCase() === "step 1")
    ).toEqual(["Step 1"]);
    expect(suggestions).toContain("Step 2");
  });

  it("returns an empty list when no series is configured", () => {
    expect(buildClassNameSuggestions([])).toEqual([]);
    expect(buildClassNameSuggestions(undefined)).toEqual([]);
    expect(buildClassNameSuggestions(null)).toEqual([]);
  });

  it("ignores blank and whitespace-only names", () => {
    const suggestions = buildClassNameSuggestions(["  ", "", "Level 1"]);

    expect(suggestions).toEqual(["Level 1"]);
  });

  it("ignores non-string entries instead of throwing", () => {
    const suggestions = buildClassNameSuggestions([
      "Level 1",
      undefined as unknown as string,
      null as unknown as string,
      42 as unknown as string,
    ]);

    expect(suggestions).toEqual(["Level 1"]);
  });
});
