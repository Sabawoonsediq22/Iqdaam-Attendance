"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, Loader2, User, Wallet } from "lucide-react";
import { toast } from "sonner";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { ReceiptPreview, type ReceiptDetails } from "@/components/ReceiptPreview";
import { cn, formatAFN } from "@/lib/utils";
import { toIsoDate } from "@/lib/dates";
import { humanizeError } from "@/lib/humanizeError";

/** GET /api/fees row shape (dates are ISO strings over the wire). */
type FeeApiRow = {
  id: string;
  studentId: string;
  classId: string;
  feeToBePaid: string;
  feePaid: string | null;
  discount: string | null;
  feeUnpaid: string | null;
  paymentDate: string | null;
  createdAt: string;
  studentName: string;
  fatherName: string;
  className: string;
  teacherName: string;
};

interface CollectPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Skip the student picker and go straight to this student's balances. */
  studentId?: string | null;
  /** When the student owes several classes, prefer this class's fee. */
  classId?: string | null;
  onSuccess?: () => void;
}

/**
 * One payment flow shared by the dashboard, the fees list, student cards and
 * the ⌘K palette. It records a payment against an existing fee row by adding
 * to `feePaid` (the same PUT semantics EditFeeModal uses), then shows the
 * generated receipt.
 */
export function CollectPaymentDialog({
  open,
  onOpenChange,
  studentId,
  classId,
  onSuccess,
}: CollectPaymentDialogProps) {
  const queryClient = useQueryClient();

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    studentId ?? null
  );
  const [selectedFeeId, setSelectedFeeId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  // `null` means "show the fee's stored discount"; any string is a user edit.
  const [discountInput, setDiscountInput] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedReceipt, setSavedReceipt] = useState<ReceiptDetails | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  // Reset the flow each time it is opened (render-time prop sync — no effect).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setSelectedStudentId(studentId ?? null);
      setSelectedFeeId(null);
      setAmount("");
      setDiscountInput(null);
      setPaymentMethod("cash");
      setNotes("");
      setSavedReceipt(null);
      setReceiptOpen(false);
    }
  }

  const { data: fees = [], isLoading } = useQuery<FeeApiRow[]>({
    queryKey: ["/api/fees"],
    queryFn: async () => {
      const res = await fetch("/api/fees");
      if (!res.ok) throw new Error("Failed to fetch fees");
      return res.json();
    },
    enabled: open,
  });

  const debtorFees = useMemo(
    () => fees.filter((fee) => parseFloat(fee.feeUnpaid || "0") > 0.005),
    [fees]
  );

  // Students who still owe something, biggest balance first.
  const studentsWithBalance = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; fatherName: string; total: number }
    >();
    for (const fee of debtorFees) {
      const balance = parseFloat(fee.feeUnpaid || "0");
      const existing = map.get(fee.studentId);
      if (existing) {
        existing.total += balance;
      } else {
        map.set(fee.studentId, {
          id: fee.studentId,
          name: fee.studentName,
          fatherName: fee.fatherName,
          total: balance,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [debtorFees]);

  const studentFees = useMemo(
    () => debtorFees.filter((fee) => fee.studentId === selectedStudentId),
    [debtorFees, selectedStudentId]
  );

  const selectedFee = useMemo(() => {
    if (studentFees.length === 0) return null;
    if (selectedFeeId) {
      const match = studentFees.find((fee) => fee.id === selectedFeeId);
      if (match) return match;
    }
    if (classId) {
      const byClass = studentFees.find((fee) => fee.classId === classId);
      if (byClass) return byClass;
    }
    return studentFees[0];
  }, [studentFees, selectedFeeId, classId]);

  const studentName =
    selectedFee?.studentName ??
    studentsWithBalance.find((student) => student.id === selectedStudentId)
      ?.name;
  const feeToBePaid = selectedFee ? parseFloat(selectedFee.feeToBePaid || "0") : 0;
  const feePaid = selectedFee ? parseFloat(selectedFee.feePaid || "0") : 0;
  // Untouched input falls back to the fee's stored discount.
  const discount = discountInput ?? selectedFee?.discount ?? "";
  const discountValue =
    discount.trim() === "" ? 0 : parseFloat(discount) || 0;
  const payable = Math.max(feeToBePaid - discountValue, 0);
  const balance = Math.max(payable - feePaid, 0);
  const payAmount =
    amount.trim() === "" ? balance : parseFloat(amount) || 0;
  const remaining = Math.max(balance - payAmount, 0);

  const chooseStudent = (id: string) => {
    setSelectedStudentId(id);
    setSelectedFeeId(null);
    setAmount("");
    setDiscountInput(null);
  };

  const resetStudent = () => {
    setSelectedStudentId(null);
    setSelectedFeeId(null);
    setAmount("");
    setDiscountInput(null);
  };

  const handleSubmit = async () => {
    if (!selectedFee) return;

    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      toast.error("Enter a payment amount");
      return;
    }
    if (discountValue < 0) {
      toast.error("Discount cannot be negative");
      return;
    }
    if (discountValue > feeToBePaid + 0.001) {
      toast.error("Discount cannot exceed the fee amount");
      return;
    }
    if (payAmount > balance + 0.001) {
      toast.error("Payment cannot exceed the outstanding balance");
      return;
    }

    setIsSubmitting(true);
    try {
      const newPaid = feePaid + payAmount;
      const res = await fetch(`/api/fees/${selectedFee.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feePaid: newPaid.toFixed(2),
          discount: discountValue.toFixed(2),
          paymentDate: toIsoDate(new Date()),
          paymentMethod,
          notes,
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Failed to record payment");
      }

      const result = (await res.json()) as {
        receipt?: { id: string } | null;
      };

      await queryClient.invalidateQueries({ queryKey: ["/api/fees"] });
      await queryClient.invalidateQueries({
        queryKey: ["/api/financial-summary"],
      });
      await queryClient.invalidateQueries({
        queryKey: ["/api/dashboard/attention"],
      });
      await queryClient.invalidateQueries({ queryKey: ["/api/receipts"] });
      await queryClient.invalidateQueries({
        queryKey: ["/api/notifications"],
      });

      toast.success("Payment recorded");
      onSuccess?.();
      onOpenChange(false);

      if (result.receipt?.id) {
        const receiptRes = await fetch(`/api/receipts/${result.receipt.id}`);
        if (receiptRes.ok) {
          setSavedReceipt((await receiptRes.json()) as ReceiptDetails);
          setReceiptOpen(true);
        }
      }
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const body = !selectedStudentId ? (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Choose a student with an outstanding balance to record a payment.
      </p>
      {isLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : studentsWithBalance.length === 0 ? (
        <div className="rounded-lg border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
          No outstanding balances right now.
        </div>
      ) : (
        <Command className="rounded-lg border">
          <CommandInput placeholder="Search students…" />
          <CommandList className="max-h-72">
            <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
              No matching students with a balance.
            </CommandEmpty>
            <CommandGroup>
              {studentsWithBalance.map((student) => (
                <CommandItem
                  key={student.id}
                  value={`${student.name} ${student.fatherName}`}
                  onSelect={() => chooseStudent(student.id)}
                  className="gap-3 p-3"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <User className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{student.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {student.fatherName}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-destructive">
                    {formatAFN(student.total)}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      )}
    </div>
  ) : isLoading ? (
    <div className="flex justify-center py-8">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  ) : studentFees.length === 0 ? (
    <div className="space-y-4">
      <div className="rounded-lg border bg-muted/30 p-4 text-sm">
        <p className="font-medium">{studentName}</p>
        <p className="text-muted-foreground">
          This student has no outstanding balance.
        </p>
      </div>
      <Button variant="outline" onClick={resetStudent} className="w-full">
        Choose another student
      </Button>
    </div>
  ) : (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-4">
        <div className="flex min-w-0 items-center gap-2">
          <User className="h-4 w-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{studentName}</p>
            <p className="truncate text-xs text-muted-foreground">
              {studentFees.length} outstanding balance
              {studentFees.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={resetStudent}
          disabled={isSubmitting}
        >
          Change
        </Button>
      </div>

      <div className="space-y-2">
        <Label>Fee to collect</Label>
        <div className="space-y-2">
          {studentFees.map((fee) => {
            const active = fee.id === selectedFee?.id;
            return (
              <button
                key={fee.id}
                type="button"
                onClick={() => {
                  setSelectedFeeId(fee.id);
                  setAmount("");
                  setDiscountInput(null);
                }}
                disabled={isSubmitting}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors",
                  active
                    ? "border-primary bg-primary/5"
                    : "hover:bg-muted/50"
                )}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{fee.className}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {fee.teacherName}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold text-destructive">
                  {formatAFN(fee.feeUnpaid)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="collect-amount">Amount</Label>
          <Input
            id="collect-amount"
            type="number"
            step="0.01"
            min="0"
            max={balance}
            value={amount}
            placeholder={balance.toFixed(2)}
            onChange={(event) => setAmount(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="collect-discount">Discount</Label>
          <Input
            id="collect-discount"
            type="number"
            step="0.01"
            min="0"
            max={feeToBePaid}
            value={discount}
            placeholder="0.00"
            onChange={(event) => setDiscountInput(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>Payment method</Label>
          <Select value={paymentMethod} onValueChange={setPaymentMethod}>
            <SelectTrigger>
              <SelectValue placeholder="Select method" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cash">Cash</SelectItem>
              <SelectItem value="card">Card</SelectItem>
              <SelectItem value="online">Online</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="collect-notes">Notes (optional)</Label>
        <Textarea
          id="collect-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Payment notes"
        />
      </div>

      <div className="flex items-center justify-between rounded-lg border bg-muted/30 p-3 text-sm">
        <span className="flex items-center gap-2 text-muted-foreground">
          <Wallet className="h-4 w-4" aria-hidden />
          Balance after payment
        </span>
        <span
          className={cn(
            "font-semibold",
            remaining > 0 ? "text-destructive" : "text-success"
          )}
        >
          {formatAFN(remaining)}
        </span>
      </div>
    </div>
  );

  return (
    <>
      <ResponsiveDialog
        open={open}
        onOpenChange={onOpenChange}
        title={
          <span className="flex items-center gap-2">
            <span
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
            >
              <Banknote className="h-4 w-4" />
            </span>
            <span>Collect payment</span>
          </span>
        }
        description="Record a student fee payment and print the receipt."
        contentClassName="sm:max-w-lg"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={!selectedFee || isSubmitting}
              className="w-full sm:w-auto"
            >
              {isSubmitting && <Loader2 className="animate-spin" />}
              {isSubmitting ? "Recording…" : "Record payment"}
            </Button>
          </>
        }
      >
        {body}
      </ResponsiveDialog>

      <ReceiptPreview
        receipt={savedReceipt}
        open={receiptOpen}
        onOpenChange={(next) => {
          setReceiptOpen(next);
          if (!next) setSavedReceipt(null);
        }}
      />
    </>
  );
}
