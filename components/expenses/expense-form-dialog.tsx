"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { generateReactHelpers } from "@uploadthing/react";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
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
import { ExpenseAttachmentUploader } from "@/components/expenses/expense-attachment-uploader";
import { CategoryManagerDialog } from "@/components/expenses/category-manager-dialog";
import { useExpenseCategories } from "@/hooks/use-expense-categories";
import { useInvalidateExpenseData, type ExpenseWithDetails } from "@/hooks/use-expenses";
import { insertExpenseSchema, PAYMENT_METHODS, type InsertExpense } from "@/lib/schema";
import { todayIsoDate } from "@/lib/dates";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Plus, Wallet } from "lucide-react";

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  bank_transfer: "Bank Transfer",
  card: "Card",
  online: "Online",
  other: "Other",
};

const { useUploadThing } = generateReactHelpers();

interface ExpenseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null/undefined = add mode; an expense = edit mode. */
  expense?: ExpenseWithDetails | null;
}

/**
 * Add/Edit expense form (one component, per spec §8.3). Serves both modes:
 * POST /api/expenses when creating, PATCH /api/expenses/:id when editing.
 * Handles the two-step duplicate guard: on 409 the user can confirm and
 * re-submit with confirmDuplicate — legitimate repeated expenses are
 * never silently blocked.
 */
