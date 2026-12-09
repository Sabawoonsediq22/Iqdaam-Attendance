"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  BookOpen,
  MoreVertical,
  Info,
  PencilIcon,
  UserCheck,
  Clock,
  Calendar,
  FileText,
  Users,
  WifiOff,
  Loader2,
  CheckCircle,
  User,
  Plus,
  UserMinus,
  UserPlus,
  LibraryBig,
  DollarSign,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import type { ClassWithTeacher, Student, StudentClass } from "@/lib/schema";
import { Input } from "./ui/input";
import { useState, useMemo, useEffect } from "react";
import { DialogFooter } from "@/components/ui/dialog";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import { PageHeader } from "@/components/page-header";
import { EmptyState as SharedEmptyState } from "@/components/empty-state";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Drawer,
  DrawerContent,
  DrawerTrigger,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { InsertClass } from "@/lib/schema";
import { ClassNameField } from "@/components/class-name-field";
import { ProgramSelectField } from "@/components/program-select-field";
import { TeacherSelectField } from "@/components/teacher-select-field";
import { usePrograms, type ProgramWithCount } from "@/hooks/use-programs";
import { useClassPromotions } from "@/hooks/use-class-promotions";
import { buildClassFormSchema } from "@/lib/class-form-schema";
import { isInPromotionSeries } from "@/lib/class-promotion-rules";
import { parseISO, isWithinInterval, startOfMonth, endOfMonth } from "date-fns";
import { ClassFilters, AddClassFormContent } from "./filters";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { ClassTimeFields } from "@/components/class-time-fields";
import { formatTimeRange } from "@/lib/time";
import AddStudentModal from "./AddStudentModal";
import DeleteConfirmationModal from "./DeleteConfirmationModal";
import EnrollStudentModal from "./EnrollStudentModal";
import { PromotionSeriesDialog } from "./promotion-series-dialog";
import { Loader } from "./loader";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useOriginParam } from "@/hooks/use-origin";
import { useSession } from "next-auth/react";
import OfflineIndicator from "./OfflineIndicator";
import { toast } from "sonner";

interface ExtendedUser {
  id: string;
  email: string;
  name: string;
  role: string;
  isApproved: boolean;
  status: string;
  image?: string;
}

// Types for filtering
interface ClassFilters {
  search: string;
  hour: string;
  month: string;
  program: string;
}

// Utility functions for filtering
const extractHour = (timeString: string): number => {
  if (!timeString) return 0;

  // Normalize the string
  const normalized = timeString.toLowerCase().trim();

  // Try to match various time formats
  const patterns = [
    /^(\d{1,2}):(\d{2})\s*(am|pm)?$/, // HH:MM AM/PM or 24-hour
    /^(\d{1,2})\s*(am|pm)$/, // H AM/PM
    /^(\d{1,2}):(\d{2})$/, // HH:MM (24-hour)
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match) {
      let hour = parseInt(match[1]);
      const hasMinutes = match[2] !== undefined;
      const ampm = match[3] || match[hasMinutes ? 3 : 2];

      // Convert 12-hour to 24-hour format
      if (ampm) {
        if (ampm === "am") {
          if (hour === 12) hour = 0; // 12 AM is 0
        } else if (ampm === "pm") {
          if (hour !== 12) hour += 12; // PM hours except 12
        }
      }
      // For 24-hour format without AM/PM, assume it's already in 24-hour format

      return hour;
    }
  }

  return 0; // fallback
};

const getHourRange = (
  hourFilter: string
): { min: number; max: number } | null => {
  switch (hourFilter) {
    case "morning":
      return { min: 6, max: 13 }; // 6 AM to 12:59 PM
    case "afternoon":
      return { min: 13, max: 18 }; // 1 PM to 5:59 PM
    default:
      return null;
  }
};

const getMonthRange = (
  monthFilter: string
): { start: Date; end: Date } | null => {
  const now = new Date();
  switch (monthFilter) {
    case "this-month":
      return { start: startOfMonth(now), end: endOfMonth(now) };
    default:
      return null;
  }
};

