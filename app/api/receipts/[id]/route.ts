import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import {
  receipts,
  fees,
  students,
  classes,
  teachers,
  users,
  programs,
} from "@/lib/schema";
import { decryptPortalPassword } from "@/lib/student-auth";
import { eq } from "drizzle-orm";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  try {
    const session = await auth();
    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const data = await db
      .select({
        id: receipts.id,
        feeId: receipts.feeId,
        receiptNumber: receipts.receiptNumber,
        amountPaid: receipts.amountPaid,
        paymentMethod: receipts.paymentMethod,
        receivedBy: receipts.receivedBy,
        receivedByName: users.name,
        notes: receipts.notes,
        isRefund: receipts.isRefund,
        originalReceiptId: receipts.originalReceiptId,
        printedAt: receipts.printedAt,
        printCount: receipts.printCount,
        createdAt: receipts.createdAt,
        studentId: fees.studentId,
        studentName: students.name,
        fatherName: students.fatherName,
        studentCode: students.studentId,
        studentAvatar: students.avatar,
        studentGender: students.gender,
        portalPasswordEncrypted: students.portalPasswordEncrypted,
        classId: fees.classId,
        className: classes.name,
        programName: programs.name,
        teacherName: teachers.name,
        feeToBePaid: fees.feeToBePaid,
        feePaid: fees.feePaid,
        discount: fees.discount,
        feeUnpaid: fees.feeUnpaid,
        paymentDate: fees.paymentDate,
      })
      .from(receipts)
      .innerJoin(fees, eq(receipts.feeId, fees.id))
      .innerJoin(students, eq(fees.studentId, students.id))
      .innerJoin(classes, eq(fees.classId, classes.id))
      .innerJoin(teachers, eq(classes.teacherId, teachers.id))
      // programId is nullable (legacy classes) — leftJoin keeps their rows.
      .leftJoin(programs, eq(classes.programId, programs.id))
      .innerJoin(users, eq(receipts.receivedBy, users.id))
      .where(eq(receipts.id, id))
      .limit(1);

    if (!data[0]) {
      return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
    }

    // Send the decrypted credential, never the ciphertext, to the receipt UI.
    const { portalPasswordEncrypted, ...receipt } = data[0];
    return NextResponse.json({
      ...receipt,
      portalPassword: decryptPortalPassword(portalPasswordEncrypted),
    });
  } catch (error) {
    console.error("Get receipt error:", error);
    return NextResponse.json({ error: "Failed to fetch receipt" }, { status: 500 });
  }
}
