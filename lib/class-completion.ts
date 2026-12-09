import { db } from "@/lib/db";
import { classes, studentClasses } from "@/lib/schema";
import { eq, inArray } from "drizzle-orm";
import {
  getPromotionSeries,
  planPromotions,
  type PlannedPromotion,
} from "./class-promotions";
import { sendStudentPushes } from "./push-notifications";

/** Check if today is the first day of the month. */
function isFirstDayOfMonth(): boolean {
  const today = new Date();
  return today.getDate() === 1;
}

export interface PromotionRunResult {
  /** Empty on every day except the 1st, or when nothing qualified. */
  promoted: PlannedPromotion[];
}

/**
 * Automatically rename classes to the next level in the configured promotion
 * series. This runs on the 1st of each month.
 *
 * The series is set up and edited by admins (Classes → Promotion series) and
 * stored in `class_promotion_steps`. When no series is configured nothing is
 * promoted. Classes whose names are not in the series — skill classes such as
 * Computer/Math/Dictation, or custom class names — are left unchanged.
 */
export async function renameClassesForNewMonth(): Promise<PromotionRunResult> {
  // Only run on the first day of the month.
  if (!isFirstDayOfMonth()) {
    console.log("Not the first day of the month, skipping class renaming");
    return { promoted: [] };
  }

  console.log("Running monthly class renaming...");

  try {
    const series = await getPromotionSeries();

    const existingClasses = await db.select().from(classes);

    const promotions = planPromotions(existingClasses, series);

    if (promotions.length === 0) {
      console.log("No classes to upgrade this month");
      return { promoted: [] };
    }

    console.log(`Found ${promotions.length} classes to upgrade`);

    // Compute the whole plan before writing, then apply it atomically so a
    // failure cannot leave half the classes on their new names.
    await db.transaction(async (tx) => {
      for (const promotion of promotions) {
        await tx
          .update(classes)
          .set({ name: promotion.to })
          .where(eq(classes.id, promotion.id));

        console.log(
          `Renamed class "${promotion.from}" to "${promotion.to}"`
        );
      }
    });

    console.log(`Successfully upgraded ${promotions.length} classes`);

    const enrollments = await db
      .select({ studentId: studentClasses.studentId, classId: studentClasses.classId })
      .from(studentClasses)
      .where(
        inArray(
          studentClasses.classId,
          promotions.map((promotion) => promotion.id)
        )
      );
    const promotedNameById = new Map(
      promotions.map((promotion) => [promotion.id, promotion.to])
    );

    await sendStudentPushes(
      enrollments.map((row) => ({
        studentId: row.studentId,
        title: "Class promoted",
        body: `Your class is now ${
          promotedNameById.get(row.classId) ?? "updated"
        }.`,
        target: "enrollment" as const,
        targetId: row.classId,
      }))
    );

    return { promoted: promotions };
  } catch (error) {
    console.error("Error renaming classes:", error);
    throw error;
  }
}
