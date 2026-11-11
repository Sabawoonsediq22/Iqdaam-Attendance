"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn, getInitials, getStudentAvatarSrc } from "@/lib/utils";
import { formatTimeRange } from "@/lib/time";
import { toast } from "sonner";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import type { ClassWithTeacher, Student, StudentClass } from "@/lib/schema";
import { BookOpen, Loader2, UserPlus } from "lucide-react";

type EnrollStudentModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Enroll one or more existing students into this class. When given, the
   * picker is multi-select; when omitted the modal switches to the other
   * direction (enroll this `studentId` into a picked class).
   */
  classId?: string;
  className?: string;
  /** Enroll this student into a selected class. */
  studentId?: string;
  studentName?: string;
  onSuccess?: () => void;
};

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Failed to fetch ${url}`);
  return res.json();
}

export default function EnrollStudentModal({
  open,
  onOpenChange,
  classId,
  className,
  studentId,
  studentName,
  onSuccess,
}: EnrollStudentModalProps) {
  const queryClient = useQueryClient();
  // Shared across both modes: a list of students for the class direction,
  // at most one class for the student direction (clicking again clears it).
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  /** True when picking students to add to `classId`. */
  const pickingStudents = Boolean(classId);

  const { data: students = [], isLoading: studentsLoading } = useQuery<
    Student[]
  >({
    queryKey: ["/api/students"],
    queryFn: () => fetchJson<Student[]>("/api/students"),
    enabled: open && pickingStudents,
  });

  const { data: classes = [], isLoading: classesLoading } = useQuery<
    ClassWithTeacher[]
  >({
    queryKey: ["/api/classes"],
    queryFn: () => fetchJson<ClassWithTeacher[]>("/api/classes"),
    enabled: open && !pickingStudents,
  });

  const { data: studentClasses = [], isLoading: linksLoading } = useQuery<
    StudentClass[]
  >({
    queryKey: ["/api/student-classes"],
    queryFn: () => fetchJson<StudentClass[]>("/api/student-classes"),
    enabled: open,
  });

  /** Students already on this class's roster (shown, but locked). */
  const enrolledStudentIds = useMemo(() => {
    const ids = new Set<string>();
    if (!classId) return ids;
    for (const link of studentClasses) {
      if (link.classId === classId) ids.add(link.studentId);
    }
    return ids;
  }, [studentClasses, classId]);

  /** Classes this student already belongs to (shown, but locked). */
  const enrolledClassIds = useMemo(() => {
    const ids = new Set<string>();
    if (!studentId) return ids;
    for (const link of studentClasses) {
      if (link.studentId === studentId) ids.add(link.classId);
    }
    return ids;
  }, [studentClasses, studentId]);

  /** "In 2 classes" — helps tell similar names apart before picking. */
  const classCountByStudent = useMemo(() => {
    const counts = new Map<string, number>();
    for (const link of studentClasses) {
      counts.set(link.studentId, (counts.get(link.studentId) ?? 0) + 1);
    }
    return counts;
  }, [studentClasses]);

  const isLoading =
    linksLoading || (pickingStudents ? studentsLoading : classesLoading);

  const availableCount = useMemo(() => {
    if (!pickingStudents) return classes.filter((c) => !enrolledClassIds.has(c.id)).length;
    return students.filter((s) => !enrolledStudentIds.has(s.id)).length;
  }, [pickingStudents, students, classes, enrolledStudentIds, enrolledClassIds]);

  const reset = () => {
    setSelectedIds([]);
    setIsSubmitting(false);
  };

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next);
    if (!next) reset();
  };

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      // One student joins one class at a time, so a new pick replaces it.
      if (!pickingStudents) return [id];
      return [...prev, id];
    });
  };

  const handleSubmit = async () => {
    if (selectedIds.length === 0) {
      toast.error(
        pickingStudents
          ? "Select at least one student to enroll."
          : "Select a class to enroll in."
      );
      return;
    }

    const payload = pickingStudents
      ? { classId, studentIds: selectedIds }
      : { studentId, classId: selectedIds[0] };

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/student-classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // ApiError keeps the server's own wording ("already enrolled",
        // "Unauthorized", ...) instead of a generic fallback message.
        throw new ApiError(body.error || "Failed to enroll student");
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/students"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/classes"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/student-classes"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/stats"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/notifications"] }),
        queryClient.invalidateQueries({
          queryKey: ["/api/notifications/unread"],
        }),
        queryClient.invalidateQueries({ queryKey: ["/api/fees"] }),
      ]);

      const enrolledCount: number =
        body.enrolled?.length ?? selectedIds.length;
      const skippedCount: number = body.skipped?.length ?? 0;
      const feesCreated: number = body.feesCreated ?? 0;

      if (pickingStudents) {
        const where = className ? `${className}` : "this class";
        if (enrolledCount === 0) {
          toast.warning(`No students were enrolled — they are already in ${where}.`);
        } else {
          toast.success(
            `Enrolled ${enrolledCount} student${
              enrolledCount === 1 ? "" : "s"
            } into ${where}.`,
            feesCreated > 0
              ? {
                  description: `Fee record${
                    feesCreated === 1 ? "" : "s"
                  } created for ${feesCreated} student${
                    feesCreated === 1 ? "" : "s"
                  }.`,
                }
              : undefined
          );
        }
        if (skippedCount > 0 && enrolledCount > 0) {
          toast.info(
            `${skippedCount} student${
              skippedCount === 1 ? " was" : "s were"
            } skipped because ${
              skippedCount === 1 ? "they are" : "they are"
            } already enrolled.`
          );
        }
      } else {
        toast.success("Student enrolled successfully.");
      }

      handleOpenChange(false);
      onSuccess?.();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const title = pickingStudents ? "Enroll Students" : "Enroll in Class";
  const description = pickingStudents
    ? className
      ? `Add existing students to ${className}.`
      : "Add existing students to this class."
    : studentName
      ? `Add ${studentName} to an existing class.`
      : "Add this student to an existing class.";

  const submitLabel = pickingStudents
    ? selectedIds.length > 1
      ? `Enroll ${selectedIds.length} Students`
      : "Enroll Student"
    : "Enroll";

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={handleOpenChange}
      title={title}
      description={description}
      contentClassName="sm:max-w-xl"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          {/* Live count so keyboard/screen-reader users get the same feedback
              as the checkboxes. */}
          <div className="flex items-center justify-between gap-2 sm:justify-start">
            <p aria-live="polite" className="text-sm text-muted-foreground">
              {selectedIds.length === 0
                ? "Nothing selected"
                : `${selectedIds.length} selected`}
            </p>
            {selectedIds.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedIds([])}
                disabled={isSubmitting}
              >
                Clear
              </Button>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={isSubmitting || selectedIds.length === 0 || isLoading}
            >
              {pickingStudents && (
                <UserPlus className="h-4 w-4" aria-hidden />
              )}
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isSubmitting ? "Enrolling..." : submitLabel}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {/* Context strip: which class/student, and how full it already is */}
        <div className="rounded-lg border bg-primary/5 p-3">
          {pickingStudents ? (
            <>
              <p className="font-semibold text-primary">
                {className ?? "This class"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {enrolledStudentIds.size} enrolled · {availableCount} available
                to add
              </p>
            </>
          ) : (
            <>
              <p className="font-semibold text-primary">
                {studentName ?? "This student"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {enrolledClassIds.size} class
                {enrolledClassIds.size === 1 ? "" : "es"} enrolled ·{" "}
                {availableCount} available to join
              </p>
            </>
          )}
        </div>

        {isLoading ? (
          <div
            role="status"
            className="flex items-center justify-center py-10 text-sm text-muted-foreground"
          >
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
            Loading...
          </div>
        ) : pickingStudents ? (
          <Command className="rounded-lg border">
            <CommandInput placeholder="Search by name, student ID, phone or email..." />
            <CommandList className="max-h-72">
              <CommandEmpty>
                {students.length === 0
                  ? "No students yet. Add students first."
                  : "No students match your search."}
              </CommandEmpty>
              <CommandGroup>
                {students.map((student) => {
                  const isEnrolled = enrolledStudentIds.has(student.id);
                  const isChecked = selectedIds.includes(student.id);
                  const classCount = classCountByStudent.get(student.id) ?? 0;
                  return (
                    <CommandItem
                      key={student.id}
                      value={[
                        student.name,
                        student.studentId || student.id,
                        student.fatherName,
                        student.gender,
                        student.phone || "",
                        student.email || "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      disabled={isEnrolled}
                      onSelect={() => toggle(student.id)}
                      className={cn(
                        "flex items-start gap-3 p-3 data-[disabled=true]:opacity-100",
                        isChecked
                          ? "bg-accent text-accent-foreground"
                          : "cursor-pointer"
                      )}
                    >
                      <Checkbox
                        checked={isChecked}
                        disabled={isEnrolled}
                        tabIndex={-1}
                        onClick={(event) => event.stopPropagation()}
                        onCheckedChange={() => toggle(student.id)}
                        aria-label={`Select ${student.name}`}
                        className="mt-1"
                      />
                      <Avatar className="h-9 w-9 shrink-0">
                        <AvatarImage
                          src={getStudentAvatarSrc(
                            student.avatar,
                            student.gender
                          )}
                          alt={student.name}
                        />
                        <AvatarFallback className="text-xs">
                          {getInitials(student.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="truncate font-medium">
                            {student.name}
                          </span>
                          {student.studentId && (
                            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                              {student.studentId}
                            </span>
                          )}
                          {isEnrolled ? (
                            <Badge variant="secondary">Enrolled</Badge>
                          ) : classCount > 0 ? (
                            <Badge variant="outline">
                              In {classCount} class{classCount === 1 ? "" : "es"}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          Father: {student.fatherName} · {student.gender}
                          {student.phone ? ` · ${student.phone}` : ""}
                        </p>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        ) : (
          <Command className="rounded-lg border">
            <CommandInput placeholder="Search classes by name, teacher or time..." />
            <CommandList className="max-h-72">
              <CommandEmpty>
                {classes.length === 0
                  ? "No classes yet. Create a class first."
                  : "No classes match your search."}
              </CommandEmpty>
              <CommandGroup>
                {classes.map((cls) => {
                  const isEnrolled = enrolledClassIds.has(cls.id);
                  const isChecked = selectedIds.includes(cls.id);
                  return (
                    <CommandItem
                      key={cls.id}
                      value={`${cls.name} ${cls.teacher} ${cls.time} ${cls.startDate}`}
                      disabled={isEnrolled}
                      onSelect={() => toggle(cls.id)}
                      className={cn(
                        "flex items-start gap-3 p-3 data-[disabled=true]:opacity-100",
                        isChecked
                          ? "bg-accent text-accent-foreground"
                          : "cursor-pointer"
                      )}
                    >
                      <Checkbox
                        checked={isChecked}
                        disabled={isEnrolled}
                        tabIndex={-1}
                        onClick={(event) => event.stopPropagation()}
                        onCheckedChange={() => toggle(cls.id)}
                        aria-label={`Select ${cls.name}`}
                        className="mt-1"
                      />
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <BookOpen className="h-4 w-4" aria-hidden />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="truncate font-medium">
                            {cls.name}
                          </span>
                          {isEnrolled && (
                            <Badge variant="secondary">Enrolled</Badge>
                          )}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {cls.teacher} · {formatTimeRange(cls.time, cls.endTime)}{" "}
                          · Starts{" "}
                          {new Date(cls.startDate).toLocaleDateString()}
                        </p>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        )}

        {!isLoading && pickingStudents && (
          <p className="text-xs text-muted-foreground">
            Search matches name, student ID, father&apos;s name, phone and
            email. Students already in this class are marked{" "}
            <span className="font-medium">Enrolled</span> and can&apos;t be
            picked again.
          </p>
        )}
        {!isLoading && !pickingStudents && (
          <p className="text-xs text-muted-foreground">
            Classes this student already belongs to are marked{" "}
            <span className="font-medium">Enrolled</span> and can&apos;t be
            picked again.
          </p>
        )}
      </div>
    </ResponsiveDialog>
  );
}
