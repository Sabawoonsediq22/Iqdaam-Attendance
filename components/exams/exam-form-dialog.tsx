"use client";

import { useEffect, useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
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
import { ExamSetupDialog } from "@/components/exams/exam-setup-dialog";
import { useExamTypes } from "@/hooks/use-exam-types";
import { usePrograms } from "@/hooks/use-programs";
import { useInvalidateExamData } from "@/hooks/use-exams";
import {
  insertExamSchema,
  type Exam,
  type GradeBand,
  type InsertExam,
} from "@/lib/schema";
import { addDaysIso, todayIsoDate } from "@/lib/dates";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import { ClipboardList, Loader2, Plus, Trash2 } from "lucide-react";

interface ExamFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null/undefined = add mode; an exam = edit mode. */
  exam?: ExamFormValues | null;
}

/**
 * The subset of exam fields the edit dialog needs — satisfied by both the
 * list rows and the detail bundle. gradeBands arrives as parsed JSON.
 */
export type ExamFormValues = Pick<
  Exam,
  | "id"
  | "title"
  | "examTypeId"
  | "programId"
  | "term"
  | "description"
  | "startDate"
  | "endDate"
  | "totalMarks"
  | "passPercent"
  | "gradeBands"
>;

/**
 * Add/Edit exam form (one component, both modes — the expense form pattern).
 * POST /api/exams when creating, PATCH /api/exams/:id when editing. Grade
 * bands are optional; leaving them empty keeps results pass/fail only.
 */
