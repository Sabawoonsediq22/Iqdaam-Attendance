import { NextRequest, NextResponse } from "next/server";
import {
  endOfMonth,
  endOfWeek,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import { and, desc, eq, lte } from "drizzle-orm";
import { sendFinancialReportEmail, sendReportEmail } from "@/lib/email";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  insertScheduledReportSchema,
  updateScheduledReportSchema,
  scheduledReports,
} from "@/lib/schema";
import { buildAttendanceReport } from "@/lib/attendance-report";
import { buildFinancialSummary } from "@/lib/financial-summary";
import { toIsoDate } from "@/lib/dates";

type SessionUser = { id?: string; name?: string | null; email?: string | null };

/** Weekly reports go out next Sunday 9 AM; monthly on the 1st at 9 AM. */
function computeFirstRun(type: "weekly" | "monthly", from = new Date()) {
  const nextRun = new Date(from);
  if (type === "weekly") {
    const daysUntilSunday = (7 - from.getDay()) % 7;
    nextRun.setDate(from.getDate() + (daysUntilSunday === 0 ? 7 : daysUntilSunday));
  } else {
    nextRun.setMonth(from.getMonth() + 1, 1);
  }
  nextRun.setHours(9, 0, 0, 0);
  return nextRun;
}

/** Window a recurring report covers when the cron fires. */
function coveredRange(type: "weekly" | "monthly", now = new Date()) {
  if (type === "weekly") {
    return { startDate: startOfWeek(now), endDate: endOfWeek(now) };
  }
  // The 1st-of-month run reports on the month that just ended.
  const previousMonth = subMonths(now, 1);
  return {
    startDate: startOfMonth(previousMonth),
    endDate: endOfMonth(previousMonth),
  };
}

function serialize(row: typeof scheduledReports.$inferSelect) {
  return {
    id: row.id,
    type: row.type,
    reportType: row.reportType,
    email: row.email,
    classId: row.classId ?? undefined,
    studentId: row.studentId ?? undefined,
    createdAt: row.createdAt,
    nextRun: row.nextRun,
    isActive: row.isActive,
  };
}

async function requireAdmin() {
  const session = await auth();
  if (!session || !(await hasRole(session, ["admin"]))) return null;
  return session;
}

export async function GET() {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const rows = await db
      .select()
      .from(scheduledReports)
      .orderBy(desc(scheduledReports.createdAt));

    return NextResponse.json({ scheduledReports: rows.map(serialize) });
  } catch (error) {
    // Without this, a database/import failure surfaces as a plain
    // "Internal Server Error" body and the client's JSON parse blows up.
    console.error("Error loading scheduled reports:", error);
    return NextResponse.json(
      { error: "Failed to load scheduled reports" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = (await request.json()) as Record<string, unknown>;
    // Treat empty select values as "no filter".
    const parsed = insertScheduledReportSchema.safeParse({
      ...body,
      classId: body.classId === "" ? null : body.classId,
      studentId: body.studentId === "" ? null : body.studentId,
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid schedule" },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const user = session.user as SessionUser;

    const [created] = await db
      .insert(scheduledReports)
      .values({
        type: input.type,
        reportType: input.reportType,
        email: input.email,
        classId: input.classId ?? null,
        studentId: input.studentId ?? null,
        nextRun: computeFirstRun(input.type),
        createdBy: user.id ?? null,
      })
      .returning();

    await createNotification(
      notificationTemplates.scheduledReportCreated(
        input.email,
        input.type,
        user.name || "Admin"
      )
    );

    return NextResponse.json(
      { message: "Report scheduled successfully", scheduledReport: serialize(created) },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error scheduling report:", error);
    return NextResponse.json(
      { error: "Failed to schedule report" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const id = request.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Report ID is required" }, { status: 400 });
    }

    const [removed] = await db
      .delete(scheduledReports)
      .where(eq(scheduledReports.id, id))
      .returning();

    if (!removed) {
      return NextResponse.json(
        { error: "Scheduled report not found" },
        { status: 404 }
      );
    }

    await createNotification(
      notificationTemplates.scheduledReportRemoved(
        removed.email,
        removed.type,
        (session.user as SessionUser).name || "Admin"
      )
    );

    return NextResponse.json({ message: "Scheduled report removed successfully" });
  } catch (error) {
    console.error("Error removing scheduled report:", error);
    return NextResponse.json(
      { error: "Failed to remove scheduled report" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const id = request.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Report ID is required" }, { status: 400 });
    }

    const parsed = updateScheduledReportSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid action" },
        { status: 400 }
      );
    }

    const [updated] = await db
      .update(scheduledReports)
      .set({ isActive: parsed.data.action === "resume" })
      .where(eq(scheduledReports.id, id))
      .returning();

    if (!updated) {
      return NextResponse.json(
        { error: "Scheduled report not found" },
        { status: 404 }
      );
    }

    const actor = (session.user as SessionUser).name || "Admin";
    if (parsed.data.action === "stop") {
      await createNotification(
        notificationTemplates.scheduledReportStopped(updated.email, updated.type, actor)
      );
    } else {
      await createNotification(
        notificationTemplates.scheduledReportResumed(updated.email, updated.type, actor)
      );
    }

    return NextResponse.json({
      message: `Scheduled report ${parsed.data.action === "stop" ? "stopped" : "resumed"} successfully`,
      scheduledReport: serialize(updated),
    });
  } catch (error) {
    console.error("Error updating scheduled report:", error);
    return NextResponse.json(
      { error: "Failed to update scheduled report" },
      { status: 500 }
    );
  }
}

/**
 * Called by the cron route. Reads every active schedule that is due, builds
 * the report with the same helper the page uses, emails it, and rolls the
 * schedule forward. Failures are logged/notified without blocking the rest.
 */
export async function processScheduledReports() {
  const now = new Date();
  const dueReports = await db
    .select()
    .from(scheduledReports)
    .where(
      and(eq(scheduledReports.isActive, true), lte(scheduledReports.nextRun, now))
    );

  for (const report of dueReports) {
    try {
      const type = report.type === "weekly" ? "weekly" : "monthly";
      const { startDate, endDate } = coveredRange(type, now);

      let emailResult: { success: boolean; error?: string };
      if (report.reportType === "financial") {
        const summary = await buildFinancialSummary(
          toIsoDate(startDate),
          toIsoDate(endDate)
        );
        emailResult = await sendFinancialReportEmail({
          email: report.email,
          cadence: type,
          summary,
        });
      } else {
        const reportData = await buildAttendanceReport({
          type,
          startDate,
          endDate,
          classId: report.classId,
          studentId: report.studentId,
        });
        emailResult = await sendReportEmail({
          email: report.email,
          reportType: type,
          reportData,
          startDate: reportData.startDate,
          endDate: reportData.endDate,
        });
      }

      if (!emailResult.success) {
        await createNotification(
          notificationTemplates.scheduledReportFailed(
            report.email,
            type,
            emailResult.error || "Unknown error"
          )
        );
      }

      const nextRun = new Date(now);
      if (type === "weekly") {
        nextRun.setDate(now.getDate() + 7);
      } else {
        nextRun.setMonth(now.getMonth() + 1, 1);
      }
      nextRun.setHours(9, 0, 0, 0);

      await db
        .update(scheduledReports)
        .set({ nextRun })
        .where(eq(scheduledReports.id, report.id));
    } catch (error) {
      console.error(`Failed to process scheduled report ${report.id}:`, error);
    }
  }
}
