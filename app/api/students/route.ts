import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { students, studentClasses, classes, fees } from "@/lib/schema";
import { insertStudentWithClassSchema } from "@/lib/schema";
import type { Student } from "@/lib/schema";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { nextAvailableStudentId } from "@/lib/student-id";
import { uniqueViolationConstraint } from "@/lib/pg-errors";
import { eq } from "drizzle-orm";

export async function GET(request: NextRequest) {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const classId = searchParams.get("classId");

    if (classId) {
      // Get students enrolled in the specific class
      const enrolledStudents = await db
        .select({
          id: students.id,
          studentId: students.studentId,
          name: students.name,
          fatherName: students.fatherName,
          phone: students.phone,
          gender: students.gender,
          email: students.email,
          avatar: students.avatar,
          className: classes.name,
        })
        .from(students)
        .innerJoin(studentClasses, eq(students.id, studentClasses.studentId))
        .innerJoin(classes, eq(studentClasses.classId, classes.id))
        .where(eq(studentClasses.classId, classId));

      return NextResponse.json(enrolledStudents);
    } else {
      // Get all students who are enrolled in at least one class
      const enrolledStudents = await db
        .select({
          id: students.id,
          studentId: students.studentId,
          name: students.name,
          fatherName: students.fatherName,
          phone: students.phone,
          gender: students.gender,
          email: students.email,
          avatar: students.avatar,
        })
        .from(students)
        .innerJoin(studentClasses, eq(students.id, studentClasses.studentId))
        .innerJoin(classes, eq(studentClasses.classId, classes.id));
      return NextResponse.json(enrolledStudents);
    }
  } catch (error) {
    console.error("Get students error:", error);
    return NextResponse.json(
      { error: "Failed to fetch students" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const result = insertStudentWithClassSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.message },
        { status: 400 }
      );
    }
    const { classId, ...studentData } = result.data;

    // Student IDs are assigned by the system (the form field is read-only),
    // so whatever came in is replaced with a fresh `STU-XXXXXX` value. If the
    // unique constraint ever trips (two inserts racing on the same random
    // suffix — practically impossible), retry with another ID instead of
    // failing the save.
    let newStudent: Student[] = [];
    for (let attempt = 0; attempt < 3 && newStudent.length === 0; attempt++) {
      studentData.studentId = await nextAvailableStudentId();
      try {
        newStudent = await db.insert(students).values(studentData).returning();
      } catch (error) {
        const collidedOnId =
          uniqueViolationConstraint(error)?.includes("student_id") ?? false;
        if (!collidedOnId) throw error;
      }
    }

    if (newStudent.length === 0) {
      return NextResponse.json(
        { error: "Failed to create student" },
        { status: 500 }
      );
    }

    // Enroll in class if classId provided
    if (classId) {
      await db.insert(studentClasses).values({
        studentId: newStudent[0].id,
        classId,
      });
    }

    // Get class name and fee for notification and fee record
    let className = "Unknown Class";
    let classFee = "0";
    if (classId) {
      const cls = await db
        .select({ name: classes.name, fee: classes.fee })
        .from(classes)
        .where(eq(classes.id, classId))
        .limit(1);
      if (cls.length > 0) {
        className = cls[0].name;
        classFee = cls[0].fee;
      }
    }

    // Create fee record if enrolled in class
    if (classId && classFee !== "0") {
      await db.insert(fees).values({
        studentId: newStudent[0].id,
        classId,
        feeToBePaid: classFee,
      });
    }

    // Create notification
    try {
      await createNotification({
        ...notificationTemplates.studentAdded(
          newStudent[0].name,
          className,
          session.user.name
        ),
        entityId: newStudent[0].id,
      });
    } catch (error) {
      console.error(
        "Failed to create notification for student creation:",
        error
      );
    }

    return NextResponse.json(newStudent[0], { status: 201 });
  } catch (error) {
    console.error("Create student error:", error);
    return NextResponse.json(
      { error: "Failed to create student" },
      { status: 500 }
    );
  }
}
