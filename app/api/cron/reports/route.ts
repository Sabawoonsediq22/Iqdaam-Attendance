import { NextResponse } from "next/server";
import { processScheduledReports } from "@/app/api/reports/schedule/route";
import { requireCronAuth } from "@/lib/cron-guard";

// API route for Vercel Cron to process scheduled reports.
// Sends real emails, so it is never anonymous: CRON_SECRET bearer or admin.
export async function GET(request: Request) {
  const denied = await requireCronAuth(request);
  if (denied) return denied;

  try {
    console.log("Processing scheduled reports via Vercel Cron...");
    await processScheduledReports();
    return NextResponse.json({
      success: true,
      message: "Scheduled reports processed successfully",
    });
  } catch (error) {
    console.error("Error processing scheduled reports:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to process scheduled reports",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}
