import { NextResponse } from "next/server";
import { cleanupOldNotifications } from "@/lib/cleanup";
import { deactivateExpiredTeachers } from "@/lib/teachers";
import { requireCronAuth } from "@/lib/cron-guard";

// API route for Vercel Cron to cleanup old notifications.
// Destructive (deletes rows, deactivates teachers) — never anonymous.
export async function GET(request: Request) {
  const denied = await requireCronAuth(request);
  if (denied) return denied;

  try {
    console.log("Running daily notification cleanup via Vercel Cron...");
    await cleanupOldNotifications();
    // Safety net for the roster-read sweep: even with no page traffic, an
    // expired contract still ends in deactivation within a day.
    await deactivateExpiredTeachers();
    return NextResponse.json({
      success: true,
      message: "Notification cleanup completed successfully",
    });
  } catch (error) {
    console.error("Error during notification cleanup:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to cleanup notifications",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}
