import { z } from "zod";
import { insertClassSchema } from "@/lib/schema";
import { validateSeriesEndDate } from "@/lib/class-promotion-rules";

/**
 * Client-side form schema for creating/editing a class.
 *
 * `insertClassSchema` validates the shape of a class; this wraps it with the
 * promotion-series rule: a class whose name is one of the configured steps
 * must have an end date. The rule depends on the series loaded at runtime, so
 * it cannot live in the shared schema used by the API boundary.
 */
export function buildClassFormSchema(series: readonly string[]) {
  return insertClassSchema.superRefine((data, ctx) => {
    const endDateError = validateSeriesEndDate(
      data.name,
      data.endDate,
      series
    );

    if (endDateError) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: endDateError,
      });
      return;
    }

    if (data.endDate && data.startDate && data.endDate < data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "End date must be on or after the start date",
      });
    }
  });
}
