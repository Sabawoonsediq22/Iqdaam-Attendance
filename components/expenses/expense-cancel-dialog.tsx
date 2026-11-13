"use client";

import { useEffect, useState } from "react";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useInvalidateExpenseData, type ExpenseWithDetails } from "@/hooks/use-expenses";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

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
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Cancel Expense?"
      description="The record is kept for financial history but excluded from all totals."
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            disabled={cancelling}
            onClick={() => onOpenChange(false)}
          >
            Keep Expense
          </Button>
          <Button
            variant="destructive"
            disabled={cancelling || reason.trim().length < 3}
            onClick={handleCancel}
          >
            {cancelling && <Loader2 className="animate-spin" />}
            Cancel Expense
          </Button>
        </div>
      }
    >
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
    </ResponsiveDialog>
  );
}
