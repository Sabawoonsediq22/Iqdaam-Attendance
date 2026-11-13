"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useInvalidateExpenseData, type ExpenseWithDetails } from "@/hooks/use-expenses";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import { Loader2, XCircle } from "lucide-react";

interface ExpenseCancelDialogProps {
  expense: ExpenseWithDetails | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Cancels an expense with a required reason. The row is never deleted — it
 * becomes 'cancelled', drops out of all financial totals, and keeps its
 * full history (see spec §5.5).
 */
export function ExpenseCancelDialog({
  expense,
  open,
  onOpenChange,
}: ExpenseCancelDialogProps) {
  const [reason, setReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const invalidateExpenseData = useInvalidateExpenseData();

  useEffect(() => {
    if (open) setReason("");
  }, [open, expense?.id]);

  const handleCancel = async () => {
    if (!expense) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/expenses/${expense.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to cancel expense");

      invalidateExpenseData();
      toast.success(`"${expense.title}" was cancelled (record kept for history)`);
      onOpenChange(false);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setCancelling(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-destructive/10 text-destructive"
            >
              <XCircle className="h-4 w-4" />
            </span>
            <span>Cancel Expense?</span>
          </DialogTitle>
          <DialogDescription>
            The record is kept for financial history but excluded from all
            totals.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <p className="text-sm">
            You are cancelling{" "}
            <span className="font-medium">{expense?.title}</span> for{" "}
            <span className="font-medium">{expense?.amount}؋</span>. This cannot
            be undone from here — a cancelled expense stays visible and can be
            reviewed, but its amount no longer counts toward any totals.
          </p>
          <div className="space-y-2">
            <label
              htmlFor="cancel-reason"
              className="text-sm font-medium leading-none"
            >
              Reason (required)
            </label>
            <Textarea
              id="cancel-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Recorded for the wrong month"
              maxLength={300}
              rows={3}
            />
            <p className="text-xs text-muted-foreground">
              Saved with the record along with who cancelled it and when.
            </p>
          </div>
        </div>

        <DialogFooter className="border-t pt-4">
          <Button
            variant="outline"
            disabled={cancelling}
            onClick={() => onOpenChange(false)}
            className="w-full sm:w-auto"
          >
            Keep Expense
          </Button>
          <Button
            variant="destructive"
            disabled={cancelling || reason.trim().length < 3}
            onClick={handleCancel}
            className="w-full sm:w-auto"
          >
            {cancelling && <Loader2 className="animate-spin" />}
            Cancel Expense
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
