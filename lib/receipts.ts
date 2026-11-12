import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { receipts } from "@/lib/schema";

export type ReceiptInsert = {
  feeId: string;
  amountPaid: string;
  paymentMethod?: string;
  receivedBy: string;
  notes?: string | null;
  isRefund?: boolean;
  originalReceiptId?: string | null;
};

type DbOrTx = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

function yyyymmdd(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

/** Generate next receipt number for a day: RCT-YYYYMMDD-XXXX */
export async function generateReceiptNumber(tx: DbOrTx, date = new Date()) {
  const day = yyyymmdd(date);
  const prefix = `RCT-${day}-`;
  const rows = await tx
    .select({ receiptNumber: receipts.receiptNumber })
    .from(receipts)
    .where(sql`${receipts.receiptNumber} like ${prefix + "%"}`)
    .orderBy(sql`${receipts.receiptNumber} desc`)
    .limit(1);
  let seq = 1;
  if (rows[0]?.receiptNumber) {
    const tail = rows[0].receiptNumber.slice(prefix.length);
    const n = parseInt(tail, 10);
    if (Number.isFinite(n)) seq = n + 1;
  }
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

export async function createReceiptRecord(tx: DbOrTx, input: ReceiptInsert) {
  const receiptNumber = await generateReceiptNumber(tx);
  const [created] = await tx
    .insert(receipts)
    .values({
      feeId: input.feeId,
      receiptNumber,
      amountPaid: input.amountPaid,
      paymentMethod: input.paymentMethod || "cash",
      receivedBy: input.receivedBy,
      notes: input.notes ?? null,
      isRefund: input.isRefund ?? false,
      originalReceiptId: input.originalReceiptId ?? null,
    })
    .returning();
  return created;
}
