import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  classes,
  examParticipants,
  programs,
  studentClasses,
  teachers,
} from "@/lib/schema";
import { asc, count, eq } from "drizzle-orm";

/**
 * GET /api/exams/[id]/participants/class-options
 * The class-based roster picker's data: every class with its teacher and
 * program display names, how many students are currently enrolled, and how
 * many of them are already on this exam's roster — so the dialog can show
 * exactly what an "Add" will do before it does it. Readable by any
 * authenticated user.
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

    const classRows = await db
      .select({
        id: classes.id,
        name: classes.name,
        teacher: teachers.name,
        program: programs.name,
        studentCount: count(studentClasses.studentId),
      })
      .from(classes)
      .innerJoin(teachers, eq(classes.teacherId, teachers.id))
      .leftJoin(programs, eq(classes.programId, programs.id))
      .leftJoin(studentClasses, eq(studentClasses.classId, classes.id))
      .groupBy(classes.id, teachers.name, programs.name)
      .orderBy(asc(classes.name));

    // Students of this exam's roster (any status) per class — a student in
    // several classes counts in each, like the roster's Classes column.
    const rosteredRows = await db
      .select({
        classId: studentClasses.classId,
        rosteredCount: count(examParticipants.id),
      })
      .from(examParticipants)
      .innerJoin(
        studentClasses,
        eq(studentClasses.studentId, examParticipants.studentId)
      )
      .where(eq(examParticipants.examId, id))
      .groupBy(studentClasses.classId);

    const rosteredByClass = new Map(
      rosteredRows.map((row) => [row.classId, row.rosteredCount])
    );

    return NextResponse.json(
      classRows.map((row) => ({
        id: row.id,
        name: row.name,
        teacher: row.teacher,
        program: row.program,
        studentCount: Number(row.studentCount),
        rosteredCount: Number(rosteredByClass.get(row.id) ?? 0),
      }))
    );
  } catch (error) {
    console.error("Get exam class options error:", error);
    return NextResponse.json(
      { error: "Failed to fetch class options" },
      { status: 500 }
    );
  }
}
