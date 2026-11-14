"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { DetailRow } from "@/components/detail-row";
import type { ExpenseWithDetails } from "@/hooks/use-expenses";
import { cn, formatAFN } from "@/lib/utils";
import { formatIsoDate } from "@/lib/dates";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import {
  Building2,
  CalendarDays,
  Coins,
  CreditCard,
  FileText,
  Landmark,
  Pencil,
  Receipt,
  StickyNote,
  Trash2,
  User,
  XCircle,
} from "lucide-react";

export interface ExpenseAttachmentRow {
  id: string;
  url: string;
  name: string;
  size: number | null;
  uploadedBy: string;
  uploadedByName?: string;
  createdAt: string;
}

export interface ExpenseAuditRow {
  id: string;
  action: string;
  changedBy: string;
  changedByName: string;
  changedAt: string;
  before: Record<string, string | null> | null;
  after: Record<string, string | null> | null;
  note: string | null;
}

export type ExpenseDetail = ExpenseWithDetails & {
  attachments: ExpenseAttachmentRow[];
  auditTrail: ExpenseAuditRow[];
};

interface ExpenseDetailDialogProps {
  expenseId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opens the edit form for this expense (parent owns the form dialog). */
  onEdit: (expense: ExpenseDetail) => void;
  /** Opens the cancel dialog (parent owns it). */
  onCancel: (expense: ExpenseDetail) => void;
}

const METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  bank_transfer: "Bank Transfer",
  card: "Card",
  online: "Online",
  other: "Other",
};

const FIELD_LABELS: Record<string, string> = {
  title: "Title",
  amount: "Amount",
  categoryId: "Category",
  paymentDate: "Payment Date",
  paymentMethod: "Method",
  recipient: "Recipient",
  notes: "Notes",
  status: "Status",
};

/** One human-readable line describing what an audit entry changed. */
function describeAuditChange(audit: ExpenseAuditRow): string {
  if (audit.action === "created") return "Expense recorded";
  if (audit.action === "cancelled") return "Expense cancelled";

  const after = audit.after ?? {};
  const before = audit.before ?? {};
  return (
    Object.keys(after)
      .map((key) => {
        const label = FIELD_LABELS[key] ?? key;
        // Category ids are opaque; a rename/diff is meaningless to show.
        if (key === "categoryId") return `${label} changed`;
        const from = before[key];
        const to = after[key];
        return `${label}: ${from ? `"${from}"` : "—"} → ${to ? `"${to}"` : "—"}`;
      })
      .join(" · ") || "No field changes"
  );
}

