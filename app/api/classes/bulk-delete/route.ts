import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { classes, studentClasses } from "@/lib/schema";
import { eq, inArray } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPushes } from "@/lib/push-notifications";

export async function DELETE(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { ids } = await request.json();

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json(
        { error: "No class IDs provided for deletion" },
        { status: 400 }
      );
    }

    // Fetch classes to be deleted for notification purposes
    const classesToDelete = await db
      .select()
      .from(classes)
      .where(inArray(classes.id, ids));

    if (classesToDelete.length === 0) {
      return NextResponse.json(
        { error: "No classes found with the provided IDs" },
        { status: 404 }
      );
    }

    // Delete the classes
    const enrollments = await db
      .select({ studentId: studentClasses.studentId, className: classes.name })
      .from(studentClasses)
      .innerJoin(classes, eq(studentClasses.classId, classes.id))
      .where(inArray(studentClasses.classId, ids));

    await db.delete(classes).where(inArray(classes.id, ids));

    // One summary notification for the whole batch — a bulk delete must not
    // flood the activity feed with one row per class.
    try {
      await createNotification(
        notificationTemplates.classesDeleted(
          classesToDelete.length,
          session.user.name
        )
      );
    } catch (error) {
      console.error("Failed to create notification for bulk deletion:", error);
    }

    await sendStudentPushes(
      enrollments.map((row) => ({
        studentId: row.studentId,
        title: "Class removed",
        body: `${row.className} was removed. Open Attendly for details.`,
        target: "enrollment" as const,
      }))
    );

    return NextResponse.json({
      message: `Successfully deleted ${classesToDelete.length} class${classesToDelete.length > 1 ? "es" : ""}`,
    });
  } catch (error) {
    console.error("Bulk delete classes error:", error);
    return NextResponse.json(
      { error: "Failed to delete classes" },
      { status: 500 }
    );
  }
}
