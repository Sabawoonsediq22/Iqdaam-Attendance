"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOriginParam } from "@/hooks/use-origin";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AttendanceBadge } from "@/components/attendance-badge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PageHeader } from "@/components/page-header";
import { StatsCard } from "@/components/stats-card";
import { EmptyState } from "@/components/empty-state";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Banknote,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Download,
  GraduationCap,
  Hash,
  Inbox,
  Loader2,
  Percent,
  RefreshCw,
  UserCheck,
  UserX,
  Wallet,
  X,
} from "lucide-react";
import { Loader } from "@/components/loader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getStudentAvatarSrc, cn } from "@/lib/utils";
import {
  exportToCSV as exportToCSVUtil,
  exportToExcel as exportToExcelUtil,
  exportToPDF as exportToPDFUtil,
  type ExportTable,
} from "@/lib/report-export";
import { FinancialReportTab } from "@/components/reports/financial-report-tab";
import { ExamReportTab } from "@/components/exams/exam-report-tab";
import { CollectPaymentDialog } from "@/components/collect-payment-dialog";
import { toIsoDate, todayIsoDate } from "@/lib/dates";
import { readJson } from "@/lib/read-json";
import type { PublicStudent, Class } from "@/lib/schema";

interface ExtendedUser {
  id: string;
  email: string;
  name: string;
  role: string;
  isApproved: boolean;
  status: string;
  image?: string;
}

interface ReportStudent {
  id: string;
  name: string;
  studentId: string | null;
  avatar: string | null;
  gender: string;
}

interface AttendanceRecord {
  id: string;
  studentId: string;
  classId: string;
  date: string;
  status: string;
  student?: ReportStudent;
  class?: {
    id: string;
    name: string;
  };
}

interface ChartData {
  date?: string;
  class?: string;
  student?: string;
  present: number;
  absent: number;
  late: number;
  total: number;
}

interface ReportData {
  type: string;
  startDate: string;
  endDate: string;
  summary: {
    totalRecords: number;
    presentCount: number;
    absentCount: number;
    lateCount: number;
    attendanceRate: number;
  };
  attendance: AttendanceRecord[];
  charts: {
    byDate: ChartData[];
    byClass: ChartData[];
    byStudent: ChartData[];
  };
}

interface Props {
  students: PublicStudent[];
  classes: Class[];
}

type ReportView = "attendance" | "financial" | "examinations";
type RangePreset = "today" | "this-week" | "this-month" | "this-term" | "custom";
type StatusFilter = "all" | "present" | "absent" | "late";

const RANGE_PRESETS: Array<{ value: RangePreset; label: string }> = [
  { value: "today", label: "Today" },
  { value: "this-week", label: "This Week" },
  { value: "this-month", label: "This Month" },
  { value: "this-term", label: "This Term" },
  { value: "custom", label: "Custom" },
];

const LAUNCHERS: Array<{
  value: ReportView;
  title: string;
  description: string;
  icon: typeof UserCheck;
}> = [
  {
    value: "attendance",
    title: "Attendance",
    description: "Rates, trends and every present/absent record.",
    icon: UserCheck,
  },
  {
    value: "financial",
    title: "Financial",
    description: "Income, expenses, balance and outstanding fees.",
    icon: Wallet,
  },
  {
    value: "examinations",
    title: "Examinations",
    description: "Results, pass rates and grade distribution.",
    icon: GraduationCap,
  },
];

/** One-click ranges. "This Term" is the current rolling 3-month teaching block. */
function presetRange(preset: Exclude<RangePreset, "custom">): {
  from: string;
  to: string;
} {
  const now = new Date();
  switch (preset) {
    case "today":
      return { from: todayIsoDate(), to: todayIsoDate() };
    case "this-week": {
      const monday = new Date(now);
      const weekday = (now.getDay() + 6) % 7; // Monday = 0
      monday.setDate(now.getDate() - weekday);
      return { from: toIsoDate(monday), to: todayIsoDate() };
    }
    case "this-month":
      return {
        from: toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)),
        to: todayIsoDate(),
      };
    case "this-term":
      return {
        from: toIsoDate(new Date(now.getFullYear(), now.getMonth() - 2, 1)),
        to: todayIsoDate(),
      };
  }
}

