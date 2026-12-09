import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  addExamParticipantSchema,
  classes,
  examParticipants,
  exams,
  students,
  studentClasses,
} from "@/lib/schema";
import { and, asc, eq, inArray } from "drizzle-orm";
import { isUniqueViolation } from "@/lib/pg-errors";
import { sendStudentPush } from "@/lib/push-notifications";

/**
 * GET /api/exams/[id]/participants
 * The materialized roster: participant rows joined with the student display
 * fields and their enrolled class names (one extra small query, grouped
 * server-side — the roster can be a few hundred rows at center scale).
 * Readable by any authenticated user. The sitting roster for every session
 * = rows with status 'included'.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { params } = context;
    const { id } = await params;

    const rows = await db
      .select({
        id: examParticipants.id,
        examId: examParticipants.examId,
        studentId: examParticipants.studentId,
        status: examParticipants.status,
        source: examParticipants.source,
        note: examParticipants.note,
        createdAt: examParticipants.createdAt,
        studentName: students.name,
        fatherName: students.fatherName,
        studentCode: students.studentId,
      })
      .from(examParticipants)
      .innerJoin(students, eq(examParticipants.studentId, students.id))
      .where(eq(examParticipants.examId, id))
      .orderBy(asc(students.name));

    // Class names per participant (multi-class students join once, so the
    // tooltip can list them all — plan §10.2).
    const studentIds = rows.map((row) => row.studentId);
    const enrollments =
      studentIds.length > 0
        ? await db
            .select({
              studentId: studentClasses.studentId,
              className: classes.name,
            })
            .from(studentClasses)
            .innerJoin(classes, eq(studentClasses.classId, classes.id))
            .where(inArray(studentClasses.studentId, studentIds))
        : [];

    const classNamesByStudent = new Map<string, string[]>();
    for (const enrollment of enrollments) {
      const list = classNamesByStudent.get(enrollment.studentId) ?? [];
      list.push(enrollment.className);
      classNamesByStudent.set(enrollment.studentId, list);
    }

    return NextResponse.json(
      rows.map((row) => ({
        ...row,
        classNames: classNamesByStudent.get(row.studentId) ?? [],
      }))
    );
  } catch (error) {
    console.error("Get exam participants error:", error);
    return NextResponse.json(
      { error: "Failed to fetch exam participants" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/exams/[id]/participants
 * Adds one student to the roster manually (admin only) — the transfer-student
 * path (plan §10.2): a student from any class participates in all sessions
 * and counts toward capacity and conflicts. Class names are attached by the
 * GET above, so this insert stays minimal.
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

    const { params } = context;
    const { id } = await params;

    const [exam] = await db
      .select({ id: exams.id, status: exams.status, title: exams.title })
      .from(exams)
      .where(eq(exams.id, id));

    if (!exam) {
      return NextResponse.json({ error: "Exam not found" }, { status: 404 });
    }

    if (exam.status === "cancelled" || exam.status === "completed") {
      return NextResponse.json(
        {
          error:
            exam.status === "cancelled"
              ? "A cancelled exam's roster can no longer change"
              : "A completed exam's roster can no longer change",
        },
        { status: 409 }
      );
    }

    const body = await request.json();
    const result = addExamParticipantSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.issues[0]?.message ?? "Invalid participant data" },
        { status: 400 }
      );
    }

    const { studentId, note } = result.data;

    // The student must exist — a stale dropdown submission fails cleanly.
    const student = await db
      .select({ id: students.id })
      .from(students)
      .where(eq(students.id, studentId))
      .limit(1);

    if (student.length === 0) {
      return NextResponse.json(
        { error: "Selected student does not exist" },
        { status: 400 }
      );
    }

    // Friendly state check before the unique constraint: if the student is
    // already rostered (any status), report it instead of double-adding.
    const existing = await db
      .select({ id: examParticipants.id, status: examParticipants.status })
      .from(examParticipants)
      .where(
        and(
          eq(examParticipants.examId, id),
          eq(examParticipants.studentId, studentId)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: "This student is already on the roster" },
        { status: 409 }
      );
    }

    const inserted = await db
      .insert(examParticipants)
      .values({
        examId: id,
        studentId,
        status: "included",
        source: "manual",
        note: note || null,
      })
      .returning();

    await sendStudentPush({
      studentId,
      title: "Exam enrollment",
      body: `You were added to ${exam.title}.`,
      target: "exams",
      targetId: exam.id,
    });

    return NextResponse.json(inserted[0], { status: 201 });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "This student is already on the roster" },
        { status: 409 }
      );
    }
    console.error("Add exam participant error:", error);
    return NextResponse.json(
      { error: "Failed to add exam participant" },
      { status: 500 }
    );
  }
}
