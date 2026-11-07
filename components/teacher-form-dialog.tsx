"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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
import { Textarea } from "@/components/ui/textarea";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertTeacherSchema, teacherContractIssue } from "@/lib/schema";
import type { InsertTeacher } from "@/lib/schema";
import { todayIsoDate } from "@/lib/dates";
import { deleteAvatarByUrl, uploadAvatarFile } from "@/lib/avatars";
import ImageUploader from "@/components/ImageUploader";
import { useTeachers, type TeacherWithCount } from "@/hooks/use-teachers";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import { GraduationCap, Loader2 } from "lucide-react";

/**
 * Create/edit dialog for a teacher. Shared by the teachers grid and the
 * teacher profile page so both always expose the same fields (name, photo,
 * contact, employment dates, notes) and the same validation.
 *
 * The photo is picked/cropped here but only uploaded on save, so closing the
 * dialog never leaves an orphan file on UploadThing.
 */
export function TeacherFormDialog({
  teacher,
  trigger,
  open: controlledOpen,
  onOpenChange,
}: {
  teacher?: TeacherWithCount;
  trigger?: React.ReactNode;
  /** Controlled mode: pass open/onOpenChange (used by the card/profile action). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const isEdit = Boolean(teacher);
  const [internalOpen, setInternalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Photo picked in this session: `touched` distinguishes "no change" from
  // "removed the photo" (file === null) and "replaced it" (file set).
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarTouched, setAvatarTouched] = useState(false);
  const queryClient = useQueryClient();
  // Cached roster used for the duplicate name/email checks on submit.
  const { data: teachers = [], isLoading: rosterLoading } = useTeachers();

  const open = controlledOpen ?? internalOpen;
  const setOpen = (value: boolean) => {
    onOpenChange?.(value);
    if (controlledOpen === undefined) setInternalOpen(value);
  };

  // A photo picked in one session must never leak into the next one (the
  // dialog component itself stays mounted between opens).
  useEffect(() => {
    if (open) return;
    setAvatarFile(null);
    setAvatarTouched(false);
  }, [open]);

  const form = useForm<InsertTeacher>({
    resolver: zodResolver(insertTeacherSchema),
    defaultValues: isEdit
      ? {
          name: teacher!.name,
          specialization: teacher!.specialization ?? "",
          phone: teacher!.phone ?? "",
          email: teacher!.email ?? "",
          notes: teacher!.notes ?? "",
          joiningDate: teacher!.joiningDate ?? null,
          experience: teacher!.experience ?? null,
          contractExpiryDate: teacher!.contractExpiryDate ?? null,
          isActive: teacher!.isActive,
        }
      : {
          name: "",
          specialization: "",
          phone: "",
          email: "",
          notes: "",
          joiningDate: null,
          experience: null,
          contractExpiryDate: null,
        },
  });

  const onSubmit = async (data: InsertTeacher) => {
    // Cross-field rule the schema cannot express on its own (it stays a
    // plain object for the API's .partial()); surface it on the field.
    const contractIssue = teacherContractIssue(
      data.joiningDate,
      data.contractExpiryDate
    );
    if (contractIssue) {
      form.setError("contractExpiryDate", {
        type: "manual",
        message: contractIssue,
      });
      return;
    }

    // Duplicate name/email are unique at the DB level; checking them here
    // turns a would-be 409 toast into a field-level error (the roster is
    // already cached — no extra request). Skipped while it is still loading;
    // the API answers those cases too.
    if (!rosterLoading) {
      const myId = teacher?.id;
      const nameClash = teachers.find(
        (item) =>
          item.id !== myId &&
          item.name.trim().toLowerCase() === data.name.trim().toLowerCase()
      );
      if (nameClash) {
        form.setError("name", {
          type: "manual",
          message: `A teacher named "${nameClash.name}" already exists`,
        });
        return;
      }

      const email = (data.email ?? "").trim().toLowerCase();
      if (email) {
        const emailClash = teachers.find(
          (item) =>
            item.id !== myId &&
            (item.email ?? "").trim().toLowerCase() === email
        );
        if (emailClash) {
          form.setError("email", {
            type: "manual",
            message: `This email is already used by "${emailClash.name}"`,
          });
          return;
        }
      }
    }

    setIsSubmitting(true);
    try {
      let avatarUrl: string | null = null;
      if (avatarTouched && avatarFile) {
        avatarUrl = await uploadAvatarFile(avatarFile);
      }

      const payload: Record<string, unknown> = { ...data };
      // Only send the photo when it changed (edit) or on create.
      if (avatarTouched || !isEdit) payload.avatar = avatarUrl;

      const response = await fetch(
        isEdit ? `/api/teachers/${teacher!.id}` : "/api/teachers",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        // ApiError keeps the server's own wording for the toast — generic
        // fallbacks (and class-specific copy) would hide the real reason.
        throw new ApiError(body?.error || "Failed to save teacher");
      }

      // The record now points at the new photo — clean up the old one
      // (best-effort: an orphan file must never fail the save).
      if (avatarTouched && teacher?.avatar) {
        await deleteAvatarByUrl(teacher.avatar);
      }

      queryClient.invalidateQueries({ queryKey: ["/api/teachers"] });
      // A rename syncs the teacher name shown on every assigned class
      queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success(
        isEdit ? "Teacher updated successfully" : "Teacher added successfully"
      );

      form.reset();
      setOpen(false);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span
              aria-hidden
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
            >
              <GraduationCap className="h-4 w-4" />
            </span>
            <span>{isEdit ? "Edit Teacher" : "Add Teacher"}</span>
          </DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update the teacher's details. Classes already assigned to them are kept."
              : "Register a teacher once and select them on every class instead of retyping their name."}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="rounded-lg border bg-muted/30 p-4">
              <div className="space-y-4">
                <div className="rounded-lg border bg-background p-3">
                  <p className="mb-2 text-sm font-medium">
                    Profile photo{" "}
                    <span className="font-normal text-muted-foreground">
                      (optional)
                    </span>
                  </p>
                  <ImageUploader
                    mode="deferred"
                    subject="teacher"
                    initialPreview={teacher?.avatar ?? ""}
                    onCrop={(file) => {
                      setAvatarFile(file);
                      setAvatarTouched(true);
                    }}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Full Name *</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g., John Smith" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="specialization"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Specialization</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="e.g., English Language (optional)"
                          {...field}
                          value={field.value ?? ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="phone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Phone</FormLabel>
                        <FormControl>
                          <Input
                            type="tel"
                            placeholder="e.g., 0700 000 000 (optional)"
                            {...field}
                            value={field.value ?? ""}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Email</FormLabel>
                        <FormControl>
                          <Input
                            type="email"
                            placeholder="e.g., john@example.com (optional)"
                            {...field}
                            value={field.value ?? ""}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FormField
                    control={form.control}
                    name="joiningDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Joining Date</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            max={todayIsoDate()}
                            {...field}
                            value={field.value ?? ""}
                            onChange={(event) => {
                              // The joining date participates in the
                              // cross-field contract rule — clear its stale
                              // error when either side changes.
                              form.clearErrors("contractExpiryDate");
                              field.onChange(
                                event.target.value === ""
                                  ? null
                                  : event.target.value
                              );
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="contractExpiryDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Contract Expiry Date</FormLabel>
                        <FormControl>
                          <Input
                            type="date"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(event) => {
                              form.clearErrors("contractExpiryDate");
                              field.onChange(
                                event.target.value === ""
                                  ? null
                                  : event.target.value
                              );
                            }}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="experience"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Experience</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            step={1}
                            inputMode="numeric"
                            placeholder="e.g., 5 (optional)"
                            className="pr-16"
                            {...field}
                            value={field.value ?? ""}
                            onChange={(event) => {
                              const raw = event.target.value;
                              field.onChange(raw === "" ? null : Number(raw));
                            }}
                          />
                          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
                            years
                          </span>
                        </div>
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
                      <FormLabel>Notes</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Availability, subjects taught, or any other notes (optional)"
                          rows={3}
                          className="resize-none"
                          {...field}
                          value={field.value ?? ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {isEdit && (
                  <FormField
                    control={form.control}
                    name="isActive"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between gap-4 rounded-lg border bg-muted/40 px-4 py-3">
                        <div className="space-y-0.5">
                          <FormLabel className="text-sm">Active</FormLabel>
                          <p className="text-xs text-muted-foreground">
                            Inactive teachers stay on their existing classes but
                            are hidden from new class assignments.
                          </p>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value ?? false}
                            onCheckedChange={field.onChange}
                            aria-label="Teacher active status"
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />
                )}
              </div>
            </div>

            <DialogFooter className="border-t pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={isSubmitting}
                className="w-full sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full sm:w-auto"
              >
                {isSubmitting && <Loader2 className="animate-spin" />}
                {isSubmitting
                  ? "Saving..."
                  : isEdit
                    ? "Update Teacher"
                    : "Add Teacher"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

export default TeacherFormDialog;