function isView(value: string | null): value is ReportView {
  return value === "attendance" || value === "financial" || value === "examinations";
}

function isPreset(value: string | null): value is RangePreset {
  return (
    value === "today" ||
    value === "this-week" ||
    value === "this-month" ||
    value === "this-term" ||
    value === "custom"
  );
}

function isStatus(value: string | null): value is StatusFilter {
  return value === "present" || value === "absent" || value === "late";
}

export default function ReportsClient({ students, classes }: Props) {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  // Student names open the profile page; recorded for its back button.
  const origin = useOriginParam();

  // Redirect teachers to attendance page
  useEffect(() => {
    if ((session?.user as ExtendedUser)?.role === "teacher") {
      window.location.href = "/attendance";
    }
  }, [session]);

  /* ------------------------------------------------------------------ */
  /* View state â€” seeded from the URL so links/refresh keep the report. */
  /* ------------------------------------------------------------------ */
  const [view, setView] = useState<ReportView>(() => {
    const value = searchParams.get("view");
    return isView(value) ? value : "attendance";
  });
  const [preset, setPreset] = useState<RangePreset>(() => {
    const value = searchParams.get("preset");
    return isPreset(value) ? value : "this-month";
  });
  const [customFrom, setCustomFrom] = useState(
    () => searchParams.get("from") || presetRange("this-month").from
  );
  const [customTo, setCustomTo] = useState(
    () => searchParams.get("to") || todayIsoDate()
  );
  const [selectedClass, setSelectedClass] = useState(
    () => searchParams.get("classId") || "all"
  );
  const [selectedStudent, setSelectedStudent] = useState(
    () => searchParams.get("studentId") || "all"
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() => {
    const value = searchParams.get("status");
    return isStatus(value) ? value : "all";
  });

  const [studentOpen, setStudentOpen] = useState(false);
  const [studentQuery, setStudentQuery] = useState("");
  const [classOpen, setClassOpen] = useState(false);
  const [classQuery, setClassQuery] = useState("");

  // Keep the address bar in sync (shallow, no server round-trip).
  const { from, to } = useMemo(
    () =>
      preset === "custom"
        ? { from: customFrom, to: customTo }
        : presetRange(preset),
    [preset, customFrom, customTo]
  );

  // When a class is selected, only show students enrolled in that class.
  const classStudentsQuery = useQuery<PublicStudent[]>({
    queryKey: ["/api/students", { classId: selectedClass }],
    enabled: view === "attendance" && selectedClass !== "all",
    queryFn: async () => {
      const response = await fetch(
        `/api/students?classId=${encodeURIComponent(selectedClass)}`,
        { cache: "no-store" }
      );
      return readJson<PublicStudent[]>(response);
    },
  });

  const availableStudents = useMemo(
    () => (selectedClass === "all" ? students : (classStudentsQuery.data ?? [])),
    [selectedClass, students, classStudentsQuery.data]
  );

  // If a URL-seeded/student selection is not enrolled in the chosen class,
  // ignore it once the class roster has loaded (no setState-in-effect).
  const selectedStudentValid =
    selectedClass === "all" ||
    selectedStudent === "all" ||
    classStudentsQuery.isPending ||
    classStudentsQuery.isError ||
    (classStudentsQuery.data ?? []).some((s) => s.id === selectedStudent);

  const effectiveSelectedStudent = selectedStudentValid ? selectedStudent : "all";
  const selectedStudentData = students.find(
    (s) => s.id === effectiveSelectedStudent
  );

  // Keep the address bar in sync (shallow, no server round-trip).
  useEffect(() => {
    const params = new URLSearchParams();
    params.set("view", view);
    if (view === "attendance") {
      params.set("preset", preset);
      if (preset === "custom") {
        params.set("from", customFrom);
        params.set("to", customTo);
      }
      if (selectedClass !== "all") params.set("classId", selectedClass);
      if (effectiveSelectedStudent !== "all")
        params.set("studentId", effectiveSelectedStudent);
      if (statusFilter !== "all") params.set("status", statusFilter);
    }
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`
    );
  }, [
    view,
    preset,
    customFrom,
    customTo,
    selectedClass,
    effectiveSelectedStudent,
    statusFilter,
  ]);

  // Client-side filtering so users can find a student quickly among hundreds
  const filteredStudents = useMemo(() => {
    const query = studentQuery.trim().toLowerCase();
    if (!query) return availableStudents;
    return availableStudents.filter((student) => {
      const haystack = `${student.name} ${student.fatherName} ${
        student.studentId ?? ""
      }`.toLowerCase();
      return haystack.includes(query);
    });
  }, [availableStudents, studentQuery]);

  const filteredClasses = useMemo(() => {
    const query = classQuery.trim().toLowerCase();
    if (!query) return classes;
    return classes.filter((cls) => cls.name.toLowerCase().includes(query));
  }, [classes, classQuery]);

  const selectedClassData = classes.find((cls) => cls.id === selectedClass);

  /* ------------------------------------------------------------------ */
  /* Data                                                               */
  /* ------------------------------------------------------------------ */
  const reportQuery = useQuery<ReportData>({
    queryKey: [
      "/api/reports",
      { from, to, classId: selectedClass, studentId: effectiveSelectedStudent },
    ],
    enabled: view === "attendance",
    queryFn: async () => {
      const params = new URLSearchParams({
        type: preset === "today" ? "daily" : "weekly",
        startDate: from,
        endDate: to,
      });
      if (selectedClass !== "all") params.set("classId", selectedClass);
      if (effectiveSelectedStudent !== "all")
        params.set("studentId", effectiveSelectedStudent);

      const response = await fetch(`/api/reports?${params}`, {
        cache: "no-store",
      });
      return readJson<ReportData>(response);
    },
  });

  const reportData = reportQuery.data;
  const loading = reportQuery.isFetching;
  const initialLoading = reportQuery.isPending;
  const error = reportQuery.error
    ? reportQuery.error instanceof Error
      ? reportQuery.error.message
      : "An error occurred"
    : null;

  /* ------------------------------------------------------------------ */
  /* Filters & drill-downs                                              */
  /* ------------------------------------------------------------------ */
  const activeFilterCount =
    (selectedClass !== "all" ? 1 : 0) +
    (effectiveSelectedStudent !== "all" ? 1 : 0);

  const clearFilters = () => {
    setSelectedClass("all");
    setSelectedStudent("all");
    setStatusFilter("all");
  };

  const drillToStatus = (status: StatusFilter) => {
    setStatusFilter(status);
  };

  const visibleRecords = useMemo(() => {
    if (!reportData) return [];
    return statusFilter === "all"
      ? reportData.attendance
      : reportData.attendance.filter((record) => record.status === statusFilter);
  }, [reportData, statusFilter]);

  /* ------------------------------------------------------------------ */
  /* Export (one-click PDF, caret for CSV/Excel)                        */
  /* ------------------------------------------------------------------ */
  const buildExportTable = (): ExportTable | null => {
    if (!reportData) return null;

    const records = visibleRecords;
    const total = records.length;
    const present = records.filter((r) => r.status === "present").length;
    const late = records.filter((r) => r.status === "late").length;
    const absent = records.filter((r) => r.status === "absent").length;
    const attended = present + late;
    const attendanceRate = total > 0 ? (attended / total) * 100 : 0;
    const percentage = (count: number) =>
      total > 0 ? `${((count / total) * 100).toFixed(1)}%` : "0.0%";

    const uniqueStudents = new Set(records.map((r) => r.studentId)).size;
    const uniqueClasses = new Set(records.map((r) => r.classId)).size;
    const recordedDays = new Set(records.map((r) => r.date)).size;

    const summary = [
      { label: "Total records", value: total },
      { label: "Attendance rate", value: `${attendanceRate.toFixed(1)}%` },
      { label: "Present", value: `${present} (${percentage(present)})` },
      { label: "Late", value: `${late} (${percentage(late)})` },
      { label: "Absent", value: `${absent} (${percentage(absent)})` },
      { label: "Students covered", value: uniqueStudents },
      { label: "Classes covered", value: uniqueClasses },
      { label: "Days with records", value: recordedDays },
    ];

    const notes: string[] = [];

    const scope = [
      selectedClass !== "all"
        ? classes.find((c) => c.id === selectedClass)?.name
        : null,
      effectiveSelectedStudent !== "all" ? selectedStudentData?.name : null,
    ].filter(Boolean);

    const rows = records.map((record) => [
      record.date,
      record.student?.name || "Unknown",
      record.student?.studentId || "Unknown",
      record.class?.name || "Unknown",
      record.status,
    ]);

    return {
      columns: ["Date", "Student", "Student ID", "Class", "Status"],
      rows,
      filename: `attendance-report-${reportData.startDate}-to-${reportData.endDate}`,
      title: "Attendance Report",
      subtitle: `${reportData.startDate} to ${reportData.endDate}${
        scope.length > 0 ? ` Â· ${scope.join(" Â· ")}` : ""
      }${statusFilter !== "all" ? ` Â· ${statusFilter} only` : ""}`,
      summary,
      notes,
      footer: `Generated ${new Date().toLocaleString()}`,
    };
  };

  const refreshAll = () => {
    reportQuery.refetch();
    queryClient.invalidateQueries({ queryKey: ["/api/financial-summary"] });
    queryClient.invalidateQueries({ queryKey: ["/api/exams"] });
  };

  const getInitials = (name?: string) => {
    return (
      (name || "")
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2) || "U"
    );
  };

  /* Collect-payment drill-down from a record row. */
  const [collectStudentId, setCollectStudentId] = useState<string | null>(null);

  // The financial tab owns its data/filters, so it hands us the ready-made
  // export table for the shared page-header export controls.
  const [financialExport, setFinancialExport] = useState<ExportTable | null>(
    null
  );
  // Same contract for the examinations tab.
  const [examExport, setExamExport] = useState<ExportTable | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader
        description="Open the report you need, pick a range, and export it in one click."
        actions={
          <>
            {view === "attendance" && (
              <ReportExportButtons table={buildExportTable()} />
            )}
            {view === "financial" && (
              <ReportExportButtons
                table={financialExport}
                disabled={!financialExport}
              />
            )}
            {view === "examinations" && (
              <ReportExportButtons table={examExport} disabled={!examExport} />
            )}
            <Button
              variant="outline"
              size="icon"
              onClick={refreshAll}
              disabled={loading}
              aria-label="Refresh report"
            >
              {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            </Button>
          </>
        }
      />

      {/* Report launcher: pick the report first, then narrow it. */}
      <div className="grid gap-4 sm:grid-cols-3">
        {LAUNCHERS.map((launcher) => {
          const Icon = launcher.icon;
          const active = view === launcher.value;
          return (
            <button
              key={launcher.value}
              type="button"
              onClick={() => setView(launcher.value)}
              aria-pressed={active}
              className={cn(
                "group flex cursor-pointer items-start gap-3 rounded-lg border bg-card p-4 text-left transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "border-primary/50 bg-primary/5 shadow-sm"
                  : "border-card-border hover:border-primary/30 hover:bg-muted/40"
              )}
            >
              <span
                className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-md",
                  active
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground group-hover:text-foreground"
                )}
              >
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <span className="font-semibold">{launcher.title}</span>
                  {active && (
                    <Badge variant="secondary" className="text-[10px]">
                      Open
                    </Badge>
                  )}
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  {launcher.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {view === "attendance" && (
        <>
          {/* Date range + class/student filters */}
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-1.5 mt-5">
                  {RANGE_PRESETS.map((option) => (
                    <Button
                      key={option.value}
                      variant={preset === option.value ? "default" : "outline"}
                      size="sm"
                      onClick={() => setPreset(option.value)}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground">
                  Showing {from} to {to}
                </p>
              </div>

              {preset === "custom" && (
                <div className="flex flex-wrap items-end gap-2 border-t pt-3">
                  <div className="space-y-1">
                    <Label
                      htmlFor="report-from"
                      className="text-xs text-muted-foreground"
                    >
                      From
                    </Label>
                    <Input
                      id="report-from"
                      type="date"
                      value={customFrom}
                      max={customTo}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="w-40"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label
                      htmlFor="report-to"
                      className="text-xs text-muted-foreground"
                    >
                      To
                    </Label>
                    <Input
                      id="report-to"
                      type="date"
                      value={customTo}
                      min={customFrom}
                      max={todayIsoDate()}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="w-40"
                    />
                  </div>
                </div>
              )}

              <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Class</Label>
                    <Popover
                      open={classOpen}
                      onOpenChange={(open) => {
                        setClassOpen(open);
                        if (open) setClassQuery("");
                      }}
                    >
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          role="combobox"
                          aria-expanded={classOpen}
                          aria-label="Select class"
                          className="w-full justify-between font-normal"
                        >
                          <span className="truncate">
                            {selectedClass === "all" || !selectedClassData
                              ? "All Classes"
                              : selectedClassData.name}
                          </span>
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
                        <Command shouldFilter={false} className="rounded-lg">
                          <CommandInput
                            placeholder="Search classes..."
                            className="h-11 border-0 shadow-none focus:ring-0"
                            value={classQuery}
                            onValueChange={setClassQuery}
                          />
                          <CommandList className="max-h-64">
                            {filteredClasses.length === 0 ? (
                              <CommandEmpty>No class found.</CommandEmpty>
                            ) : null}
                            <CommandGroup className="p-2">
                              {!classQuery.trim() && (
                                <CommandItem
                                  value="all-classes"
                                  onSelect={() => {
                                    setSelectedClass("all");
                                    setSelectedStudent("all");
                                    setStudentQuery("");
                                    setClassOpen(false);
                                  }}
                                  className="cursor-pointer rounded-md p-2.5 transition-colors hover:bg-muted/50"
                                >
                                  <Check
                                    className={cn(
                                      "h-4 w-4 shrink-0",
                                      selectedClass === "all" ? "opacity-100" : "opacity-0"
                                    )}
                                  />
                                  <span className="truncate">All Classes</span>
                                </CommandItem>
                              )}
                              {filteredClasses.map((cls) => (
                                <CommandItem
                                  key={cls.id}
                                  value={`${cls.id} ${cls.name}`}
                                  onSelect={() => {
                                    setSelectedClass(cls.id);
                                    setSelectedStudent("all");
                                    setStudentQuery("");
                                    setClassOpen(false);
                                  }}
                                  className="cursor-pointer rounded-md p-2.5 transition-colors hover:bg-muted/50"
                                >
                                  <Check
                                    className={cn(
                                      "h-4 w-4 shrink-0",
                                      selectedClass === cls.id ? "opacity-100" : "opacity-0"
                                    )}
                                  />
                                  <span className="truncate">{cls.name}</span>
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  </div>

                  <div className="space-y-1.5">
                    <Label>Student</Label>
                    <Popover
                      open={studentOpen}
                      onOpenChange={(open) => {
                        setStudentOpen(open);
                        if (open) setStudentQuery("");
                      }}
                    >
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          role="combobox"
                          aria-expanded={studentOpen}
                          aria-label="Select student"
                          className="w-full justify-between font-normal"
                        >
                          <span className="truncate">
                            {effectiveSelectedStudent === "all" || !selectedStudentData
                              ? "All Students"
                              : `${selectedStudentData.name}${
                                  selectedStudentData.studentId
                                    ? ` (${selectedStudentData.studentId})`
                                    : ""
                                }`}
                          </span>
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-full p-0" align="start">
                        <Command shouldFilter={false} className="rounded-lg">
                          <CommandInput
                            placeholder="Search by name or student ID..."
                            className="h-11 border-0 shadow-none focus:ring-0"
                            value={studentQuery}
                            onValueChange={setStudentQuery}
                          />
                          <CommandList className="max-h-64">
                            {selectedClass !== "all" && classStudentsQuery.isPending ? (
                              <div className="flex items-center justify-center gap-2 p-4 text-sm text-muted-foreground">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Loading students...
                              </div>
                            ) : filteredStudents.length === 0 ? (
                              <CommandEmpty>
                                {selectedClass !== "all"
                                  ? "No students enrolled in this class."
                                  : "No student found."}
                              </CommandEmpty>
                            ) : null}
                            <CommandGroup className="p-2">
                              {!studentQuery.trim() && (
                                <CommandItem
                                  value="all-students"
                                  onSelect={() => {
                                    setSelectedStudent("all");
                                    setStudentOpen(false);
                                  }}
                                  className="cursor-pointer rounded-md p-2.5 transition-colors hover:bg-muted/50"
                                >
                                  <Check
                                    className={cn(
                                      "h-4 w-4 shrink-0",
                                      effectiveSelectedStudent === "all"
                                        ? "opacity-100"
                                        : "opacity-0"
                                    )}
                                  />
                                  <span className="truncate">All Students</span>
                                </CommandItem>
                              )}
                              {filteredStudents.map((student) => (
                                <CommandItem
                                  key={student.id}
                                  value={`${student.id} ${student.name} ${student.fatherName} ${
                                    student.studentId ?? ""
                                  }`}
                                  onSelect={() => {
                                    setSelectedStudent(student.id);
                                    setStudentOpen(false);
                                  }}
                                  className="cursor-pointer rounded-md p-2.5 transition-colors hover:bg-muted/50"
                                >
                                  <Check
                                    className={cn(
                                      "h-4 w-4 shrink-0",
                                      effectiveSelectedStudent === student.id
                                        ? "opacity-100"
                                        : "opacity-0"
                                    )}
                                  />
                                  <span className="flex-1 truncate">
                                    {student.name}
                                  </span>
                                  {student.studentId && (
                                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                                      {student.studentId}
                                    </span>
                                  )}
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  </div>

                  {activeFilterCount > 0 && (
                    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                      {selectedClass !== "all" && (
                        <Badge variant="secondary" className="gap-1">
                          Class:{" "}
                          {classes.find((c) => c.id === selectedClass)?.name ??
                            "selected"}
                          <button
                            type="button"
                            aria-label="Clear class filter"
                            onClick={() => setSelectedClass("all")}
                            className="cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      )}
                      {effectiveSelectedStudent !== "all" && (
                        <Badge variant="secondary" className="gap-1">
                          Student:{" "}
                          {selectedStudentData?.name ?? "selected"}
                          <button
                            type="button"
                            aria-label="Clear student filter"
                            onClick={() => setSelectedStudent("all")}
                            className="cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={clearFilters}
                      >
                        Clear all
                      </Button>
                    </div>
                  )}
                </div>
            </CardContent>
          </Card>

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {initialLoading && (
            <Loader variant="skeleton" shape="reports" className="max-w-none" />
          )}

          {reportData && !initialLoading && (
            <>
              {/* Clickable summary cards â†’ filtered data table. */}
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                <DrillCard
                  label="Show every record"
                  onClick={() => drillToStatus("all")}
                >
                  <StatsCard
                    title="Total Records"
                    value={reportData.summary.totalRecords}
                    icon={Hash}
                    tone="primary"
                    description={`${reportData.startDate} to ${reportData.endDate}`}
                  />
                </DrillCard>
                <DrillCard
                  label="Show attendance rate details"
                  onClick={() => drillToStatus("all")}
                >
                  <StatsCard
                    title="Attendance Rate"
                    value={`${reportData.summary.attendanceRate.toFixed(1)}%`}
                    icon={Percent}
                    tone="primary"
                    description="Present + Late / Total"
                  />
                </DrillCard>
                <DrillCard
                  label="Show present students"
                  onClick={() => drillToStatus("present")}
                >
                  <StatsCard
                    title="Total Present"
                    value={reportData.summary.presentCount}
                    icon={UserCheck}
                    tone="success"
                    description="Student days"
                  />
                </DrillCard>
                <DrillCard
                  label="Show absent students"
                  onClick={() => drillToStatus("absent")}
                >
                  <StatsCard
                    title="Total Absent"
                    value={reportData.summary.absentCount}
                    icon={UserX}
                    tone="danger"
                    description="Student days"
                  />
                </DrillCard>
              </div>

              <div className="space-y-4">
                {statusFilter !== "all" && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span>Showing</span>
                    <AttendanceBadge status={statusFilter} />
                    <span>only</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setStatusFilter("all")}
                    >
                      Clear
                    </Button>
                  </div>
                )}

                  <Card>
                    <CardHeader>
                      <CardTitle>Attendance Records</CardTitle>
                    </CardHeader>
                    <CardContent>
                      {visibleRecords.length === 0 ? (
                        <EmptyState
                          bare
                          icon={Inbox}
                          title="No attendance records"
                          description="No records match the selected filters. Try widening the date range or clearing the filters."
                        />
                      ) : (
                        <div className="rounded-md border border-card-border">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Date</TableHead>
                                <TableHead>Student</TableHead>
                                <TableHead className="hidden sm:table-cell">
                                  Class
                                </TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">
                                  Action
                                </TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {visibleRecords.map((record, index) => {
                                const studentIdentity = (
                                  <>
                                    <Avatar className="hidden h-8 w-8 md:block">
                                      <AvatarImage
                                        src={getStudentAvatarSrc(
                                          record.student?.avatar ?? null,
                                          record.student?.gender as
                                            | string
                                            | null
                                        )}
                                        alt={record.student?.name ?? "Unknown"}
                                      />
                                      <AvatarFallback>
                                        {getInitials(
                                          record.student?.name || "U"
                                        )}
                                      </AvatarFallback>
                                    </Avatar>
                                    <span>
                                      {record.student?.name ||
                                        "Unknown Student"}
                                    </span>
                                  </>
                                );
                                return (
                                  <TableRow key={`${record.id}-${index}`}>
                                    <TableCell className="font-medium">
                                      <div className="flex items-center gap-2">
                                        <CalendarIcon className="h-4 w-4 text-muted-foreground" />
                                        {record.date}
                                      </div>
                                    </TableCell>
                                    <TableCell>
                                      {record.student ? (
                                        <Link
                                          href={`/students/${record.student.id}${origin}`}
                                          aria-label={`Open ${record.student.name}'s profile`}
                                          className="flex items-center gap-3 rounded-sm outline-none transition-colors hover:text-primary focus-visible:underline"
                                        >
                                          {studentIdentity}
                                        </Link>
                                      ) : (
                                        <div className="flex items-center gap-3">
                                          {studentIdentity}
                                        </div>
                                      )}
                                    </TableCell>
                                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                                      {record.class?.name || "Unknown Class"}
                                    </TableCell>
                                    <TableCell>
                                      <AttendanceBadge
                                        status={
                                          record.status as
                                            | "present"
                                            | "absent"
                                            | "late"
                                        }
                                      />
                                    </TableCell>
                                    <TableCell className="text-right">
                                      {record.student && (
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          className="h-8"
                                          onClick={() =>
                                            setCollectStudentId(
                                              record.studentId
                                            )
                                          }
                                        >
                                          <Banknote />
                                          <span className="hidden sm:inline">
                                            Collect
                                          </span>
                                        </Button>
                                      )}
                                    </TableCell>
                                  </TableRow>
                                );
                              })}
                            </TableBody>
                          </Table>
                        </div>
                      )}
                    </CardContent>
                  </Card>
              </div>
            </>
          )}
        </>
      )}

      {view === "financial" && (
        <FinancialReportTab onExportTableChange={setFinancialExport} />
      )}
      {view === "examinations" && (
        <ExamReportTab onExportTableChange={setExamExport} />
      )}

      <CollectPaymentDialog
        open={collectStudentId !== null}
        onOpenChange={(open) => {
          if (!open) setCollectStudentId(null);
        }}
        studentId={collectStudentId}
      />
    </div>
  );
}

