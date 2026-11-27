import { NextRequest, NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { classes, fees } from "@/lib/schema";
import { getRequestStudent } from "@/lib/student-auth";

/** GET /api/student/fees — only the signed-in student's fee records. */
export async function GET(request: NextRequest) {
  try {
    const student = await getRequestStudent(request);
    if (!student) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rows = await db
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
      .where(eq(fees.studentId, student.id))
      .orderBy(desc(fees.createdAt));

    return NextResponse.json(rows);
  } catch {
    return NextResponse.json({ error: "Failed to load fees" }, { status: 500 });
  }
}
