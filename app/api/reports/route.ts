import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import {
  buildAttendanceReport,
  resolveReportRange,
} from "@/lib/attendance-report";

export async function GET(request: NextRequest) {
  try {
    // Reports are admin-only everywhere in the app (sidebar, UI); the route
    // was previously unauthenticated — closed as part of the expense module
    // hardening (spec §10).
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "custom";

    const { startDate, endDate } = resolveReportRange({
      type,
      startDate: searchParams.get("startDate"),
      endDate: searchParams.get("endDate"),
    });

    const reportData = await buildAttendanceReport({
      type,
      startDate,
      endDate,
      classId: searchParams.get("classId"),
      studentId: searchParams.get("studentId"),
    });

    return NextResponse.json(reportData);
  } catch (error) {
    console.error("Error generating report:", error);
    return NextResponse.json(
      { error: "Failed to generate report" },
      { status: 500 }
    );
  }
}
