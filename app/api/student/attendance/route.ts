import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/lib/db";
import { attendance, classes } from "@/lib/schema";
import { getRequestStudent } from "@/lib/student-auth";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** GET /api/student/attendance — only the signed-in student's records. */
export async function GET(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    // Invalid date filters are ignored rather than turning into bad SQL.
    const conditions = [eq(attendance.studentId, student.id)];
    if (from && ISO_DATE.test(from)) conditions.push(gte(attendance.date, from));
    if (to && ISO_DATE.test(to)) conditions.push(lte(attendance.date, to));

    const rows = await db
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

    return NextResponse.json(rows);
  } catch {
    return NextResponse.json(
      { error: "Failed to load attendance" },
      { status: 500 }
    );
  }
}
