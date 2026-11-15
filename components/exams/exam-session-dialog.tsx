"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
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
import { useExamRooms } from "@/hooks/use-exam-rooms";
import { useTeachers } from "@/hooks/use-teachers";
import { useInvalidateExamData, type ExamDetail, type ExamSessionRow } from "@/hooks/use-exams";
import { examSessionFormSchema, type ExamSessionForm } from "@/lib/schema";
import { addMinutes, formatTime, parseTime } from "@/lib/time";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import { CalendarClock, Loader2 } from "lucide-react";

interface ExamSessionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exam: ExamDetail;
  /** Null/undefined = add mode; a session = edit mode. */
  session?: ExamSessionRow | null;
}

/**
 * Add/Edit exam session (one component, both modes). A session is one
 * schedulable paper: title, optional manual placement (date + start time +
 * duration → end time computed), room, invigilator, and marks ceiling.
 * The server re-validates every hard constraint on submit.
 */
export function ExamSessionDialog({
  open,
  onOpenChange,
  exam,
  session,
}: ExamSessionDialogProps) {
  const isEdit = Boolean(session);
  const invalidateExamData = useInvalidateExamData();
  const { data: rooms = [] } = useExamRooms();
  const { data: teachers = [] } = useTeachers();

  const nextSequence =
    exam.sessions.reduce((max, item) => Math.max(max, item.sequence), 0) + 1;

  const form = useForm<ExamSessionForm>({
    resolver: zodResolver(examSessionFormSchema),
    defaultValues: {
      title: "",
      sequence: nextSequence,
      date: "",
      startTime: "",
      endTime: "",
      durationMinutes: 60,
      roomId: "",
      invigilatorId: "",
      maxMarks: null,
      notes: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    if (session) {
      form.reset({
        title: session.title,
        sequence: session.sequence,
        date: session.date ?? "",
        startTime: session.startTime ?? "",
        endTime: session.endTime ?? "",
        durationMinutes: session.durationMinutes,
        roomId: session.roomId ?? "",
        invigilatorId: session.invigilatorId ?? "",
        maxMarks: session.maxMarks,
        notes: session.notes ?? "",
      });
    } else {
      form.reset({
        title: "",
        sequence: nextSequence,
        date: "",
        startTime: "",
        endTime: "",
        durationMinutes: 60,
        roomId: "",
        invigilatorId: "",
        maxMarks: null,
        notes: "",
      });
    }
  }, [session, form, open, nextSequence]);

  const durationMinutes = form.watch("durationMinutes");
  const startTime = form.watch("startTime");

  // Computed end time preview: start + duration, canonical `h:mm A`.
  const startParsed = startTime ? parseTime(startTime) : null;
  const endPreview =
    startParsed && Number(durationMinutes) > 0
      ? formatTime(addMinutes(startParsed, Number(durationMinutes)))
      : null;

  const doSubmit = async (values: ExamSessionForm) => {
    const payload = {
      title: values.title,
      sequence: values.sequence,
      date: values.date || null,
      startTime: values.startTime ? formatTime(parseTime(values.startTime)!) : null,
      endTime: values.startTime
        ? formatTime(
            addMinutes(
              parseTime(values.startTime)!,
              Number(values.durationMinutes)
            )
          )
        : null,
      durationMinutes: values.durationMinutes,
      roomId: values.roomId || null,
      invigilatorId: values.invigilatorId || null,
      maxMarks: values.maxMarks ?? null,
      notes: values.notes || null,
    };

    try {
      const res = await fetch(
        isEdit
          ? `/api/exams/${exam.id}/sessions/${session!.id}`
          : `/api/exams/${exam.id}/sessions`,
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save session");

      invalidateExamData();
      toast.success(isEdit ? "Session updated" : "Session added");
      onOpenChange(false);
    } catch (error) {
      toast.error(humanizeError(error));
    }
  };

  const onSubmit = form.handleSubmit(doSubmit);
  const busy = form.formState.isSubmitting;

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? "Edit Session" : "Add Session"}
      description={
        isEdit
          ? "Update this paper. The change is validated against room, capacity, and time-conflict rules."
          : `Add a paper to "${exam.title}". Leave the date empty to place it later (manually or by the scheduler).`
      }
      contentClassName="sm:max-w-2xl"
    >
      <Form {...form}>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              control={form.control}
              name="title"
              render={({ field }) => (
                <FormItem className="sm:col-span-2">
                  <FormLabel>Session Title</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="e.g. Grammar"
                      maxLength={100}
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
              name="sequence"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Order</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min="1"
                      max="50"
                      {...field}
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(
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
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              control={form.control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Date (optional)</FormLabel>
                  <FormControl>
                    <Input
                      type="date"
                      min={exam.startDate}
                      max={exam.endDate}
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
              name="startTime"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Start Time (optional)</FormLabel>
                  <FormControl>
                    <Input
                      type="time"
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
              name="durationMinutes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Duration (minutes)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min="15"
                      max="480"
                      step="5"
                      {...field}
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(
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
          </div>

          <p className="text-xs text-muted-foreground">
            <CalendarClock className="mr-1 inline h-3.5 w-3.5" />
            {endPreview
              ? `Ends at ${endPreview} (start + ${durationMinutes} min).`
              : "End time = start time + duration."}
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="roomId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Room (optional)</FormLabel>
                  <FormControl>
                    <Select
                      value={field.value === undefined ? undefined : field.value || "none"}
                      onValueChange={(value) =>
                        field.onChange(value === "none" ? "" : value)
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Assign later / no room" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No room yet</SelectItem>
                        {rooms
                          .filter(
                            (room) =>
                              room.isActive || room.id === session?.roomId
                          )
                          .map((room) => (
                            <SelectItem key={room.id} value={room.id}>
                              {room.name} · {room.capacity} seats
                              {!room.isActive ? " (inactive)" : ""}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="invigilatorId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Invigilator (optional)</FormLabel>
                  <FormControl>
                    <Select
                      value={field.value === undefined ? undefined : field.value || "none"}
                      onValueChange={(value) =>
                        field.onChange(value === "none" ? "" : value)
                      }
                    >
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Assign later / no invigilator" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No invigilator yet</SelectItem>
                        {teachers
                          .filter(
                            (teacher) =>
                              teacher.isActive ||
                              teacher.id === session?.invigilatorId
                          )
                          .map((teacher) => (
                            <SelectItem key={teacher.id} value={teacher.id}>
                              {teacher.name}
                              {!teacher.isActive ? " (inactive)" : ""}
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

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="maxMarks"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Max Marks (optional)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min="1"
                      placeholder={`Default ${exam.totalMarks}`}
                      disabled={Boolean(exam.resultsPublishedAt)}
                      {...field}
                      value={field.value ?? ""}
                      onChange={(e) =>
                        field.onChange(
                          e.target.value === ""
                            ? null
                            : Number(e.target.value)
                        )
                      }
                    />
                  </FormControl>
                  <FormMessage />
                  {exam.resultsPublishedAt && (
                    <p className="text-xs text-destructive">
                      Results are published — max marks are locked.
                    </p>
                  )}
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
                      placeholder="Materials, instructions…"
                      maxLength={300}
                      {...field}
                      value={field.value || ""}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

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
              {busy ? <Loader2 className="animate-spin" /> : <CalendarClock className="h-4 w-4" />}
              {isEdit ? "Save Changes" : "Add Session"}
            </Button>
          </div>
        </form>
      </Form>
    </ResponsiveDialog>
  );
}