// View Details Modal Component
function ViewStudentsModal({
  cls,
  studentClasses,
  students,
  inMenu = true,
  onAction,
  onEnroll,
  canManage = false,
}: {
  cls: ClassWithTeacher;
  studentClasses: StudentClass[];
  students: Student[];
  inMenu?: boolean;
  onAction?: () => void;
  /** Opens the enrollment dialog for this class. */
  onEnroll?: () => void;
  /** Admin-only: shows the enroll/remove controls. */
  canManage?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const [removeTarget, setRemoveTarget] = useState<Student | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  // Rows open the profile page; recorded so its back button returns here.
  const origin = useOriginParam();
  const enrolledStudents = useMemo(() => {
    const filtered = students.filter(student =>
      studentClasses.some(sc => sc.studentId === student.id && sc.classId === cls.id)
    );
    // Deduplicate by student ID to prevent React key errors
    const seen = new Set<string>();
    return filtered.filter(student => {
      if (seen.has(student.id)) return false;
      seen.add(student.id);
      return true;
    });
  }, [students, studentClasses, cls.id]);

  const canAdd = canManage && Boolean(onEnroll);

  // Opens the picker from inside the roster; the roster closes first so two
  // dialogs never stack.
  const startEnrolling = () => {
    setOpen(false);
    onEnroll?.();
  };

  const handleRemove = async () => {
    if (!removeTarget) return;
    setIsRemoving(true);
    try {
      const response = await fetch("/api/student-classes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: removeTarget.id, classId: cls.id }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new ApiError(body.error || "Failed to remove student from class");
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
      ]);

      toast.success(`${removeTarget.name} removed from ${cls.name}.`);
      setRemoveTarget(null);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsRemoving(false);
    }
  };

  const content = (
    <>
      <Users className="h-4 w-4 mr-2" />
      View Students
    </>
  );

  const trigger = inMenu ? (
    <DropdownMenuItem
      onSelect={(e) => e.preventDefault()}
      onClick={() => {
        setOpen(true);
        onAction?.();
      }}
      className="cursor-pointer"
    >
      {content}
    </DropdownMenuItem>
  ) : (
    <Button
      variant="ghost"
      onClick={() => {
        setOpen(true);
        onAction?.();
      }}
      className="w-full justify-start"
    >
      {content}
    </Button>
  );

  return (
    <>
      {trigger}
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title="Class Students"
        contentClassName="sm:max-w-2xl"
      >
        <div className="space-y-4">
          {/* Class header */}
          <div className="rounded-lg border bg-primary/5 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-primary">
                  {cls.name}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {enrolledStudents.length} student
                  {enrolledStudents.length !== 1 ? "s" : ""} enrolled
                </p>
              </div>
              {canAdd && (
                <Button size="sm" onClick={startEnrolling}>
                  <UserPlus className="h-4 w-4" aria-hidden />
                  Enroll students
                </Button>
              )}
            </div>
          </div>

          {/* Students list */}
          {enrolledStudents.length > 0 ? (
            <ul className="space-y-3">
              {enrolledStudents.map((student) => (
                <li
                  key={student.id}
                  className="flex items-center gap-2 rounded-lg border bg-muted/40 p-3 transition-colors hover:bg-muted"
                >
                  <Link
                    href={`/students/${student.id}${origin}`}
                    aria-label={`Open ${student.name}'s profile`}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10">
                      <User className="h-5 w-5 text-primary" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{student.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {student.fatherName}
                      </p>
                      {student.phone && (
                        <p className="text-xs text-muted-foreground">
                          {student.phone}
                        </p>
                      )}
                    </div>
                  </Link>
                  {canManage && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${student.name} from ${cls.name}`}
                      onClick={() => setRemoveTarget(student)}
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                    >
                      <UserMinus className="h-4 w-4" aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <SharedEmptyState
              bare
              icon={Users}
              title="No students enrolled"
              description="This class currently has no enrolled students."
              action={
                canAdd ? (
                  <Button onClick={startEnrolling}>
                    <UserPlus className="h-4 w-4" aria-hidden />
                    Enroll students
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>
      </ResponsiveDialog>

      {/* Unenrolling removes only the link: attendance and fee records stay. */}
      <DeleteConfirmationModal
        isOpen={Boolean(removeTarget)}
        onClose={() => {
          if (!isRemoving) setRemoveTarget(null);
        }}
        onConfirm={handleRemove}
        title="Remove from class"
        description={
          removeTarget
            ? `${removeTarget.name} will be removed from ${cls.name}. Attendance and fee records stay on file.`
            : ""
        }
        isDeleting={isRemoving}
        confirmLabel="Remove"
        pendingLabel="Removing..."
      />
    </>
  );
}

function ViewDetailsModal({
  cls,
  program,
  studentClasses,
  inMenu = true,
  onAction,
}: {
  cls: ClassWithTeacher;
  program?: ProgramWithCount | null;
  studentClasses: StudentClass[];
  inMenu?: boolean;
  onAction?: () => void;
}) {
  const [open, setOpen] = useState(false);
  // The teacher's name opens their profile; recorded for its back button.
  const origin = useOriginParam();
  const studentCount = (studentClasses || []).filter(
    (sc) => sc.classId === cls.id
  ).length;

  const content = (
    <>
      <Info className="h-4 w-4 mr-2" />
      View Details
    </>
  );

  const trigger = inMenu ? (
    <DropdownMenuItem
      onSelect={(e) => e.preventDefault()}
      onClick={() => {
        setOpen(true);
        onAction?.();
      }}
      className="cursor-pointer"
    >
      {content}
    </DropdownMenuItem>
  ) : (
    <Button
      variant="ghost"
      onClick={() => {
        setOpen(true);
        onAction?.();
      }}
      className="w-full justify-start"
    >
      {content}
    </Button>
  );

  return (
    <>
      {trigger}
      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        title="Class Details"
        contentClassName="sm:max-w-2xl"
      >
        <div className="space-y-4">
          {/* Class Header */}
          <div className="rounded-lg border bg-primary/5 p-4">
            <h3 className="text-lg font-semibold text-primary">{cls.name}</h3>
          </div>

          {/* Class Information Grid */}
          <div className="grid gap-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Teacher */}
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                  <UserCheck className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">
                    Teacher
                  </p>
                  <p className="text-sm font-semibold">
                    <Link
                      href={`/teachers/${cls.teacherId}${origin}`}
                      className="outline-none transition-colors hover:text-primary focus-visible:underline"
                    >
                      {cls.teacher}
                    </Link>
                  </p>
                </div>
              </div>

              {/* Program */}
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                  <LibraryBig className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">
                    Program
                  </p>
                  <p className="text-sm font-semibold">
                    {program ? program.name : "No program"}
                  </p>
                </div>
              </div>

              {/* Time */}
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                  <Clock className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">
                    Schedule
                  </p>
                  <p className="text-sm font-semibold">
                    {formatTimeRange(cls.time, cls.endTime)}
                  </p>
                </div>
              </div>

              {/* Start Date */}
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                  <Calendar className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">
                    Start Date
                  </p>
                  <p className="text-sm font-semibold">
                    {new Date(cls.startDate).toLocaleDateString("en-US", {
                      weekday: "long",
                      year: "numeric",
                      month: "long",
                      day: "numeric",
                    })}
                  </p>
                </div>
              </div>

              {/* End Date */}
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                  <Calendar className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">
                    End Date
                  </p>
                  <p className="text-sm font-semibold">
                    {cls.endDate
                      ? new Date(cls.endDate).toLocaleDateString("en-US", {
                          weekday: "long",
                          year: "numeric",
                          month: "long",
                          day: "numeric",
                        })
                      : "Ongoing Class"}
                  </p>
                </div>
              </div>

              {/* Student Count */}
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                  <Users className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">
                    Enrolled Students
                  </p>
                  <p className="text-sm font-semibold">
                    {studentCount} student{studentCount !== 1 ? "s" : ""}
                  </p>
                </div>
              </div>

              {/* Class Fee */}
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                  <DollarSign className="h-5 w-5 text-primary" />
                </div>
                <div>
                  <p className="text-sm font-medium text-muted-foreground">
                    Class Fee
                  </p>
                  <p className="text-sm font-semibold">
                    {Number(cls.fee ?? 0).toLocaleString()}
                  </p>
                </div>
              </div>
            </div>

            {/* Description */}
            {cls.description && (
              <div className="rounded-lg border bg-muted/30 p-4">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10">
                    <FileText className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1">
                    <p className="mb-2 text-sm font-medium text-muted-foreground">
                      Description
                    </p>
                    <p className="text-sm leading-relaxed">{cls.description}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </ResponsiveDialog>
    </>
  );
}

// Edit Class Modal Component
function EditClassModal({
  cls,
  onSuccess,
  inMenu = true,
  onAction,
}: {
  cls: ClassWithTeacher;
  onSuccess: () => void;
  inMenu?: boolean;
  onAction?: () => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const { data: promotionSeries } = useClassPromotions();
  const series = useMemo(
    () => promotionSeries?.steps ?? [],
    [promotionSeries]
  );
  const formSchema = useMemo(() => buildClassFormSchema(series), [series]);

  const form = useForm<InsertClass>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: cls.name,
      // Picked from the teacher roster (every class is linked to a record).
      teacherId: cls.teacherId,
      time: cls.time,
      endTime: cls.endTime ?? "",
      startDate: cls.startDate,
      endDate: cls.endDate || undefined,
      description: cls.description || "",
      fee: cls.fee ?? "0",
      // null renders as "No program" (legacy classes)
      programId: cls.programId,
    },
  });

  // Classes in the promotion series are month-scoped, so their end date is
  // required — including when a class is renamed into the series.
  const endDateRequired = isInPromotionSeries(
    form.watch("name") ?? "",
    series
  );

  const onSubmit = async (data: InsertClass) => {
    setIsSubmitting(true);
    try {
      // Store NULL when the end time was cleared (column is nullable).
      const payload: InsertClass = {
        ...data,
        endTime: data.endTime ? data.endTime : null,
      };

      const response = await fetch(`/api/classes/${cls.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to update class");
      }

      // Use the server's canonical row (the response carries the joined
      // teacher display name) for the optimistic cache update.
      const updatedClass: ClassWithTeacher = await response.json();
      queryClient.setQueryData<ClassWithTeacher[]>(["/api/classes"], (oldClasses) =>
        oldClasses
          ? oldClasses.map((c) => (c.id === cls.id ? updatedClass : c))
          : []
      );

      // Invalidate notifications
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success("Class updated successfully");

      setOpen(false);
      onSuccess();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const content = (
    <>
      <PencilIcon className="h-4 w-4 mr-2" />
      Edit Class
    </>
  );

  const trigger = inMenu ? (
    <DropdownMenuItem
      onSelect={(e) => e.preventDefault()}
      onClick={onAction}
      className="cursor-pointer"
    >
      {content}
    </DropdownMenuItem>
  ) : (
    <Button variant="ghost" className="w-full justify-start" onClick={onAction}>
      {content}
    </Button>
  );

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      title={
        <span className="flex items-center gap-2">
          <span
            aria-hidden
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary"
          >
            <PencilIcon className="h-4 w-4" />
          </span>
          <span>Edit Class</span>
        </span>
      }
      description="Modify class details such as name, teacher, schedule, and dates."
      contentClassName="sm:max-w-xl"
    >
      {/* Edit form dialog: standard width scale (sm:max-w-xl) */}
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <div className="rounded-lg border bg-muted/30 p-4">
            {/* Form */}
            <div className="space-y-4">
              <ClassNameField control={form.control} />
              {/* Editing keeps the "No program" option for legacy classes
                  that predate the program hierarchy */}
              <ProgramSelectField control={form.control} allowNone />
              {/* Teachers are picked from registered records instead of
                  free-typed */}
              <TeacherSelectField control={form.control} />
              {/* Start Time / End Time + duration */}
              <ClassTimeFields />
            <div className="flex flex-col gap-4 sm:flex-row">
              <FormField
                control={form.control}
                name="startDate"
                render={({ field }) => (
                  <FormItem className="flex-1">
                    <FormLabel>Start Date *</FormLabel>
                    <FormControl>
                      <Input type="date" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="endDate"
                render={({ field }) => (
                  <FormItem className="flex-1">
                    <FormLabel>
                      End Date {endDateRequired ? "*" : "(Optional)"}
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        {...field}
                        value={field.value || ""}
                      />
                    </FormControl>
                    {endDateRequired && (
                      <p className="text-xs text-muted-foreground">
                        Required for classes in the promotion series.
                      </p>
                    )}
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

              <FormField
                control={form.control}
                name="fee"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Class Fee *</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        {...field}
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="description"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Description</FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Enter class description (optional)"
                        className="resize-none"
                        {...field}
                        value={field.value || ""}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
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
              {isSubmitting ? "Updating..." : "Update Class"}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </ResponsiveDialog>
  );
}

// Filtering logic
const useClassFilters = (
  classes: ClassWithTeacher[] | undefined,
  initialSearch = ""
) => {
  const [filters, setFilters] = useState<ClassFilters>({
    // A global-search jump can arrive as ?q=<class name>; seed the existing
    // page filter with it so the list is already narrowed on arrival.
    search: initialSearch,
    hour: "all",
    month: "all",
    program: "all",
  });

  const filteredClasses = useMemo(() => {
    const safeClasses = classes || [];
    return safeClasses.filter((cls) => {
      // Search filter (name or teacher)
      if (filters.search) {
        const searchLower = filters.search.toLowerCase();
        if (
          !cls.name.toLowerCase().includes(searchLower) &&
          !cls.teacher.toLowerCase().includes(searchLower)
        ) {
          return false;
        }
      }

      // Hour filter
      if (filters.hour && filters.hour !== "all") {
        const hourRange = getHourRange(filters.hour);
        if (hourRange) {
          const classHour = extractHour(cls.time);
          if (classHour < hourRange.min || classHour >= hourRange.max) {
            return false;
          }
        } else {
          // Specific hour - now the value is just the hour number as string
          const filterHour = parseInt(filters.hour);
          const classHour = extractHour(cls.time);
          if (classHour !== filterHour) {
            return false;
          }
        }
      }

      // Month filter
      if (filters.month && filters.month !== "all") {
        const monthRange = getMonthRange(filters.month);
        if (monthRange) {
          const classDate = parseISO(cls.startDate);
          if (!isWithinInterval(classDate, monthRange)) {
            return false;
          }
        } else {
          // Specific month
          const classMonth = parseISO(cls.startDate).getMonth() + 1;
          const filterMonth = parseInt(filters.month);
          if (classMonth !== filterMonth) {
            return false;
          }
        }
      }

      // Program filter ("none" = classes without a program)
      if (filters.program && filters.program !== "all") {
        if (filters.program === "none") {
          if (cls.programId !== null) return false;
        } else if (cls.programId !== filters.program) {
          return false;
        }
      }

      return true;
    });
  }, [classes, filters]);

  return { filters, setFilters, filteredClasses };
};

// Class Card Component
function ClassCard({
  cls,
  program,
  studentClasses,
  onClassChange,
  isSelected,
  onSelect,
  students,
}: {
  cls: ClassWithTeacher;
  program?: ProgramWithCount | null;
  studentClasses: StudentClass[];
  onClassChange: () => void;
  isSelected?: boolean;
  onSelect?: (classId: string) => void;
  students: Student[];
}) {
  const router = useRouter();
  const { data: session } = useSession();
  // Enrollment is an admin-only action on the API; hide it from everyone else.
  const canManage =
    (session?.user as ExtendedUser | undefined)?.role === "admin";
  // The teacher's name opens their profile; recorded for its back button.
  const origin = useOriginParam();
  const studentCount = (studentClasses || []).filter(
    (sc) => sc.classId === cls.id
  ).length;

  const [isMobile, setIsMobile] = useState(false);
  const [enrollOpen, setEnrollOpen] = useState(false);

  useEffect(() => {
    const updateIsMobile = () => {
      setIsMobile(window.innerWidth < 768);
    };
    updateIsMobile();
    window.addEventListener("resize", updateIsMobile);
    return () => window.removeEventListener("resize", updateIsMobile);
  }, []);

  const handleTakeAttendance = () => {
    const from = origin.startsWith("?") ? origin.slice(1) : origin;
    router.push(`/attendance?classId=${cls.id}&${from}`);
  };

  const menuItems = (
    <>
      <ViewDetailsModal
        cls={cls}
        program={program}
        studentClasses={studentClasses}
        inMenu={!isMobile}
      />
      <ViewStudentsModal
        cls={cls}
        studentClasses={studentClasses}
        students={students}
        inMenu={!isMobile}
        onEnroll={() => setEnrollOpen(true)}
        canManage={canManage}
      />
      <EditClassModal
        cls={cls}
        onSuccess={onClassChange}
        inMenu={!isMobile}
      />
      <AddStudentModal
        cls={cls}
        onSuccess={onClassChange}
        trigger={
          isMobile ? (
            <Button variant="ghost" className="w-full justify-start">
              <User className="h-4 w-4 mr-2" />
              New Student
            </Button>
          ) : undefined
        }
      />
      {canManage &&
        (isMobile ? (
          <Button
            variant="ghost"
            className="w-full justify-start"
            onClick={() => setEnrollOpen(true)}
          >
            <UserPlus className="h-4 w-4 mr-2" />
            Enroll Students
          </Button>
        ) : (
          <DropdownMenuItem
            onSelect={(e) => e.preventDefault()}
            onClick={() => setEnrollOpen(true)}
            className="cursor-pointer"
          >
            <UserPlus className="h-4 w-4 mr-2" />
            Enroll Students
          </DropdownMenuItem>
        ))}
    </>
  );

  return (
    <>
      <Card
        className={`relative group ${
          isSelected ? "border-primary ring-2 ring-primary/20" : ""
        }`}
      >
      {/* Selection checkbox */}
      <div className="absolute top-3 right-3 z-10">
        <Checkbox
          checked={isSelected}
          onCheckedChange={() => onSelect?.(cls.id)}
        />
      </div>

      <CardHeader className="pb-4">
        <CardTitle className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div>
              <p className="text-lg font-semibold">{cls.name}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                {program && (
                  <Badge variant="outline" className="text-primary" title={program.name}>
                    {program.name}
                  </Badge>
                )}
                <Badge variant="secondary">
                  {studentCount} student{studentCount !== 1 ? "s" : ""}
                </Badge>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isMobile ? (
              <Drawer>
                <DrawerTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Class actions">
                    <MoreVertical />
                  </Button>
                </DrawerTrigger>
                <DrawerContent className="mx-auto max-h-[95vh] w-full">
                  <DrawerHeader>
                    <DrawerTitle>Actions</DrawerTitle>
                  </DrawerHeader>
                  <div className="p-4 space-y-2">{menuItems}</div>
                </DrawerContent>
              </Drawer>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Class actions">
                    <MoreVertical />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {menuItems}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-2 relative z-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-lg border bg-muted/40 p-3">
            <p className="text-xs font-medium text-muted-foreground">
              Teacher
            </p>
            <p className="mt-0.5 truncate text-sm font-semibold">
              <Link
                href={`/teachers/${cls.teacherId}${origin}`}
                className="outline-none transition-colors hover:text-primary focus-visible:underline"
              >
                {cls.teacher}
              </Link>
            </p>
          </div>

          <div className="rounded-lg border bg-muted/40 p-3">
            <p className="text-xs font-medium text-muted-foreground">
              Schedule
            </p>
            <p className="mt-0.5 truncate text-sm font-semibold">
              {formatTimeRange(cls.time, cls.endTime)}
            </p>
          </div>
        </div>

        <div className="rounded-lg border bg-muted/40 p-3">
          <p className="text-xs font-medium text-muted-foreground">
            Duration
          </p>
          <p className="mt-0.5 text-sm font-semibold">
            {new Date(cls.startDate).toLocaleDateString()} -
            {cls.endDate &&
              ` ${new Date(cls.endDate).toLocaleDateString()}`}
          </p>
        </div>

        <div className="pt-2">
          <Button className="w-full" onClick={handleTakeAttendance}>
            <CheckCircle />
            Take Attendance
          </Button>
        </div>
      </CardContent>
      </Card>
      <EnrollStudentModal
        open={enrollOpen}
        onOpenChange={setEnrollOpen}
        classId={cls.id}
        className={cls.name}
        onSuccess={onClassChange}
      />
    </>
  );
}

// Empty State Component — delegates to the shared EmptyState so the classes
// grid matches every other page (offline keeps its destructive tint + wording).
function EmptyState({ isOffline = false }: { isOffline?: boolean }) {
  if (isOffline) {
    return (
      <div className="col-span-full">
        <SharedEmptyState
          icon={WifiOff}
          title="No Internet Connection"
          description="Unable to load classes. Please check your internet connection and try again."
        />
      </div>
    );
  }

  return (
    <div className="col-span-full">
      <SharedEmptyState
        icon={BookOpen}
        title="No classes yet"
        description="Get started by creating your first class."
      />
    </div>
  );
}

interface ClassesClientProps {
  /** Pre-seeds the search filter, e.g. from a global-search `?q=` jump. */
  initialSearch?: string;
}

export default function ClassesClient({ initialSearch = "" }: ClassesClientProps) {
  const router = useRouter();
  const { data: session } = useSession();
  const isAdmin =
    (session?.user as ExtendedUser | undefined)?.role === "admin";

  // Redirect teachers to attendance page
  useEffect(() => {
    if ((session?.user as ExtendedUser)?.role === "teacher") {
      router.push("/dashboard/attendance");
    }
  }, [session, router]);

  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    // Only run on client side
    if (typeof window !== "undefined") {
      // Set initial state - eslint-disable-next-line react-hooks/exhaustive-deps
      setIsOffline(!navigator.onLine);

      const handleOnline = () => setIsOffline(false);
      const handleOffline = () => setIsOffline(true);

      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);

      return () => {
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      };
    }
  }, []);

  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [addClassOpen, setAddClassOpen] = useState(false);

  const { data: classes = [], isLoading: classesLoading } = useQuery<ClassWithTeacher[]>({
    queryKey: ["/api/classes"],
    queryFn: async () => {
      const res = await fetch("/api/classes", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch classes");
      return res.json();
    },
  });

  const { data: studentClasses = [] } = useQuery<StudentClass[]>({
    queryKey: ["/api/student-classes"],
    queryFn: async () => {
      const res = await fetch("/api/student-classes", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch student classes");
      return res.json();
    },
  });

  const { data: students = [] } = useQuery<Student[]>({
    queryKey: ["/api/students"],
    queryFn: async () => {
      const res = await fetch("/api/students", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch students");
      return res.json();
    },
  });

  const { filters, setFilters, filteredClasses } = useClassFilters(
    classes,
    initialSearch
  );
  const queryClient = useQueryClient();

  const {
    data: programs = [],
    isLoading: programsLoading,
  } = usePrograms();

  const programById = useMemo(() => {
    const map = new Map<string, ProgramWithCount>();
    for (const program of programs) map.set(program.id, program);
    return map;
  }, [programs]);

  // Group the visible classes under program headings when the program
  // filter is "All Programs"; returns null for a flat (filtered) grid.
  const groupedClasses = useMemo(() => {
    // Wait for the program list so categorized classes can't briefly vanish.
    if (filters.program !== "all" || programsLoading) return null;

    const buckets = new Map<string, ClassWithTeacher[]>();
    for (const cls of filteredClasses) {
      const key = cls.programId ?? "none";
      const bucket = buckets.get(key);
      if (bucket) bucket.push(cls);
      else buckets.set(key, [cls]);
    }

    const groups: Array<{ key: string; label: string; classes: ClassWithTeacher[] }> = [];
    const handled = new Set<string>();
    for (const program of programs) {
      const bucket = buckets.get(program.id);
      if (bucket?.length) {
        groups.push({ key: program.id, label: program.name, classes: bucket });
        handled.add(program.id);
      }
    }
    // Defensive: classes referencing programs the list doesn't know about
    // (e.g. the programs request failed) must never disappear from the page.
    for (const [key, bucket] of buckets) {
      if (key !== "none" && !handled.has(key)) {
        groups.push({
          key,
          label: programById.get(key)?.name ?? "Program",
          classes: bucket,
        });
      }
    }
    const uncategorized = buckets.get("none");
    if (uncategorized?.length) {
      groups.push({
        key: "none",
        label: "Uncategorized",
        classes: uncategorized,
      });
    }
    return groups;
  }, [filteredClasses, filters.program, programs, programsLoading, programById]);

  // Selection handlers
  const handleSelectClass = (classId: string) => {
    setSelectedClassIds(prev =>
      prev.includes(classId)
        ? prev.filter(id => id !== classId)
        : [...prev, classId]
    );
  };

  const handleSelectAll = () => {
    if (selectedClassIds.length === filteredClasses.length) {
      setSelectedClassIds([]);
    } else {
      setSelectedClassIds(filteredClasses.map(cls => cls.id));
    }
  };

  const handleClassChange = () => {
    // Invalidate and refetch classes, programs (class counts), and studentClasses
    queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
    queryClient.invalidateQueries({ queryKey: ["/api/programs"] });
    queryClient.invalidateQueries({ queryKey: ["/api/student-classes"] });
  };

  const handleClassAdded = () => {
    // Invalidate and refetch classes, programs (class counts), and studentClasses
    queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
    queryClient.invalidateQueries({ queryKey: ["/api/programs"] });
    queryClient.invalidateQueries({ queryKey: ["/api/student-classes"] });
  };

  // Bulk delete handler
  const handleBulkDelete = async () => {
    setIsDeleting(true);
    try {
      const response = await fetch("/api/classes/bulk-delete", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ids: selectedClassIds }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Failed to delete classes");
      }

      // Optimistically update the cache
      queryClient.setQueryData<ClassWithTeacher[]>(["/api/classes"], (oldClasses) =>
        oldClasses ? oldClasses.filter((c) => !selectedClassIds.includes(c.id)) : []
      );

      // Invalidate notifications and program class counts
      queryClient.invalidateQueries({ queryKey: ["/api/programs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success(`Successfully deleted ${selectedClassIds.length} class${selectedClassIds.length > 1 ? "es" : ""}`);
      setSelectedClassIds([]);
      setIsBulkDeleteModalOpen(false);
    } catch (error) {
      queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
      toast.error(humanizeError(error));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <OfflineIndicator />
      <PageHeader
        description="Create and manage your classes, schedules, and rosters"
        actions={
          <>
            {isAdmin && <PromotionSeriesDialog />}
            <Button
              variant="default"
              className="w-full sm:w-auto"
              onClick={() => setAddClassOpen(true)}
            >
              <Plus />
              New Class
            </Button>
          </>
        }
      />
      <AddClassFormContent
        open={addClassOpen}
        onOpenChange={setAddClassOpen}
        onSuccess={handleClassAdded}
      />
      {/* Bulk delete control bar */}
      {selectedClassIds.length > 0 && (
        <div className="sticky top-0 z-30 rounded-lg border bg-background/95 backdrop-blur">
          <div className="flex flex-col items-center justify-between gap-4 px-4 py-3 sm:flex-row sm:space-y-0">
            <div className="flex items-center gap-3">
              <p className="text-sm font-medium">
                {selectedClassIds.length} class{selectedClassIds.length > 1 ? "es" : ""} selected
              </p>
              <Button onClick={handleSelectAll} variant="outline" size="sm">
                Select All Classes
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedClassIds([])}
              >
                Clear Selection
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setIsBulkDeleteModalOpen(true)}
              >
                Delete Selected
              </Button>
            </div>
          </div>
        </div>
      )}

      <ClassFilters
        filters={filters}
        onFiltersChange={setFilters}
        classes={classes}
      />

      {/* Main content: grouped under program headings when "All Programs",
          otherwise a single flat grid */}
      <div className="space-y-8">
        {classesLoading ? (
          <div className="py-4">
            <Loader
              variant="skeleton"
              shape="classes"
              className="max-w-none"
            />
          </div>
        ) : filteredClasses.length === 0 ? (
          <EmptyState isOffline={isOffline} />
        ) : groupedClasses ? (
          groupedClasses.map((group) => (
            <div key={group.key} className="space-y-4">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">{group.label}</h2>
                <Badge variant="secondary">
                  {group.classes.length} class
                  {group.classes.length !== 1 ? "es" : ""}
                </Badge>
              </div>
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {group.classes.map((cls) => (
                  <ClassCard
                    key={cls.id}
                    cls={cls}
                    program={programById.get(cls.programId ?? "")}
                    studentClasses={studentClasses}
                    onClassChange={handleClassChange}
                    isSelected={selectedClassIds.includes(cls.id)}
                    onSelect={handleSelectClass}
                    students={students}
                  />
                ))}
              </div>
            </div>
          ))
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {filteredClasses.map((cls) => (
              <ClassCard
                key={cls.id}
                cls={cls}
                program={programById.get(cls.programId ?? "")}
                studentClasses={studentClasses}
                onClassChange={handleClassChange}
                isSelected={selectedClassIds.includes(cls.id)}
                onSelect={handleSelectClass}
                students={students}
              />
            ))}
          </div>
        )}
      </div>

      {/* Bulk delete confirmation modal */}
      <DeleteConfirmationModal
        isOpen={isBulkDeleteModalOpen}
        onClose={() => setIsBulkDeleteModalOpen(false)}
        onConfirm={handleBulkDelete}
        title="Delete Classes"
        description="Are you sure you want to delete the selected classes? This action cannot be undone and will also remove all attendance records for these classes."
        itemCount={selectedClassIds.length}
        isDeleting={isDeleting}
      />
    </div>
  );
}