/** One muted placeholder bar. */
function Skeleton({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded bg-muted", className)} />;
}

/**
 * Skeleton mirroring this dialog's real layout — title + status badge row,
 * the icon-tile info card (DetailRow-shaped), then the attachments and
 * history sections — following the loader.tsx convention that a loading
 * state is a preview of what appears. Kept local because only this dialog
 * renders this exact shape.
 */
function ExpenseDetailSkeleton() {
  return (
    <div className="space-y-5 select-none" aria-hidden>
      {/* Title + status badge */}
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-5 w-44" />
        <Skeleton className="h-5 w-20 shrink-0 rounded-full" />
      </div>

      {/* Info card: icon tile + label + value, like the DetailRow rows */}
      <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-start gap-3">
            <Skeleton className="h-8 w-8 shrink-0 rounded-md" />
            <div className="min-w-0 flex-1 space-y-1.5 py-0.5">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          </div>
        ))}
      </div>

      {/* Attachments + History section headings and rows */}
      {[2, 2].map((rows, section) => (
        <div key={section} className="space-y-2">
          <Skeleton className="h-4 w-24" />
          {Array.from({ length: rows }).map((_, row) => (
            <Skeleton key={row} className="h-9 w-full" />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Full expense record: every field, the attachments (viewable + detachable),
 * and the complete audit trail (who changed what, when). Cancelled expenses
 * show their reason and are frozen — the actions reflect that.
 */
export function ExpenseDetailDialog({
  expenseId,
  open,
  onOpenChange,
  onEdit,
  onCancel,
}: ExpenseDetailDialogProps) {
  const queryClient = useQueryClient();

  const {
    data: expense,
    isLoading,
    error,
  } = useQuery<ExpenseDetail>({
    queryKey: ["expense-detail", expenseId],
    enabled: open && Boolean(expenseId),
    queryFn: async () => {
      const res = await fetch(`/api/expenses/${expenseId}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to fetch expense");
      return data;
    },
  });

  const removeAttachment = async (attachmentId: string) => {
    try {
      const res = await fetch(
        `/api/expenses/${expenseId}/attachments?attachmentId=${attachmentId}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to remove attachment");
      }
      toast.success("Attachment removed");
      queryClient.invalidateQueries({
        queryKey: ["expense-detail", expenseId],
      });
      queryClient.invalidateQueries({ queryKey: ["/api/expenses"] });
    } catch (err) {
      toast.error(humanizeError(err));
    }
  };

  const isCancelled = expense?.status === "cancelled";

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Expense Details"
      description={isCancelled ? "This expense was cancelled — kept for history." : undefined}
      contentClassName="sm:max-w-xl"
      footer={
        expense && (
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            {!isCancelled && (
              <>
                <Button variant="outline" onClick={() => onEdit(expense)}>
                  <Pencil className="h-4 w-4" />
                  Edit
                </Button>
                <Button variant="destructive" onClick={() => onCancel(expense)}>
                  <XCircle className="h-4 w-4" />
                  Cancel Expense
                </Button>
              </>
            )}
          </div>
        )
      }
    >
      {isLoading ? (
        <ExpenseDetailSkeleton />
      ) : error ? (
        <EmptyState
          icon={FileText}
          title="Could not load expense"
          description={humanizeError(error)}
        />
      ) : expense ? (
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="min-w-0 truncate text-base font-semibold">
              {expense.title}
            </h3>
            <Badge
              variant={isCancelled ? "destructive" : "success"}
              className="shrink-0"
            >
              {isCancelled ? "Cancelled" : "Recorded"}
            </Badge>
          </div>

          <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
            <DetailRow icon={Coins} label="Amount">
              {formatAFN(expense.amount)}
            </DetailRow>
            <DetailRow icon={Building2} label="Category">
              {expense.category?.name}
            </DetailRow>
            <DetailRow icon={CalendarDays} label="Payment Date">
              {formatIsoDate(expense.paymentDate)}
            </DetailRow>
            <DetailRow icon={CreditCard} label="Payment Method">
              {METHOD_LABELS[expense.paymentMethod] ?? expense.paymentMethod}
            </DetailRow>
            {expense.recipient && (
              <DetailRow icon={Landmark} label="Recipient">
                {expense.recipient}
              </DetailRow>
            )}
            {expense.notes && (
              <DetailRow icon={StickyNote} label="Notes">
                {expense.notes}
              </DetailRow>
            )}
            <DetailRow icon={User} label="Recorded By">
              {expense.recordedByName} · {formatIsoDate(expense.createdAt.slice(0, 10))}
            </DetailRow>
            {isCancelled && (
              <DetailRow icon={XCircle} label="Cancelled">
                {expense.cancelledByName ?? "Unknown"} ·{" "}
                {expense.cancelledAt
                  ? formatIsoDate(expense.cancelledAt.slice(0, 10))
                  : ""}{" "}
                — {expense.cancelReason}
              </DetailRow>
            )}
          </div>

          {/* Attachments */}
          <div className="space-y-2">
            <h4 className="text-sm font-medium">Attachments</h4>
            {expense.attachments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No attachments.</p>
            ) : (
              <ul className="space-y-1.5">
                {expense.attachments.map((attachment) => (
                  <li
                    key={attachment.id}
                    className="flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-sm"
                  >
                    <a
                      href={attachment.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-w-0 items-center gap-2 rounded-sm outline-none transition-colors hover:text-primary focus-visible:underline"
                    >
                      <Receipt className="h-4 w-4 shrink-0 text-muted-foreground" />
                      <span className="truncate">{attachment.name}</span>
                      {attachment.size != null && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {Math.round(attachment.size / 1024)} KB
                        </span>
                      )}
                    </a>
                    {!isCancelled && (
                      <button
                        type="button"
                        aria-label={`Remove ${attachment.name}`}
                        onClick={() => removeAttachment(attachment.id)}
                        className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-muted-foreground/10 hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Audit trail */}
          <div className="space-y-2">
            <h4 className="text-sm font-medium">History</h4>
            {expense.auditTrail.length === 0 ? (
              <p className="text-sm text-muted-foreground">No history yet.</p>
            ) : (
              <ol className="space-y-2">
                {expense.auditTrail.map((audit) => (
                  <li
                    key={audit.id}
                    className="rounded-md border bg-muted/30 px-3 py-2 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant={
                          audit.action === "cancelled"
                            ? "destructive"
                            : audit.action === "updated"
                              ? "info"
                              : "secondary"
                        }
                      >
                        {audit.action}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatIsoDate(audit.changedAt.slice(0, 10))}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      By {audit.changedByName}
                      {audit.note ? ` · ${audit.note}` : ""}
                    </p>
                    <p className="mt-0.5">{describeAuditChange(audit)}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      ) : null}
    </ResponsiveDialog>
  );
}