/**
 * The shared "Export PDF" split button + CSV/Excel menu used by both the
 * Attendance and Financial reports in the page header.
 */
function ReportExportButtons({
  table,
  disabled,
}: {
  table: ExportTable | null;
  disabled?: boolean;
}) {
  const isDisabled = disabled ?? (!table || table.rows.length === 0);

  return (
    <div className="flex">
      <Button
        onClick={() => table && exportToPDFUtil(table)}
        disabled={isDisabled}
        className="rounded-r-none"
      >
        <Download />
        Export PDF
      </Button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="default"
            aria-label="More export formats"
            disabled={isDisabled}
            className="rounded-l-none border-l border-primary-foreground/20 px-2"
          >
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-40" align="end">
          <DropdownMenuLabel>Also export as</DropdownMenuLabel>
          <DropdownMenuGroup>
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => table && exportToCSVUtil(table)}
            >
              <Download className="mr-2 h-4 w-4" />
              CSV
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer"
              onSelect={() => table && exportToExcelUtil(table)}
            >
              <Download className="mr-2 h-4 w-4" />
              Excel
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/**
 * Small wrapper that makes a whole StatsCard a real button, so summary
 * drill-downs are keyboard-accessible without changing the shared card.
 */
function DrillCard({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="cursor-pointer rounded-lg text-left transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring hover:-translate-y-0.5"
    >
      {children}
    </button>
  );
}
