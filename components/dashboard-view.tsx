/* eslint-disable react/no-unescaped-entities */
"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import {
  Users,
  TrendingUp,
  TrendingDown,
  Calendar,
  UserX,
  CheckCircle,
  BarChart3,
  Zap,
  Target,
  ChevronRight,
  ArrowRight,
  Phone,
  BookOpen,
  Coins,
  Scale,
  Wallet,
  UserPlus,
  AlertTriangle,
  Banknote,
  ClipboardCheck,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn, formatAFN, getStudentAvatarSrc } from "@/lib/utils";
import { StatsCard } from "@/components/stats-card";
import { ExpenseFormDialog } from "@/components/expenses/expense-form-dialog";
import AddStudentModal from "@/components/AddStudentModal";
import { AddClassFormContent } from "@/components/filters";
import { ClassPickerDialog } from "@/components/class-picker-dialog";
import { CollectPaymentDialog } from "@/components/collect-payment-dialog";
import type { FinancialSummary } from "@/lib/finance";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  Legend,
  Area,
  AreaChart,
} from "recharts";
import type {
  Student,
  Attendance,
  ClassWithTeacher,
} from "@/lib/schema";
import { Loader } from "@/components/loader";
import {
  format,
  subDays,
  eachDayOfInterval,
  startOfMonth,
  subMonths,
} from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOriginParam } from "@/hooks/use-origin";
import { useSession } from "next-auth/react";

interface Stats {
  totalStudents: number;
  todayAttendanceRate: string;
  weekAttendanceRate: string;
  absentToday: number;
  presentToday: number;
  lateToday: number;
}

interface AttentionData {
  classesNotMarked: Array<{
    id: string;
    name: string;
    time: string;
    endTime: string | null;
    teacher: string;
  }>;
  overdueFees: {
    studentCount: number;
    total: string;
    students: Array<{
      studentId: string;
      name: string;
      fatherName: string;
      amount: string;
      feeCount: number;
    }>;
  };
  examsThisWeek: Array<{
    id: string;
    title: string;
    startDate: string;
    endDate: string;
    status: string;
  }>;
}

/**
 * The single dashboard experience, shared by the `/` and `/dashboard` routes.
 * Route files stay thin wrappers so both URLs always render the same screen.
 */
