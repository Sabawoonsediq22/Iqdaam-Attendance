import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { exams, examResults } from "@/lib/schema";
import {
  ExamServiceError,
  publishExamResults,
} from "@/lib/exams/service";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPushes } from "@/lib/push-notifications";

/**
 * POST /api/exams/[id]/results/publish
 * The results publication transaction (plan §11.3, admin only): locks the
 * exam row, enforces the readiness precondition server-side (409 with the
 * exact missing participant/session pairs as details), computes every
 * result, stamps the exam, and audits. Notifications go out best-effort
 * after the commit (expenses-module pattern).
 */
export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { id } = await context.params;

    try {
      const published = await publishExamResults(id, session.user.id);

      try {
        const [exam] = await db
          .select({ title: exams.title })
          .from(exams)
          .where(eq(exams.id, id));
        if (exam) {
          if (published.notifyUserIds.length > 0) {
            await createNotification(
              {
                ...notificationTemplates.examResultsPublished(
                  exam.title,
                  session.user.name
                ),
                entityId: id,
              },
              published.notifyUserIds
            );
          }

          const resultStudents = await db
            .select({ studentId: examResults.studentId })
            .from(examResults)
            .where(eq(examResults.examId, id));

          await sendStudentPushes(
            resultStudents.map(({ studentId }) => ({
              studentId,
              title: "Exam result published",
              body: `Results for ${exam.title} are now available.`,
              target: "result" as const,
              targetId: id,
            }))
          );
        }
      } catch (error) {
        console.error("Failed to create publication notification:", error);
      }

      return NextResponse.json({
        published: published.published,
        withheld: published.withheld,
      });
    } catch (error) {
      if (error instanceof ExamServiceError) {
        return NextResponse.json(
          {
            error: error.message,
            missing:
              error.status === 409 && Array.isArray(error.details)
                ? error.details
                : undefined,
          },
          { status: error.status }
        );
      }
      throw error;
    }
  } catch (error) {
    console.error("Publish exam results error:", error);
    return NextResponse.json(
      { error: "Failed to publish the results" },
      { status: 500 }
    );
  }
}
