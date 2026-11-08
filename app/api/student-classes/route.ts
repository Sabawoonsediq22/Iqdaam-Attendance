import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { studentClasses, students, classes, fees } from "@/lib/schema";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { uniqueViolationConstraint } from "@/lib/pg-errors";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const enrollSchema = z.object({
  studentId: z.string().uuid("Invalid student ID"),
  classId: z.string().uuid("Invalid class ID"),
});

export async function GET() {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const data = await db.select().from(studentClasses);

    return NextResponse.json(data);
  } catch (error) {
    console.error("Get student classes error:", error);
    return NextResponse.json(
      { error: "Failed to fetch student classes" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || session.user.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = enrollSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.message },
        { status: 400 }
      );
    }

    const { studentId, classId } = result.data;

    const [student, cls] = await Promise.all([
      db.select().from(students).where(eq(students.id, studentId)).limit(1),
      db.select().from(classes).where(eq(classes.id, classId)).limit(1),
    ]);

    if (student.length === 0) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }
    if (cls.length === 0) {
      return NextResponse.json({ error: "Class not found" }, { status: 404 });
    }

    let enrollment;
    try {
      [enrollment] = await db
        .insert(studentClasses)
        .values({ studentId, classId })
        .returning();
    } catch (error) {
      if (uniqueViolationConstraint(error) === "unique_student_class") {
        return NextResponse.json(
          { error: "This student is already enrolled in this class." },
          { status: 409 }
        );
      }
      throw error;
    }

    const classFee = cls[0].fee;
    if (classFee && classFee !== "0" && parseFloat(classFee) > 0) {
      const existingFee = await db
        .select({ id: fees.id })
        .from(fees)
        .where(and(eq(fees.studentId, studentId), eq(fees.classId, classId)))
        .limit(1);

      if (existingFee.length === 0) {
        await db.insert(fees).values({
          studentId,
          classId,
          feeToBePaid: classFee,
        });
      }
    }

    try {
      await createNotification({
        ...notificationTemplates.studentEnrolled(
          student[0].name,
          cls[0].name,
          session.user.name
        ),
        entityId: student[0].id,
      });
    } catch (error) {
      console.error("Failed to create enrollment notification:", error);
    }

    return NextResponse.json(enrollment, { status: 201 });
  } catch (error) {
    console.error("Enroll student error:", error);
    return NextResponse.json(
      { error: "Failed to enroll student" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await auth();

    if (!session || session.user.role !== "admin") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const studentId =
      typeof body.studentId === "string"
        ? body.studentId
        : request.nextUrl.searchParams.get("studentId");
    const classId =
      typeof body.classId === "string"
        ? body.classId
        : request.nextUrl.searchParams.get("classId");

    const result = enrollSchema.safeParse({ studentId, classId });
    if (!result.success) {
      return NextResponse.json(
        { error: "Student ID and class ID are required." },
        { status: 400 }
      );
    }

    const [student, cls] = await Promise.all([
      db
        .select({ name: students.name })
        .from(students)
        .where(eq(students.id, result.data.studentId))
        .limit(1),
      db
        .select({ name: classes.name })
        .from(classes)
        .where(eq(classes.id, result.data.classId))
        .limit(1),
    ]);

    const deleted = await db
      .delete(studentClasses)
      .where(
        and(
          eq(studentClasses.studentId, result.data.studentId),
          eq(studentClasses.classId, result.data.classId)
        )
      )
      .returning({ id: studentClasses.id });

    if (deleted.length === 0) {
      return NextResponse.json(
        { error: "Enrollment not found." },
        { status: 404 }
      );
    }

    if (student.length > 0 && cls.length > 0) {
      try {
        await createNotification({
          ...notificationTemplates.studentUnenrolled(
            student[0].name,
            cls[0].name,
            session.user.name
          ),
          entityId: result.data.studentId,
        });
      } catch (error) {
        console.error("Failed to create unenrollment notification:", error);
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Unenroll student error:", error);
    return NextResponse.json(
      { error: "Failed to unenroll student" },
      { status: 500 }
    );
  }
}
