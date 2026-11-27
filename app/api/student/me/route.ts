import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { classes, studentClasses } from "@/lib/schema";
import { getRequestStudent } from "@/lib/student-auth";

/** GET /api/student/me — bootstrap the signed-in student's profile. */
export async function GET(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const enrollments = await db
      .select({ id: classes.id, name: classes.name })
      .from(studentClasses)
      .innerJoin(classes, eq(studentClasses.classId, classes.id))
      .where(eq(studentClasses.studentId, student.id));

    return NextResponse.json({
      student: {
        id: student.id,
        studentId: student.studentId,
        name: student.name,
        fatherName: student.fatherName,
        phone: student.phone,
        gender: student.gender,
        email: student.email,
        avatar: student.avatar,
      },
      classes: enrollments,
    });
  } catch {
    return NextResponse.json({ error: "Failed to load profile" }, { status: 500 });
  }
}