export function ExpenseFormDialog({
  open,
  onOpenChange,
  expense,
}: ExpenseFormDialogProps) {
  const isEdit = Boolean(expense);
  const invalidateExpenseData = useInvalidateExpenseData();
  const { data: activeCategories = [] } = useExpenseCategories(true);
  // Receipts are only STAGED as File objects here; the actual UploadThing
  // upload + registration happens when the user clicks the record button,
  // so an abandoned form never leaves orphaned uploads behind.
  const [pickedFiles, setPickedFiles] = useState<File[]>([]);
  const [duplicate, setDuplicate] = useState<{
    id: string;
    title: string;
    amount: string;
  } | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const { startUpload, isUploading } = useUploadThing("expenseReceiptUploader");

  const form = useForm<InsertExpense>({
    resolver: zodResolver(insertExpenseSchema),
    defaultValues: {
      title: "",
      amount: "",
      categoryId: "",
      paymentDate: todayIsoDate(),
      paymentMethod: "cash",
      recipient: "",
      notes: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    setDuplicate(null);
    setPickedFiles([]);
    if (expense) {
      form.reset({
        title: expense.title,
        amount: expense.amount,
        categoryId: expense.categoryId,
        paymentDate: expense.paymentDate,
        paymentMethod: expense.paymentMethod,
        recipient: expense.recipient ?? "",
        notes: expense.notes ?? "",
      });
    } else {
      form.reset({
        title: "",
        amount: "",
        categoryId: "",
        paymentDate: todayIsoDate(),
        paymentMethod: "cash",
        recipient: "",
        notes: "",
      });
    }
  }, [expense, form, open]);

  /**
   * Runs after the expense row is saved: uploads the staged receipt files
   * to UploadThing, then registers each one against the expense row. Any
   * failure only warns — the expense itself is already saved.
   */
  const uploadAndRegisterAttachments = async (expenseId: string) => {
    if (pickedFiles.length === 0) return;
    setAttaching(true);
    try {
      const results = await startUpload(pickedFiles);
      if (!results) return;

      let linked = 0;
      for (let i = 0; i < results.length; i++) {
        const result = results[i];
        if ("error" in result || !result.url) {
          console.error("Receipt upload failed:", result);
          continue;
        }
        const res = await fetch(`/api/expenses/${expenseId}/attachments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: result.url,
            name: result.name ?? pickedFiles[i]?.name ?? "attachment",
            size: result.size ?? null,
          }),
        });
        if (!res.ok) {
          const data = await res.json();
          throw new Error(
            data.error ||
              `Failed to attach ${pickedFiles[i]?.name ?? "a receipt"}`
          );
        }
        linked += 1;
      }

      if (linked > 0) {
        setPickedFiles([]);
      }
    } catch (error) {
      toast.error(
        `Expense saved, but a receipt could not be linked: ${humanizeError(error)}`
      );
    } finally {
      setAttaching(false);
    }
  };

  const submit = async (data: InsertExpense) => {
    const payload: Record<string, unknown> = { ...data };
    delete payload.confirmDuplicate;
    if (duplicate) payload.confirmDuplicate = true;

    const response = await fetch(
      isEdit ? `/api/expenses/${expense!.id}` : "/api/expenses",
      {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );

    const result = await response.json();

    if (!response.ok) {
      // Duplicate guard: surface the match and let the user decide.
      if (response.status === 409 && result.duplicate) {
        setDuplicate(result.duplicate);
        return;
      }
      throw new Error(result.error || "Failed to save expense");
    }

    await uploadAndRegisterAttachments(result.id);
    invalidateExpenseData();
    toast.success(isEdit ? "Expense updated" : "Expense recorded");
    form.reset();
    onOpenChange(false);
  };

  const doSubmit = async (data: InsertExpense) => {
    try {
      await submit(data);
    } catch (error) {
      toast.error(humanizeError(error));
    }
  };

  /** Validated submit path used by the primary form button. */
  const onSubmit = form.handleSubmit(doSubmit);

  // Everything that must lock the form: field submission, the receipt
  // upload, and the attachment registration round-trip.
  const busy =
    form.formState.isSubmitting || attaching || isUploading;

  // Keep an inactive-but-current category visible while editing.
  const categoryOptions =
    expense &&
    !activeCategories.some((category) => category.id === expense.categoryId)
      ? [
          ...activeCategories,
          {
            id: expense.category.id,
            name: `${expense.category.name} (inactive)`,
            description: null,
            isActive: false,
            createdAt: "",
            updatedAt: "",
            expenseCount: 0,
          },
        ]
      : activeCategories;

  return (
    <>
      <ResponsiveDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) form.reset();
          onOpenChange(next);
        }}
        title={isEdit ? "Edit Expense" : "Add Expense"}
        description={
          isEdit
            ? "Update this expense record. The change is written to the audit trail."
            : "Record money the center has paid out. You are recorded as the creator."
        }
        contentClassName="sm:max-w-xl"
      >
        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Expense Title</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="e.g. November office rent"
                      maxLength={150}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Amount (؋)</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Enter amount (؋)"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="paymentDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment Date</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        max={todayIsoDate()}
                        {...field}
                        value={field.value || ""}
                        onChange={(e) => field.onChange(e.target.value)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <FormLabel>Category</FormLabel>
                <div className="flex items-center gap-2">
                  <FormField
                    control={form.control}
                    name="categoryId"
                    render={({ field }) => (
                      <FormItem className="flex-1">
                        <FormControl>
                          <Select
                            value={field.value || ""}
                            onValueChange={field.onChange}
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Select category" />
                            </SelectTrigger>
                            <SelectContent>
                              {categoryOptions.map((category) => (
                                <SelectItem key={category.id} value={category.id}>
                                  {category.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Manage categories"
                    title="Manage categories"
                    onClick={() => setCategoriesOpen(true)}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <FormField
                control={form.control}
                name="paymentMethod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Payment Method</FormLabel>
                    <FormControl>
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select method" />
                        </SelectTrigger>
                        <SelectContent>
                          {PAYMENT_METHODS.map((method) => (
                            <SelectItem key={method} value={method}>
                              {PAYMENT_METHOD_LABELS[method] ?? method}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="recipient"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Recipient / Vendor (optional)</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Who was paid?"
                      maxLength={150}
                      {...field}
                      value={field.value || ""}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Notes (optional)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Anything worth remembering about this expense"
                      maxLength={500}
                      {...field}
                      value={field.value || ""}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="space-y-2">
              <FormLabel>Receipt / Document (optional)</FormLabel>
              <ExpenseAttachmentUploader
                files={pickedFiles}
                onAdd={(incoming) =>
                  setPickedFiles((current) => [...current, ...incoming])
                }
                onRemove={(index) =>
                  setPickedFiles((current) =>
                    current.filter((_, i) => i !== index)
                  )
                }
                disabled={busy}
                uploading={busy}
              />
            </div>

            {duplicate && (
              <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
                <div>
                  <p className="font-medium">Possible duplicate</p>
                  <p className="text-muted-foreground">
                    &ldquo;{duplicate.title}&rdquo; for {duplicate.amount}؋ was
                    recorded recently with the same category and payment date.
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              {duplicate ? (
                <Button
                  type="button"
                  onClick={() => doSubmit(form.getValues() as InsertExpense)}
                  disabled={busy}
                >
                  {busy ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Wallet className="h-4 w-4" />
                  )}
                  Record Anyway
                </Button>
              ) : (
                <Button type="submit" disabled={busy}>
                  {busy ? (
                    <Loader2 className="animate-spin" />
                  ) : null}
                  {attaching || isUploading
                    ? pickedFiles.length > 0
                      ? `Uploading ${pickedFiles.length} receipt${pickedFiles.length > 1 ? "s" : ""}...`
                      : "Linking receipts..."
                    : form.formState.isSubmitting
                      ? "Saving..."
                      : isEdit
                        ? "Save Changes"
                        : "Record Expense"}
                </Button>
              )}
            </div>
          </form>
        </Form>
      </ResponsiveDialog>

      <CategoryManagerDialog
        open={categoriesOpen}
        onOpenChange={setCategoriesOpen}
      />
    </>
  );
}
