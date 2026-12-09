import { NextResponse } from "next/server";
import { renameClassesForNewMonth } from "@/lib/class-completion";
import { requireCronAuth } from "@/lib/cron-guard";

// API route for Vercel Cron to rename classes for the new month.
// Runs daily but only performs renaming on the 1st of each month.
// Only classes whose names are in the admin-configured series are promoted.
export async function GET(request: Request) {
  const denied = await requireCronAuth(request);
  if (denied) return denied;

  try {
    console.log("Cron job triggered: Checking for monthly class renaming...");
    const result = await renameClassesForNewMonth();
    return NextResponse.json({
      success: true,
      message:
        result.promoted.length > 0
          ? `Promoted ${result.promoted.length} class${
              result.promoted.length === 1 ? "" : "es"
            }`
          : "No classes needed promotion",
      promoted: result.promoted,
    });
  } catch (error) {
    console.error("Error in monthly class renaming:", error);
    return NextResponse.json(
      {
        success: false,
        error: "Failed to rename classes",
        details: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}