export function ExamFormDialog({ open, onOpenChange, exam }: ExamFormDialogProps) {
  const isEdit = Boolean(exam);
  const invalidateExamData = useInvalidateExamData();
  // All types for edit mode (an exam may belong to a type deactivated later);
  // active-only for the create form.
  const { data: allTypes = [] } = useExamTypes();
  const { data: programs = [] } = usePrograms();
  const [setupOpen, setSetupOpen] = useState(false);

  const form = useForm<InsertExam>({
    resolver: zodResolver(insertExamSchema),
    defaultValues: {
      title: "",
      examTypeId: "",
      programId: null,
      term: "",
      description: "",
      startDate: todayIsoDate(),
      endDate: addDaysIso(todayIsoDate(), 7),
      totalMarks: 100,
      passPercent: 50,
      gradeBands: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "gradeBands",
  });

  useEffect(() => {
    if (!open) return;
    if (exam) {
      form.reset({
        title: exam.title,
        examTypeId: exam.examTypeId,
        programId: exam.programId,
        term: exam.term ?? "",
        description: exam.description ?? "",
        startDate: exam.startDate,
        endDate: exam.endDate,
        totalMarks: exam.totalMarks,
        passPercent: exam.passPercent,
        gradeBands: (exam.gradeBands as GradeBand[] | null) ?? [],
      });
    } else {
      form.reset({
        title: "",
        examTypeId: "",
        programId: null,
        term: "",
        description: "",
        startDate: todayIsoDate(),
        endDate: addDaysIso(todayIsoDate(), 7),
        totalMarks: 100,
        passPercent: 50,
        gradeBands: [],
      });
    }
  }, [exam, form, open]);

  const submit = async (data: InsertExam) => {
    const response = await fetch(
      isEdit ? `/api/exams/${exam!.id}` : "/api/exams",
      {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...data,
          term: data.term || null,
          description: data.description || null,
          gradeBands: data.gradeBands && data.gradeBands.length > 0 ? data.gradeBands : null,
        }),
      }
    );

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Failed to save exam");
    }

    invalidateExamData();
    toast.success(isEdit ? "Exam updated" : "Exam created");
    form.reset();
    onOpenChange(false);
  };

  const doSubmit = async (data: InsertExam) => {
    try {
      await submit(data);
    } catch (error) {
      toast.error(humanizeError(error));
    }
  };

  const onSubmit = form.handleSubmit(doSubmit);
  const busy = form.formState.isSubmitting;

  // Keep an inactive-but-current type selectable while editing; new exams
  // only see active types.
  const typeOptions = isEdit
    ? allTypes
    : allTypes.filter((type) => type.isActive);

  return (
    <>
      <ResponsiveDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) form.reset();
          onOpenChange(next);
        }}
        title={isEdit ? "Edit Exam" : "Create Exam"}
        description={
          isEdit
            ? "Update this examination. The change is written to the exam audit trail."
            : "Define the examination header. Sessions, participants, and the timetable are managed on the exam page afterwards."
        }
        contentClassName="sm:max-w-2xl"
      >
        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-4">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Exam Title</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="e.g. English Level 1 Final Examination"
                      maxLength={150}
                      {...field}
                      value={field.value || ""}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <FormLabel>Exam Type</FormLabel>
                <div className="flex items-center gap-2">
                  <FormField
                    control={form.control}
                    name="examTypeId"
                    render={({ field }) => (
                      <FormItem className="flex-1">
                        <FormControl>
                          <Select
                            value={field.value || ""}
                            onValueChange={field.onChange}
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Select type" />
                            </SelectTrigger>
                            <SelectContent>
                              {typeOptions.map((type) => (
                                <SelectItem key={type.id} value={type.id}>
                                  {type.name}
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
                    aria-label="Manage exam types and rooms"
                    title="Manage exam types and rooms"
                    onClick={() => setSetupOpen(true)}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <FormField
                control={form.control}
                name="programId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Program (optional)</FormLabel>
                    <FormControl>
                      <Select
                        value={
                          field.value === undefined
                            ? undefined
                            : (field.value ?? "none")
                        }
                        onValueChange={(value) =>
                          field.onChange(value === "none" ? null : value)
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select a program" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">No program</SelectItem>
                          {programs.map((program) => (
                            <SelectItem key={program.id} value={program.id}>
                              {program.name}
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
              name="term"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Term / Period (optional)</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="e.g. Fall 2026"
                      maxLength={100}
                      {...field}
                      value={field.value || ""}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="startDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Start Date</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        min={todayIsoDate()}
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
                name="endDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>End Date</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        min={todayIsoDate()}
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
              <FormField
                control={form.control}
                name="totalMarks"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Default Marks per Paper</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="1"
                        {...field}
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(
                            e.target.value === "" ? undefined : Number(e.target.value)
                          )
                        }
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="passPercent"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Overall Pass Percentage</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        {...field}
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(
                            e.target.value === "" ? undefined : Number(e.target.value)
                          )
                        }
                      />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      A student passes when their overall percentage across
                      scored papers reaches this value.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <FormLabel>Grade Bands (optional)</FormLabel>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={fields.length >= 12}
                  onClick={() => append({ label: "", minPercent: 0 })}
                >
                  <Plus className="h-4 w-4" />
                  Add Band
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Leave empty for pass/fail results only. Bands are sorted
                automatically (highest minimum first), e.g. A ≥ 90, B ≥ 80.
              </p>
              {fields.length > 0 && (
                <div className="space-y-2">
                  {fields.map((field, index) => (
                    <div key={field.id} className="flex items-start gap-2">
                      <FormField
                        control={form.control}
                        name={`gradeBands.${index}.label`}
                        render={({ field: bandField }) => (
                          <FormItem className="flex-1">
                            <FormControl>
                              <Input
                                placeholder="Grade (e.g. A)"
                                maxLength={20}
                                {...bandField}
                                value={bandField.value || ""}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name={`gradeBands.${index}.minPercent`}
                        render={({ field: bandField }) => (
                          <FormItem className="w-28">
                            <FormControl>
                              <Input
                                type="number"
                                min="0"
                                max="100"
                                placeholder="Min %"
                                {...bandField}
                                value={bandField.value ?? ""}
                                onChange={(e) =>
                                  bandField.onChange(
                                    e.target.value === ""
                                      ? undefined
                                      : Number(e.target.value)
                                  )
                                }
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove grade band ${index + 1}`}
                        onClick={() => remove(index)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description / Instructions (optional)</FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Shown on the timetable and result sheets"
                      maxLength={500}
                      {...field}
                      value={field.value || ""}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <ClipboardList className="h-4 w-4" />}
                {isEdit ? "Save Changes" : "Create Exam"}
              </Button>
            </div>
          </form>
        </Form>
      </ResponsiveDialog>

      <ExamSetupDialog open={setupOpen} onOpenChange={setSetupOpen} />
    </>
  );
}
