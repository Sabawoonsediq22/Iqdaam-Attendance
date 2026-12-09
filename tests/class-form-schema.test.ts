import { describe, expect, it } from "vitest";
import { buildClassFormSchema } from "@/lib/class-form-schema";
import { CLASS_END_DATE_REQUIRED_MESSAGE } from "@/lib/class-promotion-rules";

const series = ["Step 1", "Step 2"];

const baseClass = {
  name: "Step 1",
  teacherId: "11111111-1111-1111-1111-111111111111",
  time: "4:30 PM",
  endTime: "",
  startDate: "2026-01-01",
  endDate: "",
  description: "",
  fee: "0",
  programId: null,
};

describe("buildClassFormSchema", () => {
  it("accepts a series class with an end date", () => {
    const result = buildClassFormSchema(series).safeParse({
      ...baseClass,
      endDate: "2026-03-01",
    });

    expect(result.success).toBe(true);
  });

  it("requires an end date for a class in the series", () => {
    const result = buildClassFormSchema(series).safeParse(baseClass);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.some(
          (issue) =>
            issue.path.includes("endDate") &&
            issue.message === CLASS_END_DATE_REQUIRED_MESSAGE
        )
      ).toBe(true);
    }
  });

  it("does not require an end date for classes outside the series", () => {
    const result = buildClassFormSchema(series).safeParse({
      ...baseClass,
      name: "Computer",
    });

    expect(result.success).toBe(true);
  });

  it("does not require an end date when no series is configured", () => {
    const result = buildClassFormSchema([]).safeParse(baseClass);

    expect(result.success).toBe(true);
  });

  it("rejects an end date before the start date", () => {
    const result = buildClassFormSchema(series).safeParse({
      ...baseClass,
      startDate: "2026-03-10",
      endDate: "2026-02-01",
    });

    expect(result.success).toBe(false);
  });
});
