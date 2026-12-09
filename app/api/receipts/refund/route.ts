import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";
import { db } from "@/lib/db";
import { fees, receipts } from "@/lib/schema";
import { eq } from "drizzle-orm";
import { createReceiptRecord } from "@/lib/receipts";
import { sendStudentPush } from "@/lib/push-notifications";

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }
    const body = await request.json();
    const { receiptId, amount, notes } = body as { receiptId?: string; amount?: string | number; notes?: string };
    if (!receiptId) {
      return NextResponse.json({ error: "receiptId is required" }, { status: 400 });
    }
    const refundAmount = typeof amount === "number" ? amount : parseFloat(String(amount || "0"));
    if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
      return NextResponse.json({ error: "Valid refund amount is required" }, { status: 400 });
    }

    const [original] = await db.select().from(receipts).where(eq(receipts.id, receiptId)).limit(1);
    if (!original) {
      return NextResponse.json({ error: "Receipt not found" }, { status: 404 });
    }
    if (parseFloat(original.amountPaid) < refundAmount) {
      return NextResponse.json({ error: "Refund cannot exceed original payment" }, { status: 400 });
    }

    const result = await db.transaction(async (tx) => {
      const [fee] = await tx.select().from(fees).where(eq(fees.id, original.feeId)).limit(1);
      if (!fee) throw new Error("Fee not found");
      const newPaid = Math.max(parseFloat(fee.feePaid || "0") - refundAmount, 0);
      const payable = Math.max(parseFloat(fee.feeToBePaid) - parseFloat(fee.discount || "0"), 0);
      const newUnpaid = Math.max(payable - newPaid, 0);
      await tx.update(fees).set({
        feePaid: newPaid.toFixed(2),
        feeUnpaid: newUnpaid.toFixed(2),
      }).where(eq(fees.id, fee.id));

      const refundReceipt = await createReceiptRecord(tx, {
        feeId: original.feeId,
        amountPaid: (-refundAmount).toFixed(2),
        paymentMethod: original.paymentMethod,
        receivedBy: session.user!.id,
        notes: notes ?? `Refund for ${original.receiptNumber}`,
        isRefund: true,
        originalReceiptId: original.id,
      });
      return refundReceipt;
    });

    const [feeRow] = await db
      .select({ studentId: fees.studentId })
      .from(fees)
      .where(eq(fees.id, original.feeId))
      .limit(1);

    if (feeRow) {
      await sendStudentPush({
        studentId: feeRow.studentId,
        title: "Refund processed",
        body: `A refund of ${refundAmount.toFixed(2)} was processed on your account.`,
        target: "fees",
      });
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("Refund receipt error:", error);
    return NextResponse.json({ error: "Failed to create refund receipt" }, { status: 500 });
  }
}
