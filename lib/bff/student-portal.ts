import "server-only";

import { and, asc, desc, eq, gte, inArray, lte, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  attendance,
  classes,
  examMarks,
  examResults,
  examSessions,
  exams,
  fees,
  studentClasses,
} from "@/lib/schema";
import type { ExamMarkStatus, Student } from "@/lib/schema";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type StudentProfile = {
  student: Pick<
    Student,
    "id" | "studentId" | "name" | "fatherName" | "phone" | "gender" | "email" | "avatar"
  >;
  classes: { id: string; name: string }[];
};

/** Mobile/student BFF: compose the profile payload the student app boots with. */
export async function getStudentProfile(student: Student): Promise<StudentProfile> {
  const enrollments = await db
    .select({ id: classes.id, name: classes.name })
    .from(studentClasses)
    .innerJoin(classes, eq(studentClasses.classId, classes.id))
    .where(eq(studentClasses.studentId, student.id));

  return {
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
  };
}

/** Mobile/student BFF: list attendance rows scoped to the signed-in student. */
export async function listStudentAttendance(
  studentId: string,
  filters: { from?: string | null; to?: string | null }
) {
  const conditions = [eq(attendance.studentId, studentId)];
  if (filters.from && ISO_DATE.test(filters.from)) {
    conditions.push(gte(attendance.date, filters.from));
  }
  if (filters.to && ISO_DATE.test(filters.to)) {
    conditions.push(lte(attendance.date, filters.to));
  }

  return db
    .select({
      id: attendance.id,
      date: attendance.date,
      status: attendance.status,
      className: classes.name,
      recordedAt: attendance.recordedAt,
    })
    .from(attendance)
    .innerJoin(classes, eq(attendance.classId, classes.id))
    .where(and(...conditions))
    .orderBy(desc(attendance.date));
}

/** Mobile/student BFF: list fee rows scoped to the signed-in student. */
export async function listStudentFees(studentId: string) {
  return db
    .select({
      id: fees.id,
      classId: fees.classId,
      className: classes.name,
      feeToBePaid: fees.feeToBePaid,
      feePaid: fees.feePaid,
      discount: fees.discount,
      feeUnpaid: fees.feeUnpaid,
      paymentDate: fees.paymentDate,
      createdAt: fees.createdAt,
    })
    .from(fees)
    .innerJoin(classes, eq(fees.classId, classes.id))
    .where(eq(fees.studentId, studentId))
    .orderBy(desc(fees.createdAt));
}

export type StudentExamResultDetail = {
  examId: string;
  examTitle: string;
  obtained: string;
  percent: string;
  grade: string | null;
  passed: boolean;
  totalSessions: number;
  absentSessions: number;
  publishedAt: string;
  sessions: Array<{
    title: string;
    obtained: string | null;
    status: ExamMarkStatus;
  }>;
};

/**
 * Mobile/student BFF: published exam result detail for the signed-in student.
 * Returns null when the result does not belong to this student.
 */
export async function getStudentExamResultDetail(
  studentId: string,
  examId: string
): Promise<StudentExamResultDetail | null> {
  const rows = await db
    .select({
      examId: examResults.examId,
      examTitle: exams.title,
      obtained: examResults.obtained,
      percent: examResults.percent,
      grade: examResults.grade,
      passed: examResults.passed,
      totalSessions: examResults.totalSessions,
      absentSessions: examResults.absentSessions,
      publishedAt: examResults.publishedAt,
    })
    .from(examResults)
    .innerJoin(exams, eq(examResults.examId, exams.id))
    .where(and(eq(examResults.examId, examId), eq(examResults.studentId, studentId)))
    .limit(1);

  if (rows.length === 0) return null;

  const sessionRows = await db
    .select({ id: examSessions.id, title: examSessions.title })
    .from(examSessions)
    .where(and(eq(examSessions.examId, examId), ne(examSessions.status, "cancelled")))
    .orderBy(asc(examSessions.sequence), asc(examSessions.createdAt));

  const markRows =
    sessionRows.length > 0
      ? await db
          .select({
            sessionId: examMarks.sessionId,
            marks: examMarks.marks,
            status: examMarks.status,
          })
          .from(examMarks)
          .where(
            and(
              eq(examMarks.studentId, studentId),
              inArray(examMarks.sessionId, sessionRows.map((session) => session.id))
            )
          )
      : [];

  const markBySession = new Map(markRows.map((row) => [row.sessionId, row]));

  return {
    examId: rows[0].examId,
    examTitle: rows[0].examTitle,
    obtained: rows[0].obtained,
    percent: rows[0].percent,
    grade: rows[0].grade,
    passed: rows[0].passed,
    totalSessions: rows[0].totalSessions,
    absentSessions: rows[0].absentSessions,
    publishedAt: rows[0].publishedAt.toISOString(),
    sessions: sessionRows.map((session) => {
      const mark = markBySession.get(session.id);
      return {
        title: session.title,
        obtained: mark?.marks ?? null,
        status: (mark?.status ?? "present") as ExamMarkStatus,
      };
    }),
  };
}
