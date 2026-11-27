"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/empty-state";
import { Loader } from "@/components/loader";
import { DetailRow } from "@/components/detail-row";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import EditStudentModal from "@/components/EditStudentModal";
import EditFeeModal from "@/components/EditFeeModal";
import EnrollStudentModal from "@/components/EnrollStudentModal";
import { StudentAvatarDialog } from "@/components/student-avatar-dialog";
import ReceiptHistory from "@/components/ReceiptHistory";
import { ReceiptPreview, type ReceiptDetails } from "@/components/ReceiptPreview";
import { StudentExamHistory } from "@/components/exams/student-exam-history";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import {
  backLabelFor,
  resolveBackHref,
  useOriginParam,
} from "@/hooks/use-origin";
import { toast } from "sonner";
import { cn, getInitials, getStudentAvatarSrc } from "@/lib/utils";
import type {
  Attendance,
  ClassWithTeacher,
  Student,
  StudentClass,
} from "@/lib/schema";
import {
  eachDayOfInterval,
  endOfMonth,
  format,
  parseISO,
  startOfMonth,
} from "date-fns";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CalendarCheck,
  Camera,
  Clock,
  Edit,
  Hash,
  KeyRound,
  Loader2,
  Mail,
  PencilIcon,
  Phone,
  Search,
  Trash2,
  User,
  UserMinus,
  UserPlus,
  Users,
  Wallet,
  Printer,
} from "lucide-react";

/** Student detail adds the generated portal credential to the public fields. */
type StudentProfile = Student & { portalPassword?: string | null };

/** A fee row as returned by GET /api/fees?studentId= (dates are strings). */
type FeeWithDetails = {
  id: string;
  studentId: string;
  classId: string;
  feeToBePaid: string;
  feePaid: string | null;
  discount: string | null;
  feeUnpaid: string | null;
  paymentDate: Date | null;
  createdAt: Date;
  studentName: string;
  fatherName: string;
  className: string;
  teacherName: string;
};

type RawFee = Omit<FeeWithDetails, "createdAt" | "paymentDate"> & {
  createdAt: string;
  paymentDate: string | null;
};

/** Receipt row from GET /api/receipts?studentId= — ReceiptDetails plus the
 *  owning fee, used to decide which fee rows get a Print button. */
type ReceiptRow = ReceiptDetails & { feeId: string };

/** Session user shape as the app uses it (next-auth types it loosely). */
interface ExtendedUser {
  id: string;
  email: string;
  name: string;
  role: string;
  isApproved: boolean;
  status: string;
  image?: string;
}

/* Status tokens aligned with the app's attendance palette */
const statusTile: Record<string, string> = {
  present:
    "border-attendance-present/30 bg-attendance-present/10 text-attendance-present",
  absent: "border-attendance-absent/30 bg-attendance-absent/10 text-attendance-absent",
  late: "border-attendance-late/30 bg-attendance-late/10 text-attendance-late",
};

const statusDot: Record<string, string> = {
  present: "bg-attendance-present",
  absent: "bg-attendance-absent",
  late: "bg-attendance-late",
};

const placeholder = (
  <span className="italic text-muted-foreground">Not provided</span>
);

/** Small stat tile for the attendance summary. */
function StatTile({
  label,
  value,
  dot,
}: {
  label: string;
  value: string | number;
  dot: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-2">
        <span className={cn("size-2 shrink-0 rounded-full", dot)} />
        <p className="truncate text-xs font-medium text-muted-foreground">
          {label}
        </p>
      </div>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/** Minimal label-above-value field used in the fee rows. */
function InfoField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-0.5 truncate text-sm font-medium">{children}</div>
    </div>
  );
}

/**
 * Student profile page — the counterpart of /teachers/[id].
 *
 * Clicking a student card navigates here instead of opening a modal: the URL
 * is shareable and refresh-safe, the browser back button returns to the list,
 * and the record renders straight from the shared ["/api/students"] cache.
 * Carries everything the old details modal exposed (info, attendance calendar
 * + distribution, fee management) in a single scrollable page.
 */
