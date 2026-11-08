"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn, getInitials, getStudentAvatarSrc } from "@/lib/utils";
import { toast } from "sonner";
import { humanizeError } from "@/lib/humanizeError";
import type { Class, Student, StudentClass } from "@/lib/schema";
import { BookOpen, Check, Loader2, UserPlus } from "lucide-react";

type EnrollStudentModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Enroll selected student(s) into this class. */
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
  const [selectedId, setSelectedId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const mode = classId ? "student" : "class";

  const { data: students = [], isLoading: studentsLoading } = useQuery<Student[]>({
    queryKey: ["/api/students/all"],
    queryFn: () => fetchJson<Student[]>("/api/students"),
    enabled: open && mode === "student",
  });

  const { data: classes = [], isLoading: classesLoading } = useQuery<Class[]>({
    queryKey: ["/api/classes"],
    queryFn: () => fetchJson<Class[]>("/api/classes"),
    enabled: open && mode === "class",
  });

  const { data: studentClasses = [], isLoading: linksLoading } = useQuery<
    StudentClass[]
  >({
    queryKey: ["/api/student-classes"],
    queryFn: () => fetchJson<StudentClass[]>("/api/student-classes"),
    enabled: open,
  });

  const availableStudents = useMemo(() => {
    if (!classId) return [];
    const enrolled = new Set(
      studentClasses
        .filter((sc) => sc.classId === classId)
        .map((sc) => sc.studentId)
    );
    return students.filter((s) => !enrolled.has(s.id));
  }, [students, studentClasses, classId]);

  const availableClasses = useMemo(() => {
    if (!studentId) return [];
    const enrolled = new Set(
      studentClasses
        .filter((sc) => sc.studentId === studentId)
        .map((sc) => sc.classId)
    );
    return classes.filter((c) => !enrolled.has(c.id));
  }, [classes, studentClasses, studentId]);

  const isLoading =
    linksLoading || (mode === "student" ? studentsLoading : classesLoading);

  const reset = () => {
    setSelectedId("");
    setIsSubmitting(false);
  };

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next);
    if (!next) reset();
  };

  const handleSubmit = async () => {
    if (!selectedId) {
      toast.error(
        mode === "student"
          ? "Select a student to enroll."
          : "Select a class to enroll in."
      );
      return;
    }

    const payload =
      mode === "student"
        ? { studentId: selectedId, classId }
        : { studentId, classId: selectedId };

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/student-classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || "Failed to enroll student");
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/students"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/students/all"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/classes"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/student-classes"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/stats"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/notifications"] }),
        queryClient.invalidateQueries({
          queryKey: ["/api/notifications/unread"],
        }),
        queryClient.invalidateQueries({ queryKey: ["/api/fees"] }),
      ]);

      toast.success(
        mode === "student"
          ? "Student enrolled successfully."
          : "Enrolled in class successfully."
      );
      handleOpenChange(false);
      onSuccess?.();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const title =
    mode === "student" ? "Enroll Existing Student" : "Enroll in Class";
  const description =
    mode === "student"
      ? className
        ? `Add an existing student to ${className}.`
        : "Add an existing student to this class."
      : studentName
        ? `Add ${studentName} to an existing class.`
        : "Add this student to an existing class.";

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={handleOpenChange}
      title={title}
      description={description}
      contentClassName="sm:max-w-xl"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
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
            disabled={isSubmitting || !selectedId || isLoading}
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isSubmitting ? "Enrolling..." : "Enroll"}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {isLoading ? (
          <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading...
          </div>
        ) : mode === "student" ? (
          <Command className="rounded-lg border">
            <CommandInput placeholder="Search students..." />
            <CommandList className="max-h-72">
              <CommandEmpty>
                {students.length === 0
                  ? "No students found."
                  : "No students available to enroll."}
              </CommandEmpty>
              <CommandGroup>
                {availableStudents.map((student) => (
                  <CommandItem
                    key={student.id}
                    value={`${student.name} ${student.fatherName} ${student.studentId || ""} ${student.phone || ""} ${student.gender}`}
                    onSelect={() => setSelectedId(student.id)}
                    className="flex cursor-pointer items-start gap-3 p-3"
                  >
                    <Check
                      className={cn(
                        "mt-1 h-4 w-4 shrink-0",
                        selectedId === student.id ? "opacity-100" : "opacity-0"
                      )}
                    />
                    <Avatar className="h-9 w-9 shrink-0">
                      <AvatarImage
                        src={getStudentAvatarSrc(student.avatar, student.gender)}
                        alt={student.name}
                      />
                      <AvatarFallback className="text-xs">
                        {getInitials(student.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium">{student.name}</span>
                        {student.studentId && (
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            {student.studentId}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        Father: {student.fatherName} · {student.gender}
                        {student.phone ? ` · ${student.phone}` : ""}
                      </p>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        ) : (
          <Command className="rounded-lg border">
            <CommandInput placeholder="Search classes..." />
            <CommandList className="max-h-72">
              <CommandEmpty>
                {classes.length === 0
                  ? "No classes found."
                  : "No classes available to enroll in."}
              </CommandEmpty>
              <CommandGroup>
                {availableClasses.map((cls) => (
                  <CommandItem
                    key={cls.id}
                    value={`${cls.name} ${cls.teacher} ${cls.time}`}
                    onSelect={() => setSelectedId(cls.id)}
                    className="flex cursor-pointer items-start gap-3 p-3"
                  >
                    <Check
                      className={cn(
                        "mt-1 h-4 w-4 shrink-0",
                        selectedId === cls.id ? "opacity-100" : "opacity-0"
                      )}
                    />
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <BookOpen className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{cls.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {cls.teacher} · {cls.time}
                      </p>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        )}
        {!isLoading && mode === "student" && (
          <p className="text-xs text-muted-foreground">
            Students already enrolled in this class are hidden.
          </p>
        )}
        {!isLoading && mode === "class" && (
          <p className="text-xs text-muted-foreground">
            Classes this student is already enrolled in are hidden.
          </p>
        )}
      </div>
    </ResponsiveDialog>
  );
}

export function EnrollExistingStudentMenuItem({
  classId,
  className,
  inMenu = true,
  onAction,
}: {
  classId: string;
  className: string;
  inMenu?: boolean;
  onAction?: () => void;
}) {
  const [open, setOpen] = useState(false);

  if (inMenu) {
    // Rendered inside DropdownMenu; we need a non-menu wrapper trigger managed externally.
    // Caller should render button + modal separately for menu contexts.
    return null;
  }

  return (
    <>
      <Button
        variant="ghost"
        className="w-full justify-start"
        onClick={() => {
          setOpen(true);
          onAction?.();
        }}
      >
        <UserPlus className="mr-2 h-4 w-4" />
        Enroll Existing Student
      </Button>
      <EnrollStudentModal
        open={open}
        onOpenChange={setOpen}
        classId={classId}
        className={className}
      />
    </>
  );
}
