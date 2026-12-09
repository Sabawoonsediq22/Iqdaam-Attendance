import { and, asc, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { classes, classPromotionSteps } from "@/lib/schema";

export {
  isInPromotionSeries,
  planPromotions,
  validateSeriesEndDate,
  type PlannedPromotion,
  type PromotionCandidate,
} from "./class-promotion-rules";

export interface PromotionSeries {
  /** Ordered steps. Empty means no series has been set up yet. */
  steps: string[];
}

/**
 * Read the configured series in display order. An empty table means the
 * admin has not set one up yet — nothing is promoted until they do.
 */
export async function readPromotionSeries(): Promise<PromotionSeries> {
  const rows = await db
    .select({ name: classPromotionSteps.name })
    .from(classPromotionSteps)
    .orderBy(asc(classPromotionSteps.position));

  return { steps: rows.map((row) => row.name) };
}

/** The configured series (empty when it has not been set up yet). */
export async function getPromotionSeries(): Promise<string[]> {
  return (await readPromotionSeries()).steps;
}

/**
 * Existing classes whose names would join `steps` but have no end date.
 * Saving a series is refused while any of these exist, so the "classes in the
 * series need an end date" rule also holds for classes created before the
 * series was set up.
 */
export async function findSeriesClassesWithoutEndDate(
  steps: readonly string[]
): Promise<string[]> {
  const names = steps.map((step) => step.trim().toLowerCase()).filter(Boolean);
  if (names.length === 0) return [];

  const rows = await db
    .select({ name: classes.name })
    .from(classes)
    .where(
      and(
        isNull(classes.endDate),
        inArray(sql`lower(${classes.name})`, names)
      )
    );

  return rows.map((row) => row.name);
}

/**
 * Replace the whole series atomically. The caller validates the input
 * (`classPromotionSeriesSchema`), so this only trims and stores it.
 */
export async function savePromotionSeries(
  steps: readonly string[]
): Promise<PromotionSeries> {
  const names = steps.map((step) => step.trim()).filter(Boolean);

  if (names.length === 0) {
    throw new Error("A promotion series needs at least one class");
  }

  await db.transaction(async (tx) => {
    // Position is unique, so clear first and insert the new order.
    await tx.delete(classPromotionSteps);
    await tx.insert(classPromotionSteps).values(
      names.map((name, position) => ({ name, position }))
    );
  });

  return { steps: names };
}
