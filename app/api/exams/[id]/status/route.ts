import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  examParticipants,
  users,
  updateExamStatusSchema,
} from "@/lib/schema";
import { ExamServiceError, setExamStatus } from "@/lib/exams/service";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPushes } from "@/lib/push-notifications";

/**
 * POST /api/exams/[id]/status
 * The manual lifecycle action (plan §3.3, admin only): move the exam one
 * step forward — scheduled (timetable defined), ongoing (exam under way),
 * or completed (sessions finished). Transition legality is enforced in the
 * service; a cancellation goes through PATCH's cancellation mode instead.
 * The audit/notification goes out best-effort after the commit
 * (expenses-module pattern).
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await context.params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = updateExamStatusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid status" },
        { status: 400 }
      );
    }

    try {
      const updated = await setExamStatus(id, parsed.data.status);

      try {
        const adminUsers = await db
          .select({ id: users.id })
          .from(users)
          .where(eq(users.role, "admin"));

        if (adminUsers.length > 0) {
          await createNotification(
            {
              ...notificationTemplates.examStatusChanged(
                updated.title,
                updated.status,
                session.user.name
              ),
              entityId: updated.id,
            },
            adminUsers.map((user) => user.id)
          );
        }
      } catch (error) {
        console.error("Failed to create status-change notification:", error);
      }

      const participants = await db
        .select({ studentId: examParticipants.studentId })
        .from(examParticipants)
        .where(
          and(
            eq(examParticipants.examId, updated.id),
            eq(examParticipants.status, "included")
          )
        );

      await sendStudentPushes(
        participants.map((row) => ({
          studentId: row.studentId,
          title: "Exam update",
          body: `${updated.title} is now ${updated.status}.`,
          target: "exams" as const,
          targetId: updated.id,
        }))
      );

      return NextResponse.json(updated);
    } catch (error) {
      if (error instanceof ExamServiceError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.status }
        );
      }
      throw error;
    }
  } catch (error) {
    console.error("Update exam status error:", error);
    return NextResponse.json(
      { error: "Failed to update the exam status" },
      { status: 500 }
    );
  }
}
