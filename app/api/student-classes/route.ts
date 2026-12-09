import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { studentClasses, students, classes, fees } from "@/lib/schema";
import type { StudentClass } from "@/lib/schema";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPush, sendStudentPushes } from "@/lib/push-notifications";
import { uniqueViolationConstraint } from "@/lib/pg-errors";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

/** A single student/class pair — used by unenroll. */
const enrollPairSchema = z.object({
  studentId: z.string().uuid("Invalid student ID"),
  classId: z.string().uuid("Invalid class ID"),
});

/**
 * Enrollment request. Accepts both the original single-student body
 * (`{ studentId, classId }`) and the batch body
 * (`{ classId, studentIds: [...] }`), so existing callers keep working
 * unchanged.
 */
const enrollSchema = z
  .object({
    studentId: z.string().uuid("Invalid student ID").optional(),
    studentIds: z
      .array(z.string().uuid("Invalid student ID"))
      .max(200, "A maximum of 200 students can be enrolled at once")
      .optional(),
    classId: z.string().uuid("Invalid class ID"),
  })
  .refine(
    (data) => Boolean(data.studentId) || (data.studentIds?.length ?? 0) > 0,
    {
      message: "Select at least one student to enroll",
      path: ["studentIds"],
    }
  );

/** Per-student outcome when a requested enrollment could not be created. */
type SkippedEnrollment = { studentId: string; reason: string };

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

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const result = enrollSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json(
        {
          error:
            result.error.issues[0]?.message ?? "Invalid enrollment request",
        },
        { status: 400 }
      );
    }

    const { classId } = result.data;
    // Preserve request order and drop duplicates so a student is attempted once.
    const studentIds = Array.from(
      new Set(
        [result.data.studentId, ...(result.data.studentIds ?? [])].filter(
          (id): id is string => Boolean(id)
        )
      )
    );
    const isSingle = studentIds.length === 1;

    const cls = await db
      .select()
      .from(classes)
      .where(eq(classes.id, classId))
      .limit(1);
    if (cls.length === 0) {
      return NextResponse.json({ error: "Class not found" }, { status: 404 });
    }

    // Ids that no longer point at a student (a list that went stale between
    // load and submit) are reported as skipped rather than failing the whole
    // batch — the rest of the selection still enrolls.
    const knownStudents = studentIds.length
      ? await db
          .select({ id: students.id, name: students.name })
          .from(students)
          .where(inArray(students.id, studentIds))
      : [];
    const knownIds = new Set(knownStudents.map((student) => student.id));

    const skipped: SkippedEnrollment[] = studentIds
      .filter((id) => !knownIds.has(id))
      .map((studentId) => ({ studentId, reason: "Student not found" }));
    const requested = studentIds.filter((id) => knownIds.has(id));

    // One statement for the whole batch. ON CONFLICT DO NOTHING keeps a
    // duplicate (re-submitted or concurrently enrolled) student from failing
    // the run, and `returning()` only yields the rows actually created —
    // which is exactly how the already-enrolled ones are identified.
    let enrolled: StudentClass[] = [];
    if (requested.length > 0) {
      try {
        enrolled = await db
          .insert(studentClasses)
          .values(requested.map((studentId) => ({ studentId, classId })))
          .onConflictDoNothing({
            target: [studentClasses.studentId, studentClasses.classId],
          })
          .returning();
      } catch (error) {
        if (uniqueViolationConstraint(error) === "unique_student_class") {
          enrolled = [];
        } else {
          throw error;
        }
      }
    }

    const enrolledIds = new Set(enrolled.map((row) => row.studentId));
    for (const studentId of requested) {
      if (!enrolledIds.has(studentId)) {
        skipped.push({ studentId, reason: "already enrolled" });
      }
    }

    // Mirrors POST /api/students: a paid class gets a fee record per new
    // enrollment, and an existing record is never touched (payments survive).
    const classFee = cls[0].fee;
    const feeAmount = parseFloat(classFee || "0");
    let feesCreated = 0;
    if (feeAmount > 0 && enrolled.length > 0) {
      const enrolledStudentIds = enrolled.map((row) => row.studentId);
      const existingFees = await db
        .select({ studentId: fees.studentId })
        .from(fees)
        .where(
          and(
            eq(fees.classId, classId),
            inArray(fees.studentId, enrolledStudentIds)
          )
        );
      const withFee = new Set(existingFees.map((row) => row.studentId));
      const feeRows = enrolledStudentIds
        .filter((studentId) => !withFee.has(studentId))
        .map((studentId) => ({
          studentId,
          classId,
          feeToBePaid: classFee,
          feePaid: "0",
          feeUnpaid: classFee,
        }));

      if (feeRows.length > 0) {
        await db
          .insert(fees)
          .values(feeRows)
          .onConflictDoNothing({ target: [fees.studentId, fees.classId] });
        feesCreated = feeRows.length;
      }
    }

    try {
      if (enrolled.length > 0) {
        if (isSingle) {
          const student = knownStudents.find(
            (item) => item.id === enrolled[0].studentId
          );
          if (student) {
            await createNotification({
              ...notificationTemplates.studentEnrolled(
                student.name,
                cls[0].name,
                session.user.name
              ),
              entityId: student.id,
            });
          }
        } else {
          // One summary row for a batch instead of one per student.
          await createNotification({
            ...notificationTemplates.studentsEnrolled(
              enrolled.length,
              cls[0].name,
              session.user.name
            ),
            entityId: cls[0].id,
          });
        }
      }
    } catch (error) {
      console.error("Failed to create enrollment notification:", error);
    }

    if (enrolled.length > 0) {
      await sendStudentPushes(
        enrolled.map((row) => ({
          studentId: row.studentId,
          title: "Enrollment update",
          body: `You are now enrolled in ${cls[0].name}. Open Attendly to view the class.`,
          target: "enrollment" as const,
          targetId: cls[0].id,
        }))
      );
    }

    // Single-student requests keep their original answers, so older callers
    // and their error copy behave exactly as before.
    if (enrolled.length === 0 && isSingle && skipped.length === 1) {
      if (skipped[0].reason === "already enrolled") {
        return NextResponse.json(
          { error: "This student is already enrolled in this class." },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "Student not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { enrolled, skipped, feesCreated },
      { status: enrolled.length > 0 ? 201 : 200 }
    );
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

    if (!session || !(await hasRole(session, ["admin"]))) {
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

    const result = enrollPairSchema.safeParse({ studentId, classId });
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

      await sendStudentPush({
        studentId: result.data.studentId,
        title: "Enrollment update",
        body: `You were unenrolled from ${cls[0].name}.`,
        target: "enrollment",
        targetId: result.data.classId,
      });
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
