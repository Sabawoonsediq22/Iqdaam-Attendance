import { NextResponse } from "next/server";
import { and, asc, desc, eq, gte, isNull, lte, ne, or, sql } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  attendance,
  classes,
  exams,
  fees,
  studentClasses,
  students,
  teachers,
} from "@/lib/schema";
import { todayIsoDate, toIsoDate } from "@/lib/dates";

/**
 * GET /api/dashboard/attention
 *
 * Backs the dashboard's "Needs attention today" card. Returns only the few
 * pieces of data that card acts on, so the dashboard never has to load every
 * fee/exam row just to show three counts:
 *
 * - classesNotMarked: active classes with enrolled students and no attendance
 *   recorded for today.
 * - overdueFees: students with an outstanding balance (fee_unpaid > 0), plus
 *   the all-time receivable total.
 * - examsThisWeek: non-cancelled exams starting in the next seven days.
 *
 * Admin only — teachers are redirected away from the dashboard.
 */
export async function GET() {
  try {
    const session = await auth();
    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const today = todayIsoDate();
    const weekEndDate = new Date();
    weekEndDate.setDate(weekEndDate.getDate() + 7);
    const weekEnd = toIsoDate(weekEndDate);

    const [classesNotMarked, overdueRows, overdueTotalRows, examsThisWeek] =
      await Promise.all([
        db
          .select({
            id: classes.id,
            name: classes.name,
            time: classes.time,
            endTime: classes.endTime,
            teacher: teachers.name,
          })
          .from(classes)
          .innerJoin(teachers, eq(classes.teacherId, teachers.id))
          .where(
            and(
              lte(classes.startDate, today),
              or(isNull(classes.endDate), gte(classes.endDate, today)),
              // A class with nobody enrolled needs no sheet.
              sql`exists (select 1 from ${studentClasses} where ${studentClasses.classId} = ${classes.id})`,
              // No attendance row for this class today.
              sql`not exists (select 1 from ${attendance} where ${attendance.classId} = ${classes.id} and ${attendance.date} = ${today})`
            )
          )
          .orderBy(asc(classes.time)),

        db
          .select({
            studentId: students.id,
            name: students.name,
            fatherName: students.fatherName,
            amount: sql<string>`sum(${fees.feeUnpaid})`,
            feeCount: sql<number>`count(*)::int`,
          })
          .from(fees)
          .innerJoin(students, eq(fees.studentId, students.id))
          .where(sql`${fees.feeUnpaid} > 0`)
          .groupBy(students.id, students.name, students.fatherName)
          .orderBy(desc(sql`sum(${fees.feeUnpaid})`)),

        db
          .select({
            total: sql<string>`coalesce(sum(${fees.feeUnpaid}), 0)`,
          })
          .from(fees),

        db
          .select({
            id: exams.id,
            title: exams.title,
            startDate: exams.startDate,
            endDate: exams.endDate,
            status: exams.status,
          })
          .from(exams)
          .where(
            and(
              gte(exams.startDate, today),
              lte(exams.startDate, weekEnd),
              ne(exams.status, "cancelled")
            )
          )
          .orderBy(asc(exams.startDate)),
      ]);

    return NextResponse.json({
      classesNotMarked,
      overdueFees: {
        studentCount: overdueRows.length,
        total: overdueTotalRows[0]?.total ?? "0.00",
        students: overdueRows.slice(0, 5),
      },
      examsThisWeek,
    });
  } catch (error) {
    console.error("Dashboard attention error:", error);
    return NextResponse.json(
      { error: "Failed to fetch attention data" },
      { status: 500 }
    );
  }
}
