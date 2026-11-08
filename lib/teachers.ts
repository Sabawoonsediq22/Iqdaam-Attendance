/**
 * Server-side teacher maintenance shared by the teachers API and the daily
 * cron — kept out of the route files so both run the exact same rule.
 */

import { and, eq, lt } from "drizzle-orm";
import { db } from "./db";
import { teachers } from "./schema";
import { todayIsoDate } from "./dates";
import { createNotification, notificationTemplates } from "./notifications";

/**
 * Deactivates every teacher whose contract end date has passed.
 *
 * Runs on each roster read (the app's single source of teacher status) and
 * from the daily cron, so a teacher goes inactive automatically the day after
 * their contract finishes — no scheduler required, and the cron is belt and
 * braces for long-lived sessions. The `isActive = true` guard makes it
 * idempotent: each teacher flips (and is announced) exactly once, manual
 * deactivations are left alone, and a failure is logged rather than allowed
 * to break the read that triggered it.
 */
export async function deactivateExpiredTeachers(): Promise<void> {
  try {
    // Same rule as getContractState(): expired strictly before today, so the
    // badge, the filters and the sweep never disagree.
    const expired = and(
      eq(teachers.isActive, true),
      lt(teachers.contractExpiryDate, todayIsoDate())
    );

    const deactivated = await db
      .update(teachers)
      .set({ isActive: false, updatedAt: new Date() })
      .where(expired)
      .returning({ id: teachers.id, name: teachers.name });

    for (const teacher of deactivated) {
      try {
        await createNotification({
          ...notificationTemplates.teacherContractExpired(teacher.name),
          entityId: teacher.id,
        });
      } catch (error) {
        console.error(
          `Failed to notify about expired contract for ${teacher.name}:`,
          error
        );
      }
    }
  } catch (error) {
    console.error("Failed to deactivate expired teachers:", error);
  }
}