export default function DashboardView() {
  const router = useRouter();
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isAbsentModalOpen, setIsAbsentModalOpen] = useState(false);
  const [isAddClassOpen, setIsAddClassOpen] = useState(false);
  // Add-expense dialog, opened by the Quick Action tile (not a page nav).
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  // Take Attendance picks a class first; Collect Payment opens the shared
  // payment flow. Both used to be plain page links.
  const [isClassPickerOpen, setIsClassPickerOpen] = useState(false);
  // The attention card's picker lists only classes still unmarked today.
  const [isUnmarkedPickerOpen, setIsUnmarkedPickerOpen] = useState(false);
  const [isCollectOpen, setIsCollectOpen] = useState(false);

  // Student rows open the profile page; recorded so its back button returns
  // here. The dashboard is statically prerendered, so it passes no query
  // string (useSearchParams would opt the route out of static generation).
  const origin = useOriginParam();

  // Signed-in user, for the personalized greeting hero.
  const { data: session } = useSession();
  const firstName = session?.user?.name?.trim().split(" ")[0] || "there";

  const { data: stats, isLoading: statsLoading } = useQuery<Stats>({
    queryKey: ["/api/stats"],
    refetchInterval: 30000, // Refresh every 30 seconds
  });

  // Three concrete "do it now" items for the attention card.
  const { data: attention } = useQuery<AttentionData>({
    queryKey: ["/api/dashboard/attention"],
    refetchInterval: 60000,
  });

  const { data: students = [] } = useQuery<Student[]>({
    queryKey: ["/api/students"],
  });

  const { data: classes = [] } = useQuery<ClassWithTeacher[]>({
    queryKey: ["/api/classes"],
  });

  const { data: allAttendance = [] } = useQuery<Attendance[]>({
    queryKey: ["/api/attendance"],
  });

  // Current-month financial overview (server-computed money math, spec §9).
  const { data: finance } = useQuery<FinancialSummary>({
    queryKey: ["/api/financial-summary"],
  });

  // Six-month income/expense series for the dashboard chart. Kept separate
  // from `finance` above, which stays scoped to the current month for the
  // overview cards.
  const financeChartFrom = format(
    startOfMonth(subMonths(new Date(), 5)),
    "yyyy-MM-dd"
  );
  const financeChartTo = format(new Date(), "yyyy-MM-dd");
  const { data: financeChart, isLoading: financeChartLoading } =
    useQuery<FinancialSummary>({
      queryKey: [
        "/api/financial-summary",
        "chart",
        financeChartFrom,
        financeChartTo,
      ],
      queryFn: async () => {
        const res = await fetch(
          `/api/financial-summary?from=${financeChartFrom}&to=${financeChartTo}`
        );
        if (!res.ok) throw new Error("Failed to fetch financial chart");
        return res.json();
      },
    });

  // Update current time every minute
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  // Calculate attendance trends for the last 7 days
  const attendanceTrends = eachDayOfInterval({
    start: subDays(new Date(), 6),
    end: new Date(),
  }).map((date) => {
    const dateStr = format(date, "yyyy-MM-dd");
    const dayAttendance = allAttendance.filter((a) => a.date === dateStr);
    const present = dayAttendance.filter((a) => a.status === "present").length;
    const total = dayAttendance.length;
    const rate = total > 0 ? (present / total) * 100 : 0;

    return {
      date: format(date, "MMM dd"),
      attendance: Math.round(rate),
      present,
      total,
    };
  });

  const today = format(new Date(), "yyyy-MM-dd");
  const todayAttendance = allAttendance.filter((a) => a.date === today);

  const absentStudents = todayAttendance
    .filter((att) => att.status === "absent")
    .map((att) => {
      const student = students.find((s) => s.id === att.studentId);
      const studentClass = classes.find((c) => c.id === att.classId);
      return {
        id: att.studentId,
        name: student?.name || "Unknown Student",
        fatherName: student?.fatherName || "Unknown",
        phone: student?.phone || "N/A",
        avatar: student?.avatar || null,
        gender: student?.gender || "male",
        class: studentClass?.name || "Unknown Class",
      };
    });

  // Income vs expenses over the last six months, straight from the shared
  // financial-summary endpoint (exact decimal strings → numbers for Recharts).
  // Missing months are filled with zeroes so the axis always shows six slots.
  const financeChartData = useMemo(() => {
    const byMonth = new Map(
      (financeChart?.monthly ?? []).map((row) => [row.month, row])
    );
    return Array.from({ length: 6 }, (_, index) => {
      const date = startOfMonth(subMonths(new Date(), 5 - index));
      const row = byMonth.get(format(date, "yyyy-MM"));
      return {
        month: format(date, "MMM"),
        Income: row ? Number(row.income) : 0,
        Expenses: row ? Number(row.expenses) : 0,
      };
    });
  }, [financeChart]);

  const hasFinanceChartData = financeChartData.some(
    (row) => row.Income > 0 || row.Expenses > 0
  );

  // Calculate dynamic trends
  const todayRate = attendanceTrends[6]?.attendance || 0;
  const yesterdayRate = attendanceTrends[5]?.attendance || 0;
  const todayTrend = todayRate - yesterdayRate;
  const todayTrendText =
    todayTrend > 0
      ? `+${todayTrend.toFixed(1)}%`
      : todayTrend < 0
      ? `${todayTrend.toFixed(1)}%`
      : "0.0%";
  const todayTrendTone =
    todayTrend > 0
      ? "text-success"
      : todayTrend < 0
      ? "text-destructive"
      : "text-muted-foreground";

  // For week trend, compare first half vs second half of the week
  const weekFirstHalf =
    attendanceTrends.slice(0, 3).reduce((sum, d) => sum + d.attendance, 0) / 3;
  const weekSecondHalf =
    attendanceTrends.slice(3, 7).reduce((sum, d) => sum + d.attendance, 0) / 4;
  const weekTrend = weekSecondHalf - weekFirstHalf;
  const weekTrendText =
    weekTrend > 0
      ? `+${weekTrend.toFixed(1)}%`
      : weekTrend < 0
      ? `${weekTrend.toFixed(1)}%`
      : "0.0%";
  const weekTrendTone =
    weekTrend > 0
      ? "text-success"
      : weekTrend < 0
      ? "text-destructive"
      : "text-muted-foreground";
  const weekTrendRotation = weekTrend < 0 ? "rotate-180" : "";

  // Subtle token-based tints based on trends
  const todayCardBg =
    todayTrend < 0
      ? "bg-linear-to-br from-destructive/10 via-destructive/5 to-transparent"
      : "bg-linear-to-br from-success/10 via-success/5 to-transparent";
  const weekCardBg =
    weekTrend > 0
      ? "bg-linear-to-br from-success/10 via-success/5 to-transparent"
      : weekTrend < 0
      ? "bg-linear-to-br from-destructive/10 via-destructive/5 to-transparent"
      : "bg-linear-to-br from-warning/10 via-warning/5 to-transparent";

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  const getGreeting = () => {
    const hour = currentTime.getHours();
    if (hour < 12) return "Good morning";
    if (hour < 17) return "Good afternoon";
    return "Good evening";
  };

  const classesNotMarked = attention?.classesNotMarked ?? [];
  const overdueFees = attention?.overdueFees;
  const examsThisWeek = attention?.examsThisWeek ?? [];
  const attentionCount =
    classesNotMarked.length +
    (overdueFees?.studentCount ?? 0) +
    examsThisWeek.length;

  if (statsLoading && !stats) {
    return <Loader variant="skeleton" shape="dashboard" className="max-w-none" />;
  }

  return (
    <div className="space-y-6">
      {/* Greeting Hero — text only, no actions; the Quick Actions card below
          owns every action so shortcuts never live in two places. */}
      <div className="relative overflow-hidden rounded-xl border border-primary/20 bg-linear-to-br from-primary/10 via-primary/5 to-transparent p-4 sm:p-6 lg:p-8">
        <div className="relative z-10 space-y-1.5">
          <h1
            className="text-2xl font-bold tracking-tight sm:text-3xl"
            data-testid="dashboard-greeting"
          >
            {getGreeting()}, {firstName}!{" "}
            <span aria-hidden>👋</span>
          </h1>
          <p className="text-sm text-muted-foreground sm:text-base">
            {format(currentTime, "EEEE, MMMM d, yyyy")} · Here's what's
            happening at your center today.
          </p>
        </div>

        {/* Background decoration - Responsive */}
        <div className="absolute top-0 right-0 w-32 h-32 sm:w-48 sm:h-48 lg:w-64 lg:h-64 bg-primary/5 rounded-full -translate-y-16 translate-x-16 sm:-translate-y-24 sm:translate-x-24 lg:-translate-y-32 lg:translate-x-32 blur-2xl sm:blur-3xl" />
        <div className="absolute bottom-0 left-0 w-24 h-24 sm:w-36 sm:h-36 lg:w-48 lg:h-48 bg-primary/5 rounded-full translate-y-12 -translate-x-12 sm:translate-y-18 sm:-translate-x-18 lg:translate-y-24 lg:-translate-x-24 blur-xl sm:blur-2xl" />
      </div>

      {/* Needs attention — the handful of tasks that still require a decision,
          each with the action that resolves it. */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-warning shrink-0" />
                <span className="truncate">Needs attention today</span>
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                The few things that still need an admin decision.
              </p>
            </div>
            {attention && attentionCount === 0 && (
              <Badge variant="success" className="w-fit">
                All clear
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-2 px-4 sm:px-6">
          {!attention ? (
            <p className="py-4 text-sm text-muted-foreground">
              Checking today&apos;s tasks…
            </p>
          ) : attentionCount === 0 ? (
            <div className="flex items-center gap-3 rounded-lg border border-success/30 bg-success/5 p-4 text-sm">
              <CheckCircle className="h-5 w-5 shrink-0 text-success" />
              <span>
                You&apos;re all caught up — no classes, fees or exams need
                attention today.
              </span>
            </div>
          ) : (
            <>
              {classesNotMarked.length > 0 && (
                <div className="rounded-lg border p-3 sm:p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-warning/10 text-warning">
                        <BookOpen className="h-5 w-5" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium">
                          {classesNotMarked.length} class
                          {classesNotMarked.length === 1 ? "" : "es"} not marked
                          today
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Attendance isn&apos;t recorded yet.
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setIsUnmarkedPickerOpen(true)}
                      className="w-full sm:w-auto"
                    >
                      Take attendance
                    </Button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {classesNotMarked.slice(0, 3).map((cls) => (
                      <Link
                        key={cls.id}
                        href={`/attendance?classId=${cls.id}`}
                        className="rounded-full border px-2 py-0.5 text-xs transition-colors hover:bg-muted"
                      >
                        {cls.name}
                      </Link>
                    ))}
                    {classesNotMarked.length > 3 && (
                      <span className="px-1 py-0.5 text-xs text-muted-foreground">
                        +{classesNotMarked.length - 3} more
                      </span>
                    )}
                  </div>
                </div>
              )}

              {(overdueFees?.studentCount ?? 0) > 0 && overdueFees && (
                <div className="rounded-lg border p-3 sm:p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-destructive/10 text-destructive">
                        <Banknote className="h-5 w-5" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium">
                          {overdueFees.studentCount} student
                          {overdueFees.studentCount === 1 ? "" : "s"} owe{" "}
                          {formatAFN(overdueFees.total)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Collect outstanding fee payments.
                        </p>
                      </div>
                    </div>
                    <div className="flex w-full gap-2 sm:w-auto">
                      <Button
                        size="sm"
                        onClick={() => setIsCollectOpen(true)}
                        className="flex-1 sm:flex-none"
                      >
                        <Banknote />
                        Collect
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        asChild
                        className="flex-1 sm:flex-none"
                      >
                        <Link href="/fees">View all</Link>
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {examsThisWeek.length > 0 && (
                <div className="rounded-lg border p-3 sm:p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-info/10 text-info">
                        <ClipboardCheck className="h-5 w-5" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium">
                          {examsThisWeek.length} exam
                          {examsThisWeek.length === 1 ? "" : "s"} this week
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          Next: {examsThisWeek[0]?.title}
                          {examsThisWeek[0]?.startDate
                            ? ` · ${format(
                                new Date(examsThisWeek[0].startDate),
                                "EEE, MMM d"
                              )}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      asChild
                      className="w-full sm:w-auto"
                    >
                      <Link href="/exams">View exams</Link>
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Quick Actions — sits directly under the greeting so the day's most
          common tasks are one click away. Attendance/finance records live in
          exactly one place: here, never duplicated elsewhere on the page. */}
      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-primary shrink-0" />
            <span className="truncate">Quick Actions</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 px-4 sm:grid-cols-2 sm:px-6 lg:grid-cols-3">
          <AddStudentModal
            onSuccess={() => {}}
            trigger={
              <Button
                variant="outline"
                className="w-full justify-start h-auto gap-3 p-3 sm:p-4"
              >
                <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-info/10 flex items-center justify-center shrink-0">
                  <UserPlus className="h-4 w-4 sm:h-5 sm:w-5 text-info" />
                </div>
                <div className="text-left min-w-0 flex-1">
                  <p className="font-semibold text-sm sm:text-base truncate">
                    Add New Student
                  </p>
                  <p className="text-xs sm:text-sm text-muted-foreground truncate">
                    Enroll a student into a class
                  </p>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto shrink-0" />
              </Button>
            }
          />

          <Button
            variant="outline"
            className="w-full justify-start h-auto gap-3 p-3 sm:p-4"
            onClick={() => setIsAddClassOpen(true)}
          >
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <BookOpen className="h-4 w-4 sm:h-5 sm:w-5 text-primary" />
            </div>
            <div className="text-left min-w-0 flex-1">
              <p className="font-semibold text-sm sm:text-base truncate">
                Create Class
              </p>
              <p className="text-xs sm:text-sm text-muted-foreground truncate">
                Set up a new class and schedule
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto shrink-0" />
          </Button>

          <Button
            variant="outline"
            className="w-full justify-start h-auto gap-3 p-3 sm:p-4"
            onClick={() => setIsClassPickerOpen(true)}
          >
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-success/10 flex items-center justify-center shrink-0">
              <CheckCircle className="h-4 w-4 sm:h-5 sm:w-5 text-success" />
            </div>
            <div className="text-left min-w-0 flex-1">
              <p className="font-semibold text-sm sm:text-base truncate">
                Take Attendance
              </p>
              <p className="text-xs sm:text-sm text-muted-foreground truncate">
                Mark students present or absent
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto shrink-0" />
          </Button>

          <Button
            variant="outline"
            className="w-full justify-start h-auto gap-3 p-3 sm:p-4"
            onClick={() => setIsCollectOpen(true)}
          >
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <Coins className="h-4 w-4 sm:h-5 sm:w-5 text-primary" />
            </div>
            <div className="text-left min-w-0 flex-1">
              <p className="font-semibold text-sm sm:text-base truncate">
                Collect Payment
              </p>
              <p className="text-xs sm:text-sm text-muted-foreground truncate">
                Record a student's fee payment
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto shrink-0" />
          </Button>

          <Button
            variant="outline"
            className="w-full justify-start h-auto gap-3 p-3 sm:p-4"
            onClick={() => setIsExpenseModalOpen(true)}
          >
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-warning/10 flex items-center justify-center shrink-0">
              <Wallet className="h-4 w-4 sm:h-5 sm:w-5 text-warning" />
            </div>
            <div className="text-left min-w-0 flex-1">
              <p className="font-semibold text-sm sm:text-base truncate">
                Record Expense
              </p>
              <p className="text-xs sm:text-sm text-muted-foreground truncate">
                Track money the center pays out
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto shrink-0" />
          </Button>

          <Button
            variant="outline"
            className="w-full justify-start h-auto gap-3 p-3 sm:p-4"
            onClick={() => setIsAbsentModalOpen(true)}
          >
            <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-destructive/10 flex items-center justify-center shrink-0">
              <UserX className="h-4 w-4 sm:h-5 sm:w-5 text-destructive" />
            </div>
            <div className="text-left min-w-0 flex-1">
              <p className="font-semibold text-sm sm:text-base truncate">
                View today's absent students
              </p>
              <p className="text-xs sm:text-sm text-muted-foreground truncate">
                See who is marked absent today
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto shrink-0" />
          </Button>
        </CardContent>
      </Card>

      {/* Key Metrics Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card data-testid="stats-students" className="relative bg-card">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Students
            </CardTitle>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Users className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent className="pb-14 sm:pb-0">
            <div
              className="text-2xl font-semibold tracking-tight"
              data-testid="value-students"
            >
              {stats?.totalStudents || 0}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Currently active students
            </p>
            <Link
              href={"/students"}
              className="absolute bottom-4 right-4 text-xs text-muted-foreground hover:underline sm:right-6"
            >
              View list
              <ArrowRight className="inline-block h-3 w-3 ml-1" />
            </Link>
          </CardContent>
        </Card>

        <Link
          href="/reports?view=attendance&preset=today"
          className="block rounded-lg transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
        <Card
          data-testid="stats-today's-attendance"
          className={cn(
            "relative bg-card transition-colors hover:border-primary/40",
            todayCardBg
          )}
        >
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Today's Attendance
            </CardTitle>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-success/10 text-success">
              <Target className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div
              className="text-2xl font-semibold tracking-tight"
              data-testid="value-today's-attendance"
            >
              {stats?.todayAttendanceRate || 0}%
            </div>
            <p className={cn("mt-1 flex items-center gap-1 text-xs", todayTrendTone)}>
              <TrendingUp className="h-3 w-3" />
              {todayTrendText} from yesterday
            </p>
          </CardContent>
        </Card>
        </Link>

        <Link
          href="/reports?view=attendance&preset=this-week"
          className="block rounded-lg transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
        <Card
          data-testid="stats-this-week"
          className={cn(
            "relative bg-card transition-colors hover:border-primary/40",
            weekCardBg
          )}
        >
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              This Week
            </CardTitle>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-warning/10 text-warning">
              <Calendar className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div
              className="text-2xl font-semibold tracking-tight"
              data-testid="value-this-week"
            >
              {stats?.weekAttendanceRate || 0}%
            </div>
            <p className={cn("mt-1 flex items-center gap-1 text-xs", weekTrendTone)}>
              <TrendingUp className={cn("h-3 w-3", weekTrendRotation)} />
              {weekTrendText} from last week
            </p>
          </CardContent>
        </Card>
        </Link>

        <Card data-testid="stats-absent-today" className="flex flex-col bg-card">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Absent Today
            </CardTitle>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-destructive/10 text-destructive">
              <UserX className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            <div
              className="text-2xl font-semibold tracking-tight"
              data-testid="value-absent-today"
            >
              {stats?.absentToday || 0}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Students marked absent
            </p>
            <div className="mt-1 flex items-center justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="px-2"
                onClick={() => setIsAbsentModalOpen(true)}
              >
                View list
                <ArrowRight />
              </Button>
              <Link
                href="/reports?view=attendance&preset=today&status=absent"
                className="text-xs text-muted-foreground hover:underline"
              >
                Open report
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Finance Overview (this month, server-computed) — links to Expenses
          and the Reports Financial tab for the full picture */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Link href="/reports?view=financial&preset=this-month" className="group">
          <StatsCard
            title="Income (This Month)"
            value={finance ? formatAFN(finance.netCashReceived) : "—"}
            icon={TrendingUp}
            tone="success"
            description="Cash received minus refunds"
            className="group-hover:border-primary/40 transition-colors"
          />
        </Link>
        <Link href="/expenses">
          <StatsCard
            title="Expenses (This Month)"
            value={finance ? formatAFN(finance.totalExpenses) : "—"}
            icon={TrendingDown}
            tone="danger"
            description="Everything paid out"
            className="transition-colors hover:border-destructive/40"
          />
        </Link>
        <Link href="/reports?view=financial&preset=this-month">
          <StatsCard
            title="Net Balance"
            value={finance ? formatAFN(finance.netBalance) : "—"}
            icon={Scale}
            tone={
              finance && finance.netBalance.startsWith("-")
                ? "danger"
                : "success"
            }
            description="Income minus expenses"
          />
        </Link>
        <Link href="/reports?view=financial&preset=this-month">
          <StatsCard
            title="Outstanding Fees"
            value={finance ? formatAFN(finance.outstandingFees) : "—"}
            icon={Wallet}
            tone="warning"
            description="Student fees not yet received"
          />
        </Link>
      </div>

      {/* Charts Grid */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        {/* Attendance Trends Chart */}
        <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0 flex-1">
                <CardTitle className="flex items-center gap-2">
                  <BarChart3 className="h-5 w-5 text-primary shrink-0" />
                  <span className="truncate">Attendance Trends</span>
                </CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  Last 7 days performance
                </p>
              </div>
              <Badge variant="info" className="w-fit">
                Live Data
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            <div className="w-full overflow-x-auto">
              <ResponsiveContainer width="100%" height={300} minWidth={300}>
                <AreaChart data={attendanceTrends}>
                  <defs>
                    <linearGradient
                      id="attendanceGradient"
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="5%"
                        stopColor="hsl(var(--chart-1))"
                        stopOpacity={0.3}
                      />
                      <stop
                        offset="95%"
                        stopColor="hsl(var(--chart-1))"
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" className="opacity-30" />
                  <XAxis dataKey="date" className="text-xs" />
                  <YAxis className="text-xs" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "hsl(var(--background))",
                      border: "1px solid hsl(var(--border))",
                      borderRadius: "8px",
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="attendance"
                    stroke="hsl(var(--chart-1))"
                    fillOpacity={1}
                    fill="url(#attendanceGradient)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        {/* Income vs Expenses Chart */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2">
              <Scale className="h-5 w-5 text-primary shrink-0" />
              <span className="truncate">Income vs Expenses</span>
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Last 6 months
            </p>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            {financeChartLoading ? (
              <div className="flex h-[250px] items-center justify-center text-sm text-muted-foreground">
                Loading financial chart…
              </div>
            ) : !hasFinanceChartData ? (
              <div className="flex h-[250px] items-center justify-center text-sm text-muted-foreground">
                No financial activity yet
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                <ResponsiveContainer width="100%" height={250} minWidth={280}>
                  <BarChart data={financeChartData} barGap={2}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      className="opacity-30"
                    />
                    <XAxis dataKey="month" className="text-xs" />
                    <YAxis
                      className="text-xs"
                      width={40}
                      tickFormatter={(value: number) =>
                        value >= 1000 ? `${Math.round(value / 1000)}k` : `${value}`
                      }
                    />
                    <Tooltip
                      formatter={(value) => formatAFN(Number(value))}
                      contentStyle={{
                        backgroundColor: "hsl(var(--background))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: "8px",
                      }}
                    />
                    <Legend />
                    <Bar
                      dataKey="Income"
                      fill="hsl(var(--chart-2))"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="Expenses"
                      fill="hsl(var(--chart-4))"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <AddClassFormContent
        open={isAddClassOpen}
        onOpenChange={setIsAddClassOpen}
        onSuccess={() => {}}
      />

      {/* Add-expense modal for the Record Expense quick action. It refreshes
          the finance queries itself on success, so the overview cards above
          update without extra wiring. */}
      <ExpenseFormDialog
        open={isExpenseModalOpen}
        onOpenChange={setIsExpenseModalOpen}
      />

      <ResponsiveDialog
        open={isAbsentModalOpen}
        onOpenChange={setIsAbsentModalOpen}
        title="Absent Students Today"
        description="Students marked absent in today's attendance records."
        contentClassName="sm:max-w-lg max-h-[90vh] overflow-y-auto"
      >
        {absentStudents.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">
            No students are absent today.
          </p>
        ) : (
          <ul className="space-y-3">
            {absentStudents.map((student) => (
              <li key={student.id}>
                <Link
                  href={`/students/${student.id}${origin}`}
                  aria-label={`Open ${student.name}'s profile`}
                  className="flex items-center gap-3 p-4 rounded-lg border bg-card transition-colors outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Avatar className="h-16 w-16 border-2 border-background shrink-0">
                    <AvatarImage
                      src={getStudentAvatarSrc(student.avatar, student.gender)}
                      alt={student.name}
                    />
                    <AvatarFallback className="bg-primary/10 text-primary font-semibold">
                      {getInitials(student.name)}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0 space-y-1">
                    <p className="font-semibold text-sm truncate">
                      {student.name}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {student.fatherName}
                    </p>
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4 text-muted-foreground" />
                      <p className="font-semibold text-sm truncate">
                        {student.phone}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-muted-foreground" />
                      <p className="text-xs text-muted-foreground truncate">
                        {student.class}
                      </p>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </ResponsiveDialog>

      <ClassPickerDialog
        open={isClassPickerOpen}
        onOpenChange={setIsClassPickerOpen}
        classes={classes}
        onSelect={(classId) =>
          router.push(`/attendance?classId=${classId}`)
        }
      />

      <ClassPickerDialog
        open={isUnmarkedPickerOpen}
        onOpenChange={setIsUnmarkedPickerOpen}
        classes={classesNotMarked}
        title="Take attendance"
        description="Pick a class that still needs attendance today."
        onSelect={(classId) =>
          router.push(`/attendance?classId=${classId}`)
        }
      />

      <CollectPaymentDialog
        open={isCollectOpen}
        onOpenChange={setIsCollectOpen}
      />
    </div>
  );
}
