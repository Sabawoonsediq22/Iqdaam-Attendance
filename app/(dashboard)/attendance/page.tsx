"use client";

import {
  useEffect,
  useState,
  useSyncExternalStore,
  Suspense,
} from "react";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { AttendanceBadge } from "@/components/attendance-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  Users,
  CheckCircle,
  XCircle,
  Clock,
  Save,
  Loader2,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import type { ClassWithTeacher, Student, Attendance } from "@/lib/schema";
import AttendanceClassSelector from "@/components/AttendanceClassSelector";
import Link from "next/link";
import { backLabelFor, resolveBackHref, useOriginParam } from "@/hooks/use-origin";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { toast } from "sonner";
import { Loader } from "@/components/loader";
import OfflineIndicator from "@/components/OfflineIndicator";
import { isAfter, startOfDay, format, parseISO } from "date-fns";
import { getStudentAvatarSrc } from "@/lib/utils";
import { parseTime, timeToMinutes } from "@/lib/time";

const LAST_CLASS_STORAGE_KEY = "attendly:last-attendance-class";

const subscribeStorage = (onChange: () => void) => {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
};

/**
 * Remember the last class the admin marked attendance for, so opening the
 * page again lands on that class instead of an empty sheet. Read through
 * useSyncExternalStore so the server snapshot (null) and the hydrated
 * client value differ safely without an effect-driven setState.
 */
function useLastAttendanceClass() {
  return useSyncExternalStore(
    subscribeStorage,
    () => window.localStorage.getItem(LAST_CLASS_STORAGE_KEY),
    () => null
  );
}

/**
 * The class to open after "Save & next". Classes are ordered by schedule, so
 * the next one is the following class at the same start time; when the
 * current class is the last in its time slot, the next time slot is used.
 * The list wraps around so a full pass eventually covers every class.
 */
function findNextClass(
  classes: ClassWithTeacher[],
  currentId: string
): ClassWithTeacher | null {
  if (classes.length < 2) return null;

  const ordered = [...classes].sort((a, b) => {
    const aTime = parseTime(a.time);
    const bTime = parseTime(b.time);
    const aMinutes = aTime ? timeToMinutes(aTime) : Number.MAX_SAFE_INTEGER;
    const bMinutes = bTime ? timeToMinutes(bTime) : Number.MAX_SAFE_INTEGER;
    if (aMinutes !== bMinutes) return aMinutes - bMinutes;
    // Same slot: keep a stable order so repeated clicks advance predictably.
    return a.name.localeCompare(b.name);
  });

  const index = ordered.findIndex((cls) => cls.id === currentId);
  if (index === -1) return ordered[0] ?? null;
  return ordered[(index + 1) % ordered.length] ?? null;
}

