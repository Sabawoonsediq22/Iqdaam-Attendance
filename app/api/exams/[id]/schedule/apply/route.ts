import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { applyScheduleSchema, exams } from "@/lib/schema";
import {
  applyExamSchedule,
  ExamServiceError,
} from "@/lib/exams/service";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import type { SchedulingIssue } from "@/lib/exams/types";

/**
 * POST /api/exams/[id]/schedule/apply
 * Persists a generated proposal (plan §5.1 step 7 / §8.3): the service runs
 * one transaction that locks the exam row, rebuilds the scheduling snapshot
 * from fresh DB state, and re-validates the whole proposal with the shared
 * validator. On any conflict the proposal is stale — 409 with the exact
 * issue list, nothing saved. Admin only.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session || session.user.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { params } = context;
    const { id } = await params;

    const body = await request.json();
    const result = applyScheduleSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid scheduling proposal" },
        { status: 400 }
      );
    }

    try {
      const applied = await applyExamSchedule(
        id,
        result.data.placements,
        { confirmReplace: Boolean(result.data.confirmReplace) },
        session.user.id
      );

      // Best-effort notifications after the commit (expenses pattern).
      try {
        const [exam] = await db
          .select({ title: exams.title })
          .from(exams)
          .where(eq(exams.id, id));
        if (exam && applied.notifyUserIds.length > 0) {
          await createNotification(
            {
              ...notificationTemplates.examScheduled(
                exam.title,
                applied.applied,
                session.user.name
              ),
              entityId: id,
            },
            applied.notifyUserIds
          );
        }
      } catch (error) {
        console.error("Failed to create scheduling notification:", error);
      }

      return NextResponse.json(applied);
    } catch (error) {
      if (error instanceof ExamServiceError) {
        return NextResponse.json(
          {
            error: error.message,
            conflicts:
              error.status === 409
                ? (error.details as SchedulingIssue[] | undefined)
                : undefined,
          },
          { status: error.status }
        );
      }
      throw error;
    }
  } catch (error) {
    console.error("Apply exam schedule error:", error);
    return NextResponse.json(
      { error: "Failed to apply the timetable" },
      { status: 500 }
    );
  }
}
