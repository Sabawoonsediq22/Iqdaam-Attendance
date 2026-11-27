"use client";

import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatAFN,
  formatReceiptDate,
  getInitials,
  getStudentAvatarSrc,
} from "@/lib/utils";
import { Printer } from "lucide-react";

export type ReceiptDetails = {
  id: string;
  receiptNumber: string;
  amountPaid: string;
  paymentMethod?: string | null;
  receivedByName?: string | null;
  notes?: string | null;
  isRefund?: boolean;
  createdAt: string | Date;
  printedAt?: string | Date | null;
  printCount?: number;
  studentName: string;
  fatherName?: string | null;
  studentCode?: string | null;
  portalPassword?: string | null;
  studentAvatar?: string | null;
  studentGender?: string | null;
  className: string;
  programName?: string | null;
  teacherName: string;
  feeToBePaid: string;
  feePaid: string | null;
  discount: string | null;
  feeUnpaid: string | null;
  paymentDate?: string | Date | null;
};

/** The 80mm thermal receipt itself — shared by the on-screen dialog and the
 *  print-only portal copy, so what you see is exactly what prints. */
function ReceiptPaper({ receipt }: { receipt: ReceiptDetails }) {
  const paid = parseFloat(receipt.feePaid || "0");
  const total = parseFloat(receipt.feeToBePaid || "0");
  const discount = parseFloat(receipt.discount || "0");
  const payable = Math.max(total - discount, 0);
  const unpaid = parseFloat(receipt.feeUnpaid || "0");
  const thisPayment = parseFloat(receipt.amountPaid || "0");

  return (
    <div className="mx-auto w-full max-w-[320px] rounded border bg-white p-4 text-black font-mono text-[12px] leading-snug">
      <div className="text-center">
        <div className="text-sm font-bold">IQDAAM EDUCATIONAL CENTER</div>
        {/* <div className="text-[10px]">Kabul, Afghanistan</div> */}
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      <div className="flex items-center gap-2">
        {/* Student photo — square ID-style shot on the left of the heading,
            mirroring the profile page avatar (upload or the gender-based
            default), with the initials fallback if neither loads. */}
        <Avatar className="h-12 w-12 rounded-md border border-black">
          <AvatarImage
            src={getStudentAvatarSrc(
              receipt.studentAvatar ?? null,
              receipt.studentGender
            )}
            alt={receipt.studentName}
          />
          <AvatarFallback className="bg-black/5 text-black font-bold">
            {getInitials(receipt.studentName)}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 text-center">
          <div className="font-bold">FEE RECEIPT</div>
          <div className="text-[11px]">{receipt.receiptNumber}</div>
        </div>
        {/* Invisible spacer matching the avatar so the heading stays centered */}
        <div className="h-12 w-12 shrink-0" aria-hidden />
      </div>
      <div className="my-2 border-t border-dashed border-black" />

      <div className="space-y-0.5">
        <div className="flex justify-between gap-2"><span>Date:</span><span>{formatReceiptDate(receipt.createdAt)}</span></div>
        {receipt.studentCode && <div>Student ID: {receipt.studentCode}</div>}
        {receipt.portalPassword && (
          <div>Password: {receipt.portalPassword}
          </div>
        )}
        <div>Student Name: {receipt.studentName}</div>
        {receipt.fatherName && <div>Father&apos;s Name: {receipt.fatherName}</div>}
        <div>Class: {receipt.className}</div>
        {receipt.programName && <div>Program: {receipt.programName}</div>}
        <div>Teacher: {receipt.teacherName}</div>
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      <div className="space-y-0.5">
        <div className="flex justify-between"><span>Fee Amount:</span><span>{formatAFN(total)}</span></div>
        <div className="flex justify-between"><span>Discount:</span><span>{formatAFN(discount)}</span></div>
        <div className="flex justify-between"><span>Payable:</span><span>{formatAFN(payable)}</span></div>
        <div className="flex justify-between font-semibold"><span>{receipt.isRefund ? "Refunded:" : "Amount Paid:"}</span><span>{formatAFN(Math.abs(thisPayment))}</span></div>
        <div className="flex justify-between"><span>Total Paid:</span><span>{formatAFN(paid)}</span></div>
      </div>
      <div className="my-2 border-t border-black" />
      <div className="flex justify-between font-bold"><span>REMAINING:</span><span>{formatAFN(unpaid)}</span></div>
      <div className="my-2 border-t border-dashed border-black" />
      <div className="space-y-0.5">
        {/* <div>Method: {(receipt.paymentMethod || "cash").toUpperCase()}</div> */}
        {receipt.receivedByName && <div>Received By: {receipt.receivedByName}</div>}
        {receipt.notes && <div>Notes: {receipt.notes}</div>}
      </div>
      <div className="mt-4 text-center">
        <div className="mx-auto mt-6 w-40 border-t border-black" />
        {/* <div className="text-[10px]">Authorized Signature</div> */}
        <div className="mt-2 text-[10px]">Thank you for your payment!</div>
      </div>
    </div>
  );
}

export function ReceiptPreview({
  receipt,
  open,
  onOpenChange,
  onPrinted,
}: {
  receipt: ReceiptDetails | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPrinted?: () => void;
}) {
  if (!receipt) return null;

  const handlePrint = async () => {
    try {
      await fetch(`/api/receipts/${receipt.id}/print`, { method: "POST" });
      onPrinted?.();
    } catch {
      // ignore tracking failure, still allow printing
    }
    window.print();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Receipt Preview</DialogTitle>
            <DialogDescription>
              Review and print this thermal receipt (80mm).
            </DialogDescription>
          </DialogHeader>

          <ReceiptPaper receipt={receipt} />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
            <Button onClick={handlePrint}><Printer className="h-4 w-4" /> Print</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Print copy: portaled straight into <body> while the preview is open,
          bypassing every bit of dialog chrome (fixed positioning, centering
          transform, max-height scroll clipping) that broke window.print().
          Hidden on screen via CSS, shown by the @media print rules. */}
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="receipt-print-root">
            <ReceiptPaper receipt={receipt} />
          </div>,
          document.body
        )}
    </>
  );
}
