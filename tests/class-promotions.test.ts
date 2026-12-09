import { describe, expect, it } from "vitest";
import {
  CLASS_END_DATE_REQUIRED_MESSAGE,
  isInPromotionSeries,
  planPromotions,
  validateSeriesEndDate,
  type PromotionCandidate,
} from "@/lib/class-promotion-rules";
import { classPromotionSeriesSchema } from "@/lib/schema";

const series = ["Step 1", "Step 2", "Step 3"];

function candidate(
  id: string,
  name: string,
  startDate: string | null = "2026-01-05"
): PromotionCandidate {
  return { id, name, startDate };
}

describe("planPromotions", () => {
  it("moves each class one step up the series", () => {
    const plan = planPromotions(
      [
        candidate("a", "Step 1"),
        candidate("b", "Step 2"),
        candidate("c", "Step 3"),
      ],
      series,
      new Date(2026, 1, 1)
    );

    expect(plan).toEqual([
      { id: "a", from: "Step 1", to: "Step 2" },
      { id: "b", from: "Step 2", to: "Step 3" },
    ]);
  });

  it("leaves the final class at the top of the series", () => {
    const plan = planPromotions(
      [candidate("c", "Step 3")],
      series,
      new Date(2026, 1, 1)
    );

    expect(plan).toEqual([]);
  });

  it("ignores classes that are not in the series", () => {
    const plan = planPromotions(
      [candidate("x", "Computer"), candidate("y", "English Level 1")],
      series,
      new Date(2026, 1, 1)
    );

    expect(plan).toEqual([]);
  });

  it("promotes nothing when no series has been configured", () => {
    const plan = planPromotions(
      [candidate("a", "Step 1"), candidate("b", "Step 2")],
      [],
      new Date(2026, 1, 1)
    );

    expect(plan).toEqual([]);
  });

  it("ignores classes that have not run for a full month yet", () => {
    const plan = planPromotions(
      // Started the same month: not eligible.
      [candidate("a", "Step 1", "2026-02-05")],
      series,
      new Date(2026, 1, 28)
    );

    expect(plan).toEqual([]);
  });

  it("ignores classes with no start date or an invalid date", () => {
    const plan = planPromotions(
      [
        candidate("a", "Step 1", null),
        candidate("b", "Step 1", "not-a-date"),
      ],
      series,
      new Date(2026, 1, 1)
    );

    expect(plan).toEqual([]);
  });

  it("matches names case-insensitively and renames to the canonical step", () => {
    const plan = planPromotions(
      [candidate("a", "  step 1 ")],
      series,
      new Date(2026, 1, 1)
    );

    expect(plan).toEqual([{ id: "a", from: "  step 1 ", to: "Step 2" }]);
  });

  it("does nothing when the series has fewer than two steps", () => {
    expect(
      planPromotions([candidate("a", "Step 1")], ["Step 1"], new Date(2026, 1, 1))
    ).toEqual([]);
  });
});

describe("isInPromotionSeries", () => {
  it("matches case-insensitively and ignores surrounding whitespace", () => {
    expect(isInPromotionSeries("  step 1 ", series)).toBe(true);
    expect(isInPromotionSeries("STEP 1", series)).toBe(true);
  });

  it("rejects classes outside the configured series", () => {
    expect(isInPromotionSeries("Computer", series)).toBe(false);
    expect(isInPromotionSeries("Step 1", [])).toBe(false);
  });
});

describe("validateSeriesEndDate", () => {
  it("requires an end date for classes in the series", () => {
    expect(validateSeriesEndDate("Step 1", "", series)).toBe(
      CLASS_END_DATE_REQUIRED_MESSAGE
    );
    expect(validateSeriesEndDate("Step 1", null, series)).toBe(
      CLASS_END_DATE_REQUIRED_MESSAGE
    );
  });

  it("accepts an end date for classes in the series", () => {
    expect(validateSeriesEndDate("Step 1", "2026-03-01", series)).toBeNull();
  });

  it("does not require an end date for classes outside the series", () => {
    expect(validateSeriesEndDate("Computer", "", series)).toBeNull();
  });
});

describe("classPromotionSeriesSchema", () => {
  it("accepts an ordered, non-empty series", () => {
    const result = classPromotionSeriesSchema.safeParse({
      steps: ["Step 1", "Step 2", "Step 3"],
    });

    expect(result.success).toBe(true);
  });

  it("trims names", () => {
    const result = classPromotionSeriesSchema.safeParse({
      steps: ["  Step 1  ", "Step 2"],
    });

    expect(result.success && result.data.steps).toEqual(["Step 1", "Step 2"]);
  });

  it("rejects an empty series", () => {
    expect(classPromotionSeriesSchema.safeParse({ steps: [] }).success).toBe(
      false
    );
  });

  it("rejects blank names", () => {
    expect(
      classPromotionSeriesSchema.safeParse({ steps: ["Step 1", "   "] }).success
    ).toBe(false);
  });

  it("rejects duplicate names regardless of case", () => {
    expect(
      classPromotionSeriesSchema.safeParse({ steps: ["Step 1", "step 1"] })
        .success
    ).toBe(false);
  });
});
