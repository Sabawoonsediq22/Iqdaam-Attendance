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
import { eq, desc } from "drizzle-orm";

/** Adds the printable credential without leaking its ciphertext to clients. */
function withPortalPassword<T extends { portalPasswordEncrypted: string | null }>(
  rows: T[]
) {
  return rows.map(({ portalPasswordEncrypted, ...row }) => ({
    ...row,
    portalPassword: decryptPortalPassword(portalPasswordEncrypted),
  }));
}

export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const feeId = searchParams.get("feeId");
    const studentId = searchParams.get("studentId");

    const baseQuery = db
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
      .orderBy(desc(receipts.createdAt));

    if (feeId) {
      const data = await baseQuery.where(eq(receipts.feeId, feeId));
      return NextResponse.json(withPortalPassword(data));
    }
    if (studentId) {
      const data = await baseQuery.where(eq(fees.studentId, studentId));
      return NextResponse.json(withPortalPassword(data));
    }

    return NextResponse.json({ error: "feeId or studentId is required" }, { status: 400 });
  } catch (error) {
    console.error("Get receipts error:", error);
    return NextResponse.json({ error: "Failed to fetch receipts" }, { status: 500 });
  }
}
