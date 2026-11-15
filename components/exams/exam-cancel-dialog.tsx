"use client";

import { useEffect, useState } from "react";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useInvalidateExamData } from "@/hooks/use-exams";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import { Loader2, XCircle } from "lucide-react";

interface ExamCancelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  examId: string;
  examTitle: string;
}

/**
 * Cancels an exam with a required reason (the exam is never deleted once it
 * has history — cancellation is the house rule for records in use).
 */
export function ExamCancelDialog({
  open,
  onOpenChange,
  examId,
  examTitle,
}: ExamCancelDialogProps) {
  const [reason, setReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const invalidateExamData = useInvalidateExamData();

  useEffect(() => {
    if (!open) setReason("");
  }, [open]);

  const handleCancel = async () => {
    if (reason.trim().length < 3) return;
    setCancelling(true);
    try {
      const res = await fetch(`/api/exams/${examId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "cancelled", reason: reason.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to cancel exam");
      toast.success("Exam cancelled");
      invalidateExamData();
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
      title="Cancel Exam"
      description={`"${examTitle}" will be marked as cancelled and kept for history. This cannot be undone.`}
      contentClassName="sm:max-w-md"
    >
      <div className="space-y-4">
        <Textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Why is this exam being cancelled?"
          maxLength={300}
          rows={3}
        />
        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
          <Button
            variant="outline"
            disabled={cancelling}
            onClick={() => onOpenChange(false)}
          >
            Keep Exam
          </Button>
          <Button
            variant="destructive"
            disabled={cancelling || reason.trim().length < 3}
            onClick={handleCancel}
          >
            {cancelling ? (
              <Loader2 className="animate-spin" />
            ) : (
              <XCircle className="h-4 w-4" />
            )}
            Cancel Exam
          </Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
}
