import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { classes, programs, teachers, insertClassSchema, studentClasses } from "@/lib/schema";
import { getPromotionSeries, validateSeriesEndDate } from "@/lib/class-promotions";
import { eq, getTableColumns } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPushes } from "@/lib/push-notifications";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const cls = await db
      .select({ ...getTableColumns(classes), teacher: teachers.name })
      .from(classes)
      .innerJoin(teachers, eq(classes.teacherId, teachers.id))
      .where(eq(classes.id, id))
      .limit(1);

    if (cls.length === 0) {
      return NextResponse.json({ error: "Class not found" }, { status: 404 });
    }

    // For now, allow access to all authenticated users
    // TODO: Implement class assignment system for teachers
    return NextResponse.json(cls[0]);
  } catch (error) {
    console.error("Get class error:", error);
    return NextResponse.json(
      { error: "Failed to fetch class" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = insertClassSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid class data" },
        { status: 400 }
      );
    }

    // A class in the promotion series is moved by the monthly cron, so it must
    // be month-scoped with a recorded end date.
    const endDateError = validateSeriesEndDate(
      result.data.name,
      result.data.endDate,
      await getPromotionSeries()
    );

    if (endDateError) {
      return NextResponse.json({ error: endDateError }, { status: 400 });
    }

    const existingClass = await db
      .select()
      .from(classes)
      .where(eq(classes.id, id))
      .limit(1);

    if (existingClass.length === 0) {
      return NextResponse.json({ error: "Class not found" }, { status: 404 });
    }

    // Friendly error when the selected program no longer exists (the FK
    // would otherwise surface as a generic 500).
    if (result.data.programId) {
      const program = await db
        .select({ id: programs.id })
        .from(programs)
        .where(eq(programs.id, result.data.programId))
        .limit(1);

      if (program.length === 0) {
        return NextResponse.json(
          { error: "Selected program no longer exists" },
          { status: 400 }
        );
      }
    }

    // The class must reference a registered teacher record: the row stores
    // only the FK, and the display name is joined from that record on every
    // read so class cards, search and fee reports can never drift from the
    // teacher roster.
    const teacher = await db
      .select({ id: teachers.id, name: teachers.name })
      .from(teachers)
      .where(eq(teachers.id, result.data.teacherId))
      .limit(1);

    if (teacher.length === 0) {
      return NextResponse.json(
        { error: "Selected teacher no longer exists" },
        { status: 400 }
      );
    }

    const updated = await db
      .update(classes)
      .set(result.data)
      .where(eq(classes.id, id))
      .returning();

    // Create notification
    try {
      await createNotification({
        ...notificationTemplates.classUpdated(
          updated[0].name,
          session.user.name
        ),
        entityId: id,
      });
    } catch (error) {
      console.error("Failed to create notification for class update:", error);
    }

    const enrolled = await db
      .select({ studentId: studentClasses.studentId })
      .from(studentClasses)
      .where(eq(studentClasses.classId, id));

    await sendStudentPushes(
      enrolled.map((row) => ({
        studentId: row.studentId,
        title: "Class updated",
        body: `Your class was updated: ${updated[0].name}.`,
        target: "enrollment" as const,
        targetId: id,
      }))
    );

    // Keep the response shape identical to GET (row + `teacher` display name).
    return NextResponse.json({ ...updated[0], teacher: teacher[0].name });
  } catch (error) {
    console.error("Update class error:", error);
    return NextResponse.json(
      { error: "Failed to update class" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const existingClass = await db
      .select()
      .from(classes)
      .where(eq(classes.id, id))
      .limit(1);

    if (existingClass.length === 0) {
      return NextResponse.json({ error: "Class not found" }, { status: 404 });
    }

    const enrolled = await db
      .select({ studentId: studentClasses.studentId })
      .from(studentClasses)
      .where(eq(studentClasses.classId, id));

    await db.delete(classes).where(eq(classes.id, id));

    // Create notification
    try {
      await createNotification({
        ...notificationTemplates.classDeleted(
          existingClass[0].name,
          session.user.name
        ),
        entityId: id,
      });
    } catch (error) {
      console.error("Failed to create notification for class deletion:", error);
    }

    await sendStudentPushes(
      enrolled.map((row) => ({
        studentId: row.studentId,
        title: "Class removed",
        body: `${existingClass[0].name} was removed. Open Attendly for details.`,
        target: "enrollment" as const,
        targetId: id,
      }))
    );

    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Delete class error:", error);
    return NextResponse.json(
      { error: "Failed to delete class" },
      { status: 500 }
    );
  }
}