export default function StudentProfilePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Enrollment is admin-only on the API, so the actions stay hidden otherwise.
  const { data: session } = useSession();
  const isAdmin = (session?.user as ExtendedUser | undefined)?.role === "admin";

  // Where this profile was opened from — drives the back button and is passed
  // on to the profiles linked from here (teacher names) so the chain survives.
  const searchParams = useSearchParams();
  const backHref = resolveBackHref(searchParams, "/students");
  const backLabel = backLabelFor(searchParams, "Back to Students");
  const origin = useOriginParam(searchParams.toString());

  const {
    data: students = [],
    isLoading,
    isError,
    refetch,
  } = useQuery<Student[]>({ queryKey: ["/api/students"] });

  const student = students.find((item) => item.id === id);

  // The credential is only returned by the detail endpoint, not the list.
  const { data: studentDetail } = useQuery<StudentProfile>({
    queryKey: ["/api/students", id, "detail"],
    enabled: Boolean(student),
    queryFn: async () => {
      const res = await fetch(`/api/students/${id}`);
      if (!res.ok) throw new Error("Failed to fetch student details");
      return res.json();
    },
  });

  const { data: classes = [], isLoading: classesLoading } = useQuery<
    ClassWithTeacher[]
  >({
    queryKey: ["/api/classes"],
  });
  const { data: studentClasses = [] } = useQuery<StudentClass[]>({
    queryKey: ["/api/student-classes"],
  });

  const {
    data: attendance = [],
    isError: attendanceError,
    refetch: refetchAttendance,
  } = useQuery<Attendance[]>({
    queryKey: ["/api/attendance", id],
    enabled: Boolean(student),
    queryFn: async () => {
      const res = await fetch(`/api/attendance?studentId=${id}`);
      if (!res.ok) throw new Error("Failed to fetch attendance");
      return res.json();
    },
  });

  const {
    data: fees = [],
    isError: feesError,
    refetch: refetchFees,
  } = useQuery<FeeWithDetails[]>({
    queryKey: ["/api/fees", id],
    enabled: Boolean(student),
    queryFn: async () => {
      const res = await fetch(`/api/fees?studentId=${id}`);
      if (!res.ok) throw new Error("Failed to fetch fees");
      const data: RawFee[] = await res.json();
      return data.map((fee) => ({
        ...fee,
        createdAt: new Date(fee.createdAt),
        paymentDate: fee.paymentDate ? new Date(fee.paymentDate) : null,
      }));
    },
  });

  const {
    data: receipts = [],
  } = useQuery<ReceiptRow[]>({
    // Same key as ReceiptHistory: shared cache, refreshed by the same
    // invalidations (e.g. when EditFeeModal records a new receipt).
    queryKey: ["/api/receipts", id],
    enabled: Boolean(student),
    queryFn: async () => {
      const res = await fetch(`/api/receipts?studentId=${id}`);
      if (!res.ok) throw new Error("Failed to fetch receipts");
      return res.json();
    },
  });

  // Fee ids that already have at least one receipt — drives Print button
  // visibility so the button only shows where there is something to print.
  const receiptFeeIds = useMemo(
    () => new Set(receipts.map((receipt) => receipt.feeId)),
    [receipts]
  );

  const [editOpen, setEditOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [removeClassTarget, setRemoveClassTarget] = useState<
    ClassWithTeacher | null
  >(null);
  const [isRemovingClass, setIsRemovingClass] = useState(false);
  const [selectedFee, setSelectedFee] = useState<FeeWithDetails | null>(null);
  const [isEditFeeOpen, setIsEditFeeOpen] = useState(false);
  const [receiptPreview, setReceiptPreview] = useState<ReceiptDetails | null>(
    null
  );
  const [receiptOpen, setReceiptOpen] = useState(false);
  // Tracks which fee's receipt is being fetched, so only that panel's Print
  // button shows the loading spinner.
  const [loadingReceiptFeeId, setLoadingReceiptFeeId] = useState<string | null>(
    null
  );
  const [selectedMonth, setSelectedMonth] = useState<Date>(
    startOfMonth(new Date())
  );
  const [selectedClass, setSelectedClass] = useState("");

  const enrolledClasses = useMemo(
    () =>
      studentClasses
        .filter((sc) => sc.studentId === id)
        .map((sc) => classes.find((cls) => cls.id === sc.classId))
        .filter((cls): cls is ClassWithTeacher => Boolean(cls)),
    [studentClasses, classes, id]
  );

  // Effective selected class: user selection or the first enrollment
  const effectiveSelectedClass =
    selectedClass ||
    (enrolledClasses.length > 0 ? enrolledClasses[0].id : "");

  // Start date of the class the attendance view is scoped to — days before
  // it can never hold a record, so the calendar shows them as N/A instead of
  // an empty "No record" tile.
  const selectedClassStartDate = enrolledClasses.find(
    (cls) => cls.id === effectiveSelectedClass
  )?.startDate;
  const classStartLabel = selectedClassStartDate
    ? format(parseISO(selectedClassStartDate), "MMM d, yyyy")
    : "";

  const getClassName = (classId: string) =>
    classes.find((c) => c.id === classId)?.name ?? "Unknown Class";

  const handleDelete = async () => {
    if (!student) return;
    setIsDeleting(true);
    try {
      const response = await fetch(`/api/students/${student.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new ApiError(body?.error || "Failed to delete student");
      }

      queryClient.invalidateQueries({ queryKey: ["/api/students"] });
      queryClient.invalidateQueries({ queryKey: ["/api/classes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      queryClient.invalidateQueries({ queryKey: ["/api/student-classes"] });
      queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
      queryClient.invalidateQueries({
        queryKey: ["/api/notifications/unread"],
      });

      toast.success("Student deleted successfully");
      router.push("/students");
    } catch (error) {
      toast.error(humanizeError(error));
      setIsDeleting(false);
    }
  };

  /**
   * Unenrolling deletes only the student_classes link — attendance, fees and
   * the student record itself stay on file, so re-enrolling later is lossless.
   */
  const handleRemoveFromClass = async () => {
    if (!removeClassTarget) return;
    setIsRemovingClass(true);
    try {
      const response = await fetch("/api/student-classes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId: id, classId: removeClassTarget.id }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new ApiError(
          body.error || "Failed to remove student from class"
        );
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

      // The class selector at the top must not keep pointing at a dropped class.
      setSelectedClass((current) =>
        current === removeClassTarget.id ? "" : current
      );
      toast.success(
        `Removed ${student?.name ?? "student"} from ${removeClassTarget.name}.`
      );
      setRemoveClassTarget(null);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setIsRemovingClass(false);
    }
  };

  /**
   * Opens the latest receipt for a fee in the print preview. Fees only get a
   * receipt once a payment was recorded, so an empty result is surfaced as a
   * toast instead of an empty dialog.
   */
  const openReceiptPreview = async (feeId: string) => {
    setLoadingReceiptFeeId(feeId);
    try {
      const res = await fetch(`/api/receipts?feeId=${feeId}`);
      if (!res.ok) throw new Error("Failed to fetch receipts");
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        setReceiptPreview(data[0]); // newest first from the API
        setReceiptOpen(true);
      } else {
        toast.info("No receipt yet — record a payment first.");
      }
    } catch {
      toast.error(humanizeError(new Error("Failed to load receipt")));
    } finally {
      setLoadingReceiptFeeId(null);
    }
  };

  /* ---------- attendance computations (scoped to month + class) ---------- */

  const monthlyAttendance = useMemo(() => {
    const start = startOfMonth(selectedMonth);
    const end = endOfMonth(selectedMonth);
    return eachDayOfInterval({ start, end }).map((date) => {
      const dateStr = format(date, "yyyy-MM-dd");
      const record = attendance.find(
        (a) => a.classId === effectiveSelectedClass && a.date === dateStr
      );
      return {
        date,
        dateStr,
        status: record?.status || null,
        // The class hadn't started yet — attendance can't exist for it.
        beforeStart: Boolean(
          selectedClassStartDate && dateStr < selectedClassStartDate
        ),
        dayName: format(date, "EEE"),
        dayNumber: format(date, "d"),
      };
    });
  }, [attendance, effectiveSelectedClass, selectedMonth, selectedClassStartDate]);

  const monthlyStats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    for (const day of monthlyAttendance) {
      // Fridays are the weekend and hidden on the calendar — exclude them
      // here too, so the stats never count a tile that isn't visible.
      if (day.date.getDay() === 5) continue;
      if (day.status === "present") present += 1;
      else if (day.status === "absent") absent += 1;
      else if (day.status === "late") late += 1;
    }
    return { present, absent, late, total: present + absent + late };
  }, [monthlyAttendance]);

  // Late days count as half attendance, scoped to the selected month + class
  const monthlyRate = monthlyStats.total
    ? Math.round(
        ((monthlyStats.present + monthlyStats.late / 2) / monthlyStats.total) *
          100
      )
    : 0;

  const distributionData = [
    { name: "Present", value: monthlyStats.present, color: "hsl(var(--success))" },
    { name: "Absent", value: monthlyStats.absent, color: "hsl(var(--destructive))" },
    { name: "Late", value: monthlyStats.late, color: "hsl(var(--warning))" },
  ];

  const backButton = (
    <Link
      href={backHref}
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" />
      {backLabel}
    </Link>
  );

  if (isLoading) {
    return (
      <div className="space-y-6">
        {backButton}
        <Loader variant="skeleton" shape="profile" className="max-w-none" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-6">
        {backButton}
        <EmptyState
          icon={Search}
          title="Couldn't load this student"
          description="Something went wrong while fetching the student list. Please try again."
          action={
            <Button variant="outline" onClick={() => refetch()}>
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  if (!student) {
    return (
      <div className="space-y-6">
        {backButton}
        <EmptyState
          icon={Users}
          title="Student not found"
          description="This student may have been deleted, or the link is incorrect."
          action={
            <Button variant="outline" onClick={() => router.push("/students")}>
              Back to Students
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {backButton}

      {/* Hero: identity, status and the page-level actions */}
      <Card className="overflow-hidden">
        <div
          aria-hidden
          className="h-20 bg-linear-to-r from-primary/25 via-primary/10 to-transparent"
        />
        <CardContent className="-mt-12 pb-6">
          <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-end">
            <div className="relative">
              <button
                type="button"
                onClick={() => setViewerOpen(true)}
                aria-label={`View ${student.name}'s profile picture`}
                title="View profile picture"
                className="cursor-zoom-in rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Avatar className="h-24 w-24 ring-4 ring-background shadow-lg">
                  <AvatarImage
                    src={getStudentAvatarSrc(student.avatar, student.gender)}
                    alt={student.name}
                  />
                  <AvatarFallback className="bg-primary/15 text-2xl font-bold text-primary">
                    {getInitials(student.name)}
                  </AvatarFallback>
                </Avatar>
              </button>
              <button
                type="button"
                onClick={() => setAvatarOpen(true)}
                aria-label="Change profile photo"
                title="Change profile photo"
                className="absolute bottom-0 right-0 rounded-full bg-primary p-2 text-primary-foreground shadow-md transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Camera className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="min-w-0 flex-1 text-center sm:pb-1 sm:text-left">
              <h1 className="truncate text-2xl font-bold tracking-tight">
                {student.name}
              </h1>
              <p className="truncate text-sm text-muted-foreground">
                Son/daughter of {student.fatherName}
              </p>
              <div className="mt-2 flex flex-wrap justify-center gap-1.5 sm:justify-start">
                <Badge variant="secondary">{student.gender}</Badge>
                {student.studentId && (
                  <Badge variant="outline">
                    <Hash className="mr-1 h-3 w-3" />
                    <span className="tabular-nums">{student.studentId}</span>
                  </Badge>
                )}
                <Badge variant="outline">
                  {enrolledClasses.length} class
                  {enrolledClasses.length === 1 ? "" : "es"}
                </Badge>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-2 sm:pb-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditOpen(true)}
              >
                <PencilIcon className="mr-2 h-4 w-4" />
                Edit
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Facts */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Contact</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <DetailRow icon={Phone} label="Phone">
              {student.phone || placeholder}
            </DetailRow>
            <DetailRow icon={Mail} label="Email">
              {student.email || placeholder}
            </DetailRow>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Student information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <DetailRow icon={Users} label="Father's name">
              {student.fatherName}
            </DetailRow>
            <DetailRow icon={User} label="Gender">
              {student.gender}
            </DetailRow>
            <DetailRow icon={Hash} label="Student ID">
              {student.studentId ? (
                <span className="tabular-nums">{student.studentId}</span>
              ) : (
                <span className="italic text-muted-foreground">
                  Not assigned
                </span>
              )}
            </DetailRow>
            <DetailRow icon={KeyRound} label="Portal password">
              {studentDetail?.portalPassword ? (
                <span className="font-mono text-sm">
                  {studentDetail.portalPassword}
                </span>
              ) : (
                <span className="italic text-muted-foreground">
                  Not generated
                </span>
              )}
            </DetailRow>
          </CardContent>
        </Card>
      </div>

      {/* Enrolled classes */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <BookOpen className="h-4 w-4 text-primary" aria-hidden />
            Enrolled classes
          </CardTitle>
          <div className="flex items-center gap-2">
            <Badge variant="outline">
              {enrolledClasses.length} class
              {enrolledClasses.length === 1 ? "" : "es"}
            </Badge>
            {isAdmin && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEnrollOpen(true)}
              >
                <UserPlus className="h-4 w-4" />
                Enroll in Class
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {classesLoading ? (
            <Loader
              variant="skeleton"
              shape="class-list"
              className="max-w-none"
            />
          ) : enrolledClasses.length === 0 ? (
            <p className="text-sm italic text-muted-foreground">
              {isAdmin ? (
                <>
                  Not enrolled in any class yet. Use &quot;Enroll in Class&quot;
                  to add this student to an existing class.
                </>
              ) : (
                "Not enrolled in any class yet."
              )}
            </p>
          ) : (
            <ul className="divide-y">
              {enrolledClasses.map((cls) => (
                <li
                  key={cls.id}
                  className="flex items-center gap-2 py-3 transition-colors hover:bg-muted/40 px-2"
                >
                  {/* Not a wrapping <Link>: the teacher name is its own link,
                      and nested anchors are invalid (and break in browsers). */}
                  <div className="min-w-0 flex-1">
                    <Link
                      href="/classes"
                      className="block truncate text-sm font-medium outline-none transition-colors hover:text-primary focus-visible:underline"
                    >
                      {cls.name}
                    </Link>
                    <p className="truncate text-xs text-muted-foreground">
                      Taught by{" "}
                      <Link
                        href={`/teachers/${cls.teacherId}${origin}`}
                        className="outline-none transition-colors hover:text-primary focus-visible:underline"
                      >
                        {cls.teacher}
                      </Link>{" "}
                      · Starts {format(cls.startDate, "MMM d, yyyy")}
                    </p>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" aria-hidden />
                    {cls.time}
                  </span>
                  {isAdmin && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${student.name} from ${cls.name}`}
                      onClick={() => setRemoveClassTarget(cls)}
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                    >
                      <UserMinus className="h-4 w-4" aria-hidden />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Attendance */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarCheck className="h-4 w-4 text-primary" aria-hidden />
            Attendance
          </CardTitle>
          {monthlyStats.total > 0 && (
            <Badge variant="outline">{monthlyRate}% rate</Badge>
          )}
        </CardHeader>
        <CardContent className="space-y-5">
          {attendanceError ? (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4">
              <p className="flex items-center gap-2 text-sm text-destructive">
                <AlertTriangle className="h-4 w-4" aria-hidden />
                Couldn&apos;t load attendance records.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => refetchAttendance()}
              >
                Retry
              </Button>
            </div>
          ) : enrolledClasses.length === 0 ? (
            <p className="text-sm italic text-muted-foreground">
              No attendance to show — this student isn&apos;t enrolled in any
              class yet.
            </p>
          ) : (
            <>
              {/* Filters */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex flex-1 flex-col gap-1">
                  <label
                    htmlFor="attendance-month"
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Month
                  </label>
                  <Input
                    id="attendance-month"
                    type="month"
                    value={format(selectedMonth, "yyyy-MM")}
                    onChange={(e) => {
                      // parseISO treats date-only strings as LOCAL midnight;
                      // new Date("yyyy-MM-01") parses as UTC midnight, which
                      // shifts the grid a day in negative-UTC timezones.
                      const date = parseISO(e.target.value + "-01");
                      if (!isNaN(date.getTime())) setSelectedMonth(date);
                    }}
                    className="w-full"
                  />
                </div>
                <div className="flex flex-1 flex-col gap-1">
                  <label className="text-xs font-medium text-muted-foreground">
                    Class
                  </label>
                  <Select
                    value={effectiveSelectedClass}
                    onValueChange={setSelectedClass}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a class" />
                    </SelectTrigger>
                    <SelectContent>
                      {enrolledClasses.map((cls) => (
                        <SelectItem key={cls.id} value={cls.id}>
                          {cls.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Calendar — Fridays are the school weekend and hidden;
                  days before the class start date render as N/A */}
              <div>
                <h3 className="mb-3 text-sm font-semibold">
                  {format(selectedMonth, "MMMM yyyy")} —{" "}
                  {getClassName(effectiveSelectedClass)}
                </h3>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-7">
                  {monthlyAttendance
                    .filter((day) => day.date.getDay() !== 5)
                    .map((day) => {
                      // A day before the class start date can never hold a
                      // record: grey it out as N/A rather than showing the
                      // misleading "No record" state (an existing record,
                      // if any, still wins so history stays visible).
                      const isNotApplicable = day.beforeStart && !day.status;
                      return (
                        <div
                          key={day.dateStr}
                          title={
                            isNotApplicable
                              ? `Class starts ${classStartLabel}`
                              : undefined
                          }
                          className={cn(
                            "flex flex-col items-center gap-1 rounded-lg border p-2.5 text-center",
                            isNotApplicable
                              ? "border-dashed border-border/70 bg-muted/20 text-muted-foreground/50"
                              : day.status
                              ? statusTile[day.status]
                              : "border-border bg-muted/40 text-muted-foreground"
                          )}
                        >
                          <span className="text-xs font-medium">
                            {day.dayName}
                          </span>
                          <span className="text-sm font-semibold leading-none">
                            {day.dayNumber}
                          </span>
                          {isNotApplicable ? (
                            <span className="text-[10px] font-semibold leading-none">
                              N/A
                            </span>
                          ) : (
                            <span
                              className={cn(
                                "size-2 rounded-full",
                                day.status
                                  ? statusDot[day.status]
                                  : "border border-border bg-transparent"
                              )}
                              aria-hidden
                            />
                          )}
                        </div>
                      );
                    })}
                </div>

                {/* Legend */}
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                  {Object.entries(statusDot).map(([status, dot]) => (
                    <span
                      key={status}
                      className="flex items-center gap-1.5 capitalize"
                    >
                      <span
                        className={cn("size-2 rounded-full", dot)}
                        aria-hidden
                      />
                      {status}
                    </span>
                  ))}
                  <span className="flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-full border border-border"
                      aria-hidden
                    />
                    No record
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span
                      className="size-2 rounded-sm border border-dashed border-muted-foreground/60"
                      aria-hidden
                    />
                    Not started
                  </span>
                </div>
              </div>

              {/* Distribution — scoped to the selected month + class */}
              <div className="border-t pt-5">
                <h3 className="mb-3 text-sm font-semibold">
                  Distribution — {format(selectedMonth, "MMMM yyyy")}
                </h3>
                {monthlyStats.total > 0 ? (
                  <div className="flex flex-col items-center gap-6 sm:flex-row">
                    <ResponsiveContainer
                      width="100%"
                      height={200}
                      className="sm:w-1/2"
                    >
                      <PieChart>
                        <Pie
                          data={distributionData}
                          cx="50%"
                          cy="50%"
                          labelLine={false}
                          label={({ percent }) =>
                            percent > 0.05
                              ? `${(percent * 100).toFixed(0)}%`
                              : ""
                          }
                          outerRadius={65}
                          dataKey="value"
                        >
                          {distributionData.map((entry, index) => (
                            <Cell
                              key={`cell-${index}`}
                              fill={entry.color}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value, name) => [
                            `${value} days`,
                            name,
                          ]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="flex w-full flex-col gap-3 sm:w-1/2">
                      {distributionData.map((item) => (
                        <div key={item.name} className="flex items-center gap-3">
                          <span
                            className="size-3 shrink-0 rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="text-sm font-medium">
                            {item.name}
                          </span>
                          <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                            {item.value} days
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    No attendance records for this month and class yet.
                  </p>
                )}
              </div>

              {/* Overall summary */}
              <div className="border-t pt-5">
                <h3 className="mb-3 text-sm font-semibold">
                  Attendance summary — {format(selectedMonth, "MMMM yyyy")} ·{" "}
                  {getClassName(effectiveSelectedClass)}
                </h3>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <StatTile
                    label="Present days"
                    value={monthlyStats.present}
                    dot="bg-attendance-present"
                  />
                  <StatTile
                    label="Absent days"
                    value={monthlyStats.absent}
                    dot="bg-attendance-absent"
                  />
                  <StatTile
                    label="Late days"
                    value={monthlyStats.late}
                    dot="bg-attendance-late"
                  />
                  <StatTile
                    label="Attendance rate"
                    value={`${monthlyRate}%`}
                    dot="bg-primary"
                  />
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Fees */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="h-4 w-4 text-primary" aria-hidden />
            Fees
          </CardTitle>
        </CardHeader>
        <CardContent>
          {feesError ? (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4">
              <p className="flex items-center gap-2 text-sm text-destructive">
                <AlertTriangle className="h-4 w-4" aria-hidden />
                Couldn&apos;t load fee records.
              </p>
              <Button variant="outline" size="sm" onClick={() => refetchFees()}>
                Retry
              </Button>
            </div>
          ) : enrolledClasses.length === 0 ? (
            <p className="text-sm italic text-muted-foreground">
              No fees to manage — this student isn&apos;t enrolled in any class
              yet.
            </p>
          ) : (
            <Accordion type="single" collapsible className="space-y-3">
              {enrolledClasses.map((cls) => {
                const fee = fees.find((f) => f.classId === cls.id);
                const paid = fee ? parseFloat(fee.feePaid || "0") : 0;
                const unpaid = fee ? parseFloat(fee.feeUnpaid || "0") : 0;
                // Paid = fully settled; Partial = money in but balance due.
                const partial = paid > 0 && unpaid > 0;
                const feeLabel = partial
                  ? "Partial"
                  : paid > 0
                    ? "Paid"
                    : "Pending";
                const feeVariant = partial
                  ? "info"
                  : paid > 0
                    ? "success"
                    : "warning";
                return (
                  // Cards, not the default divider list: override border-b so
                  // every item reads as its own rounded panel.
                  <AccordionItem
                    key={cls.id}
                    value={cls.id}
                    className="rounded-lg border bg-card border-b-0 px-4"
                  >
                    <AccordionTrigger className="gap-3 py-3.5 hover:no-underline cursor-pointer">
                      {/* flex-1 so the summary + chevron group to the right */}
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="truncate text-sm font-semibold sm:text-base">
                          {cls.name}
                        </span>
                        {fee && (
                          <Badge variant={feeVariant} className="shrink-0">
                            {feeLabel}
                          </Badge>
                        )}
                      </span>
                      <span className="shrink-0 text-xs font-medium text-muted-foreground">
                        {fee
                          ? unpaid > 0
                            ? `${unpaid} ؋ unpaid`
                            : paid > 0 && "Fully paid"
                          : "No fee recorded yet"}
                      </span>
                    </AccordionTrigger>
                    <AccordionContent className="pb-4">
                      <div className="space-y-3 border-t border-border pt-3">
                        <div className="flex items-start justify-between gap-3">
                          <p className="truncate text-xs text-muted-foreground">
                            Taught by{" "}
                            <Link
                              href={`/teachers/${cls.teacherId}${origin}`}
                              className="outline-none transition-colors hover:text-primary focus-visible:underline"
                            >
                              {cls.teacher}
                            </Link>
                          </p>
                          <div className="flex shrink-0 items-center gap-2">
                            {/* Print only where a receipt actually exists */}
                            {fee && receiptFeeIds.has(fee.id) && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void openReceiptPreview(fee.id)}
                                disabled={loadingReceiptFeeId !== null}
                              >
                                {/* Loading state mirrors EditFeeModal's submit button */}
                                {loadingReceiptFeeId === fee.id ? (
                                  <Loader2 className="animate-spin" />
                                ) : (
                                  <Printer className="h-4 w-4" />
                                )}
                                <span className="hidden sm:block">
                                  {loadingReceiptFeeId === fee.id
                                    ? "Loading..."
                                    : "Print"}
                                </span>
                              </Button>
                            )}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setSelectedFee(fee ?? null);
                                setIsEditFeeOpen(true);
                              }}
                              disabled={!fee}
                            >
                              <Edit className="h-4 w-4" />
                              <span className="hidden sm:block">
                                {fee ? "Edit fee" : "Add fee"}
                              </span>
                            </Button>
                          </div>
                        </div>

                        {fee && (
                          <div className="grid grid-cols-4 gap-3">
                            <InfoField label="Fee">
                              <span className="tabular-nums font-semibold">
                                {fee.feeToBePaid} ؋
                              </span>
                            </InfoField>
                            <InfoField label="Discount">
                              <span className="tabular-nums font-semibold">
                                {fee.discount} ؋
                              </span>
                            </InfoField>
                            <InfoField label="Paid">
                              <span className="tabular-nums font-semibold">
                                {fee.feePaid || "0"} ؋
                              </span>
                            </InfoField>
                            <InfoField label="Unpaid">
                              <span className="tabular-nums text-red-600 font-semibold">
                                {fee.feeUnpaid || "0"} ؋
                              </span>
                            </InfoField>
                            <p className="col-span-3 text-xs text-muted-foreground font-semibold">
                              {fee.paymentDate &&
                                ` Paid · ${fee.paymentDate.toLocaleDateString()}`}
                            </p>
                          </div>
                        )}
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                );
              })}
            </Accordion>
          )}
        </CardContent>
      </Card>

      <ReceiptHistory studentId={id} />

      {/* Exam participation + published results (plan §10.3) */}
      <StudentExamHistory studentId={id} />

      {/* Actions */}
      <EditStudentModal
        student={student}
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        onSuccess={() => setEditOpen(false)}
      />
      <EditFeeModal
        fee={selectedFee}
        isOpen={isEditFeeOpen}
        onClose={() => setIsEditFeeOpen(false)}
        onSuccess={() => {
          setIsEditFeeOpen(false);
          setSelectedFee(null);
        }}
      />
      {/* Print preview for a fee's latest receipt (opened from the Print button) */}
      <ReceiptPreview
        receipt={receiptPreview}
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        onPrinted={() =>
          queryClient.invalidateQueries({ queryKey: ["/api/receipts", id] })
        }
      />
      <StudentAvatarDialog
        student={student}
        open={avatarOpen}
        onOpenChange={setAvatarOpen}
      />
      <EnrollStudentModal
        open={enrollOpen}
        onOpenChange={setEnrollOpen}
        studentId={student.id}
        studentName={student.name}
      />
      {/* Unenrolling removes only the link: attendance and fee records stay. */}
      <DeleteConfirmationModal
        isOpen={Boolean(removeClassTarget)}
        onClose={() => {
          if (!isRemovingClass) setRemoveClassTarget(null);
        }}
        onConfirm={handleRemoveFromClass}
        title="Remove from class"
        description={
          removeClassTarget
            ? `${student.name} will be removed from ${removeClassTarget.name}. Attendance and fee records stay on file.`
            : ""
        }
        isDeleting={isRemovingClass}
        confirmLabel="Remove"
        pendingLabel="Removing..."
      />
      <DeleteConfirmationModal
        isOpen={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
        title="Delete Student"
        description={`Are you sure you want to delete ${student.name}? This action cannot be undone and will also remove all attendance records for this student.`}
        isDeleting={isDeleting}
      />

      {/* Full-size profile picture */}
      <Dialog open={viewerOpen} onOpenChange={setViewerOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{student.name} — Profile Picture</DialogTitle>
            <DialogDescription>
              Full-size profile picture for {student.name}.
            </DialogDescription>
          </DialogHeader>
          <div className="relative h-[60vh] w-full">
            <Image
              src={getStudentAvatarSrc(student.avatar, student.gender) || ""}
              alt={`${student.name} avatar`}
              fill
              className="rounded-lg object-contain"
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