function AttendancePageContent() {
  // Class explicitly chosen in the UI (null = nothing picked yet)
  const [pickedClass, setPickedClass] = useState<string | null>(null);
  // Local "today", not UTC: toISOString() would file attendance taken between
  // 00:00–04:30 in +04:30 (Kabul) under yesterday's date.
  const [selectedDate, setSelectedDate] = useState<string>(
    format(new Date(), "yyyy-MM-dd")
  );
  const [localAttendance, setLocalAttendance] = useState<
    Record<string, "present" | "absent" | "late">
  >({});
  // Which class + date the pending (unsaved) marks were made for. Initialised
  // to the starting state — no class resolves on the first render, so there
  // are no marks to drop at that point.
  const [marksContext, setMarksContext] = useState({
    classId: "",
    date: selectedDate,
  });
  // Bumped whenever pending marks are dropped — the toast itself fires from
  // an effect below, since side effects aren't safe during render.
  const [discardCount, setDiscardCount] = useState(0);
  // Which save button started the in-flight request, so only that button shows
  // a spinner (both used to spin because they shared the mutation state).
  const [saveIntent, setSaveIntent] = useState<"save" | "next" | null>(null);

  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  // Keeps ?classId= so returning to this page restores the selected class.
  const origin = useOriginParam(searchParams.toString());
  const backLabel = backLabelFor(searchParams, "");
  const backHref = resolveBackHref(searchParams, "/classes");
  const showBackToClasses = backLabel === "Back to Classes";

  const { data: allClasses = [] } = useQuery<ClassWithTeacher[]>({
    queryKey: ["/api/classes"],
  });

  // Use all classes for attendance (no status filtering needed)
  const classes = allClasses;
  const lastClassId = useLastAttendanceClass();

  // Class to show: an explicit user pick wins, then the class from the URL
  // (?classId=...), then the class last marked — each applied only once the
  // roster has loaded and that class really exists. Derived during render
  // rather than synced inside an effect, so there is no extra render pass
  // and no stale value.
  const urlClassId = searchParams.get("classId") ?? "";
  const selectedClass =
    pickedClass ??
    (urlClassId && classes.some((cls) => cls.id === urlClassId)
      ? urlClassId
      : lastClassId && classes.some((cls) => cls.id === lastClassId)
      ? lastClassId
      : "");

  // A class arriving through a deep link becomes the new "last class" so the
  // next visit without a query string lands there too. Side effect only —
  // no state is written here.
  useEffect(() => {
    if (urlClassId && classes.some((cls) => cls.id === urlClassId)) {
      try {
        window.localStorage.setItem(LAST_CLASS_STORAGE_KEY, urlClassId);
      } catch {
        // localStorage can be unavailable (private mode); memory still works.
      }
    }
  }, [urlClassId, classes]);

  const handleClassChange = (classId: string) => {
    setPickedClass(classId);
    try {
      window.localStorage.setItem(LAST_CLASS_STORAGE_KEY, classId);
    } catch {
      // ignore
    }
  };

  // The class on screen (undefined until one resolves) and its start date —
  // attendance for a class can only be recorded from that date onward.
  const selectedClassData = classes.find((c) => c.id === selectedClass);
  const classStartDate = selectedClassData?.startDate;

  // Keep the picked date inside the class's allowed range: when it falls
  // before the class starts (typed manually, or the class picked after the
  // date), snap it forward to the start date. Done while rendering — the
  // committed state is therefore always within range, no effect needed.
  if (selectedDate && classStartDate && selectedDate < classStartDate) {
    setSelectedDate(classStartDate);
  }

  // Pending marks only apply to the class + date they were made for. When
  // either changes (class picked, date moved, date clamped above), drop them
  // — otherwise saving would file them under the new class/date, and they
  // would override the new date's records in the student list. Render-time
  // sync like the clamp, so the committed state is always consistent.
  if (
    marksContext.classId !== selectedClass ||
    marksContext.date !== selectedDate
  ) {
    setMarksContext({ classId: selectedClass, date: selectedDate });
    if (Object.keys(localAttendance).length > 0) {
      setLocalAttendance({});
      setDiscardCount((count) => count + 1);
    }
  }

  // A class/date switch discards any unsaved marks — surface it so the loss
  // doesn't go unnoticed (keyed off the counter, so it fires exactly once
  // per real drop, never on mount).
  useEffect(() => {
    if (discardCount > 0) {
      toast.info("Unsaved attendance changes discarded", {
        description: "Marks don't carry over when you switch class or date.",
      });
    }
  }, [discardCount]);

  const { data: students = [], isLoading: isStudentsLoading } = useQuery<
    Student[]
  >({
    queryKey: ["/api/students", { classId: selectedClass }],
    queryFn: async () => {
      if (!selectedClass) return [];
      const res = await fetch(`/api/students?classId=${selectedClass}`);
      if (!res.ok) throw new Error("Failed to fetch students");
      return res.json();
    },
    enabled: !!selectedClass,
  });

  // Derive dropdown values from selected date
  const derivedDay = selectedDate
    ? [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ][new Date(selectedDate).getDay()]
    : null;

  const { data: attendance = [] } = useQuery<Attendance[]>({
    queryKey: [
      "/api/attendance",
      {
        classId: selectedClass,
        date: selectedDate,
      },
    ],
    queryFn: async () => {
      if (!selectedClass || !selectedDate) return [];
      const res = await fetch(
        `/api/attendance?classId=${selectedClass}&date=${selectedDate}`
      );
      if (!res.ok) throw new Error("Failed to fetch attendance");
      return res.json();
    },
    enabled: !!selectedClass && !!selectedDate,
  });

  const saveAttendanceMutation = useMutation({
    mutationFn: async (
      attendanceData: Array<{
        studentId: string;
        classId: string;
        date: string;
        status: string;
      }>
    ) => {
      const response = await fetch("/api/attendance", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(attendanceData),
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to save attendance");
      }
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });
      queryClient.invalidateQueries({
        queryKey: ["/api/dashboard/attention"],
      });
      setLocalAttendance({});

      toast.success(
        isAttendanceAlreadyTaken
          ? "Attendance records have been updated successfully"
          : "Attendance records have been saved successfully"
      );
    },
    onError: (error) => {
      toast.error(error.message || "Failed to save attendance records");
    },
  });

  const handleStatusChange = (
    studentId: string,
    status: "present" | "absent" | "late"
  ) => {
    setLocalAttendance((prev) => ({
      ...prev,
      [studentId]: status,
    }));
  };

  const handleBulkStatusChange = (status: "present" | "absent" | "late") => {
    const newAttendance: Record<string, "present" | "absent" | "late"> = {};
    students.forEach((student) => {
      newAttendance[student.id] = status;
    });
    setLocalAttendance((prev) => ({
      ...prev,
      ...newAttendance,
    }));
  };

  const handleSaveAttendance = async (advanceToNextClass = false) => {
    if (!selectedClass || !selectedDate) return;

    // Check if the selected date is in the future
    const selectedDateObj = selectedDate ? new Date(selectedDate) : new Date();
    if (isAfter(startOfDay(selectedDateObj), startOfDay(new Date()))) {
      toast.error("Future Date Not Allowed", {
        description:
          "You cannot take attendance for future dates. Please select today or a past date.",
      });
      return;
    }

    // Attendance cannot be recorded before the class's start date (the date
    // input's min and the render-time clamp already prevent this — this
    // guard keeps the rule enforced if either ever changes).
    if (classStartDate && selectedDate < classStartDate) {
      toast.error("Class Hasn't Started Yet", {
        description: `Attendance for this class can only be taken from ${format(
          parseISO(classStartDate),
          "MMMM d, yyyy"
        )}.`,
      });
      return;
    }

    // Check if attendance has already been taken for this date/class
    if (isAttendanceAlreadyTaken && !hasPendingChanges) {
      toast.error("Attendance Already Taken", {
        description:
          "The attendance sheet for this class has already been taken for the selected date.",
      });
      return;
    }

    const attendanceData = Object.entries(localAttendance).map(
      ([studentId, status]) => ({
        studentId,
        classId: selectedClass,
        date: selectedDate,
        status,
      })
    );

    if (attendanceData.length === 0) {
      toast.info("No Changes", {
        description: "No attendance changes to save",
      });
      return;
    }

    setSaveIntent(advanceToNextClass ? "next" : "save");
    try {
      await saveAttendanceMutation.mutateAsync(attendanceData);
    } catch {
      // onError already showed the reason; don't advance on a failed save.
      return;
    } finally {
      setSaveIntent(null);
    }

    // "Save & next" advances to the next class in schedule order (same start
    // time first, then the following time slot) and resets the date to today,
    // so an admin can work through every class in one flow.
    if (advanceToNextClass) {
      const nextClass = findNextClass(classes, selectedClass);
      if (nextClass && nextClass.id !== selectedClass) {
        handleClassChange(nextClass.id);
        setSelectedDate(format(new Date(), "yyyy-MM-dd"));
      }
    }
  };

  const isSavingAttendance = saveAttendanceMutation.isPending;
  const isSavingCurrent = isSavingAttendance && saveIntent === "save";
  const isSavingNext = isSavingAttendance && saveIntent === "next";
  const hasPendingChanges = Object.keys(localAttendance).length > 0;
  const isAttendanceAlreadyTaken = attendance.length > 0;
  const isFutureDate = selectedDate
    ? isAfter(startOfDay(new Date(selectedDate)), startOfDay(new Date()))
    : false;

  const getStudentAttendance = (studentId: string) => {
    // First check local changes, then fall back to server data
    if (localAttendance[studentId]) {
      return { status: localAttendance[studentId] } as Attendance;
    }
    return attendance.find((a) => a.studentId === studentId);
  };

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const getBorderClass = (status?: string) => {
    switch (status) {
      case "present":
        return "border-success";
      case "absent":
        return "border-destructive";
      case "late":
        return "border-warning";
      default:
        return "border-border";
    }
  };

  return (
    <TooltipProvider>
      <div className="space-y-6">
        {showBackToClasses && (
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
            {backLabel}
          </Link>
        )}
        <OfflineIndicator />
        <PageHeader description="Mark student attendance for classes" />

        <div className="flex flex-col gap-3 sm:flex-row rounded-lg border bg-muted/30 p-3 sm:p-4">
          {/* Class Selector */}
          <div className="min-w-0 sm:w-64 sm:flex-none">
            <AttendanceClassSelector
              classes={classes}
              selectedClass={selectedClass}
              onClassChange={handleClassChange}
            />
          </div>

          {/* Date Input */}
          <div className="min-w-0 space-y-2 sm:w-48 sm:flex-none">
            <Label htmlFor="attendance-date">Date</Label>
            <Input
              id="attendance-date"
              type="date"
              value={selectedDate}
              min={classStartDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full"
            />
          </div>
        </div>

        {selectedClass && selectedClassData ? (
          <Card className="shadow">
            <CardHeader>
              <div className="flex sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="flex items-center gap-2">
                    <Users className="h-5 w-5 shrink-0" />
                    <Tooltip open={isAttendanceAlreadyTaken}>
                      <TooltipTrigger asChild>
                        <span className="truncate">
                          {selectedClassData.name}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        className="bg-destructive text-destructive-foreground border-destructive"
                      >
                        <p className="text-xs font-medium">Attendance Taken</p>
                      </TooltipContent>
                    </Tooltip>
                  </CardTitle>
                  <p className="text-sm text-muted-foreground mt-1">
                    {derivedDay ? derivedDay + ", " : ""}
                    {selectedDate
                      ? (() => {
                          try {
                            return format(
                              new Date(selectedDate),
                              "MMMM d, yyyy"
                            );
                          } catch {
                            return "Invalid date";
                          }
                        })()
                      : "Select a date"}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Badge variant="secondary">
                    {students.length} students
                  </Badge>
                </div>
              </div>
            </CardHeader>
            {isStudentsLoading ? (
              <CardContent className="py-12">
                <Loader
                  variant="skeleton"
                  shape="attendance-tiles"
                  className="max-w-none"
                />
              </CardContent>
            ) : students.length === 0 ? (
              <CardContent>
                <EmptyState
                  bare
                  icon={Users}
                  title="No students found in this class"
                  description="Add students to this class to start taking attendance"
                />
              </CardContent>
            ) : (
              <CardContent>
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/20 p-2">
                  <span className="px-1 text-xs font-medium text-muted-foreground">
                    Mark all:
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleBulkStatusChange("present")}
                    disabled={students.length === 0}
                  >
                    <CheckCircle className="text-success" />
                    Present
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleBulkStatusChange("late")}
                    disabled={students.length === 0}
                  >
                    <Clock className="text-warning" />
                    Late
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleBulkStatusChange("absent")}
                    disabled={students.length === 0}
                  >
                    <XCircle className="text-destructive" />
                    Absent
                  </Button>
                </div>
                <div className="grid lg:grid-cols-2 gap-3 sm:gap-4">
                  {students.map((student) => {
                    const studentAttendance = getStudentAttendance(student.id);
                    return (
                      <div
                        key={student.id}
                        className={`flex items-center gap-3 sm:gap-4 rounded-lg border bg-card p-3 sm:p-4 transition-colors hover:bg-card/50 ${getBorderClass(
                          studentAttendance?.status
                        )}`}
                      >
                        {/* Student Avatar — opens the profile page */}
                        <Link
                          href={`/students/${student.id}${origin}`}
                          aria-label={`Open ${student.name}'s profile`}
                          className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Avatar className="h-12 w-12 sm:h-14 sm:w-14 md:h-16 md:w-16 ring-2 ring-muted transition-colors hover:ring-primary/50">
                            <AvatarImage
                              src={getStudentAvatarSrc(student.avatar, student.gender)}
                              alt={student.name}
                            />
                            <AvatarFallback className="text-sm font-semibold bg-primary/10 text-primary">
                              {getInitials(student.name)}
                            </AvatarFallback>
                          </Avatar>
                        </Link>

                        {/* Student Information */}
                        <div className="flex-1 min-w-0">
                          <h3 className="text-sm font-semibold leading-tight truncate">
                            <Link
                              href={`/students/${student.id}${origin}`}
                              className="outline-none transition-colors hover:text-primary focus-visible:underline"
                            >
                              {student.name}
                            </Link>
                          </h3>
                          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed truncate">
                            {student.fatherName}
                          </p>
                          <p className="text-xs text-muted-foreground/80 leading-relaxed truncate">
                            {student.phone || "No phone"}
                          </p>
                        </div>

                        {/* Attendance Status */}
                        <div className="shrink-0 hidden sm:block">
                          {studentAttendance && (
                            <AttendanceBadge
                              status={
                                studentAttendance.status as
                                  | "present"
                                  | "absent"
                                  | "late"
                              }
                              compact
                            />
                          )}
                        </div>

                        {/* Attendance Action Buttons */}
                        <div className="flex gap-1 shrink-0">
                          <Button
                            size="icon"
                            variant={
                              studentAttendance?.status === "present"
                                ? "default"
                                : "outline"
                            }
                            onClick={() =>
                              handleStatusChange(student.id, "present")
                            }
                            className="hover:scale-105 transition-transform"
                            title="Mark Present"
                          >
                            <CheckCircle />
                          </Button>
                          <Button
                            size="icon"
                            variant={
                              studentAttendance?.status === "late"
                                ? "default"
                                : "outline"
                            }
                            onClick={() =>
                              handleStatusChange(student.id, "late")
                            }
                            className="hover:scale-105 transition-transform"
                            title="Mark Late"
                          >
                            <Clock />
                          </Button>
                          <Button
                            size="icon"
                            variant={
                              studentAttendance?.status === "absent"
                                ? "destructive"
                                : "outline"
                            }
                            onClick={() =>
                              handleStatusChange(student.id, "absent")
                            }
                            className="hover:scale-105 transition-transform"
                            title="Mark Absent"
                          >
                            <XCircle />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            )}

            {/* Save Attendance Buttons */}
            <div className="flex flex-col sm:flex-row justify-center items-center gap-3 py-6 border-t">
              <Button
                onClick={() => handleSaveAttendance(false)}
                disabled={
                  !hasPendingChanges || isSavingAttendance || isFutureDate
                }
                size="lg"
              >
                {isSavingCurrent ? <Loader2 className="animate-spin" /> : <Save />}
                {isFutureDate
                  ? "Future Date Not Allowed"
                  : isSavingCurrent
                  ? "Saving..."
                  : hasPendingChanges
                  ? isAttendanceAlreadyTaken
                    ? "Update Attendance"
                    : "Save Attendance"
                  : "All Changes Saved"}
              </Button>
              <Button
                variant="outline"
                onClick={() => handleSaveAttendance(true)}
                disabled={
                  !hasPendingChanges ||
                  isSavingAttendance ||
                  isFutureDate ||
                  classes.length <= 1
                }
                size="lg"
              >
                {isSavingNext ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <ArrowRight />
                )}
                {isSavingNext ? "Saving..." : "Save & next class"}
              </Button>
            </div>
          </Card>
        ) : selectedClass ? (
          <Card>
            <CardContent className="py-12">
              <Loader
                variant="skeleton"
                shape="attendance-card"
                className="max-w-none"
              />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </TooltipProvider>
  );
}

export default function AttendancePage() {
  return (
    <Suspense
      fallback={
        <Loader variant="skeleton" shape="attendance" className="max-w-none" />
      }
    >
      <AttendancePageContent />
    </Suspense>
  );
}
