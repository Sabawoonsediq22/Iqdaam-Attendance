import "server-only";

import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  attendance,
  classes,
  examParticipants,
  examResults,
  exams,
  examTypes,
  fees,
  studentClasses,
} from "@/lib/schema";

const DAY_MS = 24 * 60 * 60 * 1000;

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function dateFromNow(days: number): string {
  return isoDate(new Date(Date.now() + days * DAY_MS));
}

function asDecimal(value: string | null): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatAmount(value: string | null): string {
  return asDecimal(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatShortDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export type StudentNotificationTarget =
  | "fees"
  | "exams"
  | "result"
  | "attendance"
  | "enrollment";

export type StudentNotificationType = "info" | "success" | "warning";

export type StudentNotification = {
  id: string;
  title: string;
  body: string;
  type: StudentNotificationType;
  createdAt: string;
  target: StudentNotificationTarget;
  targetId: string | null;
};

/**
 * Mobile/student BFF: derives the student's notification feed from their own
 * records. Read state is client-owned; nothing is persisted.
 */
export async function getStudentNotifications(
  studentId: string
): Promise<StudentNotification[]> {
  const today = isoDate(new Date());
  const inTwoWeeks = dateFromNow(14);
  const thirtyDaysAgo = dateFromNow(-30);
  const recentCutoff = Date.now() - 30 * DAY_MS;

  const [feeRows, resultRows, examRows, attendanceRows, enrollmentRows] =
    await Promise.all([
      db
        .select({
          id: fees.id,
          className: classes.name,
          unpaid: fees.feeUnpaid,
          billed: fees.feeToBePaid,
          paid: fees.feePaid,
          discount: fees.discount,
          createdAt: fees.createdAt,
        })
        .from(fees)
        .innerJoin(classes, eq(fees.classId, classes.id))
        .where(eq(fees.studentId, studentId))
        .orderBy(desc(fees.createdAt))
        .limit(20),
      db
        .select({
          examId: exams.id,
          title: exams.title,
          percent: examResults.percent,
          passed: examResults.passed,
          publishedAt: examResults.publishedAt,
        })
        .from(examResults)
        .innerJoin(exams, eq(examResults.examId, exams.id))
        .where(eq(examResults.studentId, studentId))
        .orderBy(desc(examResults.publishedAt))
        .limit(3),
      db
        .select({
          id: exams.id,
          title: exams.title,
          examType: examTypes.name,
          startDate: exams.startDate,
        })
        .from(examParticipants)
        .innerJoin(exams, eq(examParticipants.examId, exams.id))
        .innerJoin(examTypes, eq(exams.examTypeId, examTypes.id))
        .where(
          and(
            eq(examParticipants.studentId, studentId),
            eq(examParticipants.status, "included"),
            eq(exams.status, "scheduled"),
            gte(exams.startDate, today),
            lte(exams.startDate, inTwoWeeks)
          )
        )
        .orderBy(exams.startDate)
        .limit(3),
      db
        .select({ status: attendance.status, date: attendance.date })
        .from(attendance)
        .where(
          and(eq(attendance.studentId, studentId), gte(attendance.date, thirtyDaysAgo))
        ),
      db
        .select({
          classId: studentClasses.classId,
          className: classes.name,
          enrolledAt: studentClasses.enrolledAt,
        })
        .from(studentClasses)
        .innerJoin(classes, eq(studentClasses.classId, classes.id))
        .where(eq(studentClasses.studentId, studentId))
        .orderBy(desc(studentClasses.enrolledAt))
        .limit(3),
    ]);

  const notifications: StudentNotification[] = [];

  for (const row of feeRows.slice(0, 3)) {
    const outstanding =
      row.unpaid === null
        ? asDecimal(row.billed) - asDecimal(row.paid) - asDecimal(row.discount)
        : asDecimal(row.unpaid);

    if (outstanding > 0) {
      notifications.push({
        id: `fee:${row.id}`,
        title: "Fee due",
        body: `${formatAmount(String(outstanding))} outstanding for ${row.className}.`,
        type: "warning",
        createdAt: row.createdAt.toISOString(),
        target: "fees",
        targetId: null,
      });
    }
  }

  for (const row of resultRows) {
    if (row.publishedAt.getTime() < recentCutoff) continue;
    notifications.push({
      id: `result:${row.examId}`,
      title: "Result published",
      body: `${row.title} - ${formatAmount(row.percent)}% - ${
        row.passed ? "passed" : "not passed"
      }.`,
      type: row.passed ? "success" : "info",
      createdAt: row.publishedAt.toISOString(),
      target: "result",
      targetId: row.examId,
    });
  }

  for (const row of examRows) {
    notifications.push({
      id: `exam:${row.id}`,
      title: "Exam coming up",
      body: `${row.title} (${row.examType}) starts ${formatShortDate(row.startDate)}.`,
      type: "info",
      createdAt: `${row.startDate}T00:00:00.000Z`,
      target: "exams",
      targetId: null,
    });
  }

  for (const row of enrollmentRows) {
    if (row.enrolledAt.getTime() < recentCutoff) continue;
    notifications.push({
      id: `enrollment:${row.classId}`,
      title: "Enrolled in a class",
      body: `You are enrolled in ${row.className}.`,
      type: "info",
      createdAt: row.enrolledAt.toISOString(),
      target: "enrollment",
      targetId: row.classId,
    });
  }

  const absences = attendanceRows.filter((row) => row.status === "absent");
  if (absences.length > 0) {
    const latestDate = absences.reduce(
      (latest, row) => (row.date > latest ? row.date : latest),
      absences[0].date
    );
    notifications.push({
      id: `attendance:${studentId}:${thirtyDaysAgo}`,
      title: "Attendance update",
      body: `${absences.length} absence${absences.length === 1 ? "" : "s"} recorded in the last 30 days.`,
      type: "warning",
      createdAt: `${latestDate}T00:00:00.000Z`,
      target: "attendance",
      targetId: null,
    });
  }

  return notifications
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10);
}
