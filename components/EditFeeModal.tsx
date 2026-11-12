"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { updateFeeSchema } from "@/lib/schema";
import { toast } from "sonner";
import type { UpdateFee } from "@/lib/schema";
import { useQueryClient } from "@tanstack/react-query";
import { humanizeError } from "@/lib/humanizeError";
import { DollarSign, GraduationCap, Loader2, Printer, User } from "lucide-react";
import { ReceiptPreview, type ReceiptDetails } from "@/components/ReceiptPreview";

type FeeWithDetails = {
  id: string;
  studentId: string;
  classId: string;
  feeToBePaid: string;
  feePaid: string | null;
  discount: string | null;
  feeUnpaid: string | null;
  paymentDate: Date | null;
  createdAt: Date;
  studentName: string;
  fatherName: string;
  className: string;
  teacherName: string;
};

interface EditFeeModalProps {
  fee: FeeWithDetails | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (receipt?: unknown) => void;
}

export default function EditFeeModal({
  fee,
  isOpen,
  onClose,
  onSuccess,
}: EditFeeModalProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [notes, setNotes] = useState("");
  const [savedReceipt, setSavedReceipt] = useState<ReceiptDetails | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const queryClient = useQueryClient();

  const form = useForm<UpdateFee>({
    resolver: zodResolver(updateFeeSchema),
    defaultValues: {
      feePaid: "",
      discount: "",
      paymentDate: "",
    },
  });

  // Update form when fee changes
  useEffect(() => {
    if (fee) {
      form.reset({
        feePaid: fee.feePaid || "",
        discount: fee.discount || "",
        paymentDate: fee.paymentDate
          ? fee.paymentDate.toISOString().split("T")[0]
          : "",
      });
      setPaymentMethod("cash");
      setNotes("");
      setSavedReceipt(null);
    }
  }, [fee, form, isOpen]);

  const watchedFeePaid = form.watch("feePaid");
  const watchedDiscount = form.watch("discount");
  const payableAmount = Math.max(
    parseFloat(fee?.feeToBePaid || "0") - parseFloat(watchedDiscount || "0"),
    0
  );
  const calculatedUnpaid = Math.max(
    payableAmount - parseFloat(watchedFeePaid || "0"),
    0
  );

  const onSubmit = async (data: UpdateFee) => {
    if (!fee) return;

    setIsSubmitting(true);
    try {
      const response = await fetch(`/api/fees/${fee.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...data, paymentMethod, notes }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update fee");
      }

      const result = await response.json();
      await queryClient.invalidateQueries({ queryKey: ["/api/fees"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/receipts"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });

      toast.success("Fee updated successfully");

      if (result?.receipt) {
        // fetch full receipt details for preview
        const r = await fetch(`/api/receipts/${result.receipt.id}`);
        if (r.ok) {
          setSavedReceipt(await r.json());
          setReceiptOpen(true); // auto-open preview
        } else {
          setSavedReceipt(null);
        }
      } else {
        setSavedReceipt(null);
      }

      onSuccess(result?.receipt);
      if (!result?.receipt) {
        onClose();
      }
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  // The parent clears `fee` right after a successful payment that generated a
  // receipt (it also closes this modal), so the just-opened receipt preview
  // would otherwise be unmounted before it ever shows. When the fee is gone,
  // keep rendering only the preview; everything else needs a fee to exist.
  const receiptPreview = (
    <ReceiptPreview
      receipt={savedReceipt}
      open={receiptOpen}
      onOpenChange={(open) => {
        setReceiptOpen(open);
        // Once the auto-opened preview is printed or dismissed and the edit
        // form is already closed, drop the receipt so this component
        // unmounts cleanly. When the form is still open, keep it available
        // behind the "View Receipt" button.
        if (!open && !isOpen) setSavedReceipt(null);
      }}
    />
  );

  if (!fee) {
    return savedReceipt ? receiptPreview : null;
  }

  return (
    <>
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      {/* Edit form dialog: standard width scale (sm:max-w-lg) */}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
            >
              <DollarSign className="h-4 w-4" />
            </span>
            <span>Edit Fee Payment</span>
          </DialogTitle>
          <DialogDescription>
            Update the amounts and payment date for this fee record.
          </DialogDescription>
        </DialogHeader>

        {/* Fee summary */}
        <div className="space-y-2 rounded-lg border bg-muted/30 p-4">
          <div className="flex items-center gap-2">
            <User className="h-4 w-4 shrink-0 text-muted-foreground" />
            <h4 className="text-sm font-medium text-foreground">
              {fee.studentName}
            </h4>
          </div>
          <div className="flex items-center gap-2">
            <GraduationCap className="h-4 w-4 shrink-0 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Class: {fee.className} | Program | Teacher: {fee.teacherName}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <DollarSign className="h-4 w-4 shrink-0 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              Class Fee: {parseFloat(fee.feeToBePaid).toLocaleString()}؋
            </p>
          </div>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
          <div className="space-y-4 border bg-muted/30 p-4 rounded shadow">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border bg-background p-3">
                <p className="text-xs text-muted-foreground">Class Fee</p>
                <p className="text-sm font-medium">
                  {parseFloat(fee.feeToBePaid).toLocaleString()}؋
                </p>
              </div>
              <div className="rounded-md border bg-background p-3">
                <p className="text-xs text-muted-foreground">Amount Unpaid</p>
                <p className="text-sm font-medium text-destructive">
                  {calculatedUnpaid.toLocaleString(undefined, {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  })}؋
                </p>
              </div>
            </div>
            <FormField
              control={form.control}
              name="discount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Discount</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Enter discount (؋)"
                      {...field}
                      value={field.value || ""}
                      onChange={(e) => field.onChange(e.target.value)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="feePaid"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Amount Paid</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Enter amount paid (؋)"
                      {...field}
                      value={field.value || ""}
                      onChange={(e) => field.onChange(e.target.value)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
              control={form.control}
              name="paymentDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Payment Date</FormLabel>
                  <FormControl>
                    <Input
                      type="date"
                      {...field}
                      value={field.value || ""}
                      onChange={(e) => field.onChange(e.target.value)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
              <div className="space-y-2">
                <FormLabel>Payment Method</FormLabel>
                <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                  <SelectTrigger><SelectValue placeholder="Select method" /></SelectTrigger>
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
              <FormLabel>Notes (optional)</FormLabel>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Payment notes" />
            </div>
            {savedReceipt && (
              <div className="rounded-md border border-green-500/30 bg-green-500/10 p-3 text-sm">
                Payment recorded. Receipt <strong>{savedReceipt.receiptNumber}</strong> generated.
              </div>
            )}
          </div>
            <DialogFooter className="border-t pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={isSubmitting}
                className="w-full sm:w-auto"
              >
                Close
              </Button>
              {savedReceipt ? (
                <Button type="button" onClick={() => setReceiptOpen(true)} className="w-full sm:w-auto">
                  <Printer className="h-4 w-4" /> View Receipt
                </Button>
              ) : (
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto"
                >
                  {isSubmitting && <Loader2 className="animate-spin" />}
                  {isSubmitting ? "Updating..." : "Update Fee"}
                </Button>
              )}
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
    {receiptPreview}
    </>
  );
}
