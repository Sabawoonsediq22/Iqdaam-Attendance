/* eslint-disable react/no-unescaped-entities */
"use client";

import { useQuery } from "@tanstack/react-query";
import { useState, useEffect } from "react";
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
  Clock,
  CheckCircle,
  Activity,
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
} from "lucide-react";
import { AttendanceBadge } from "@/components/attendance-badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn, formatAFN, getStudentAvatarSrc } from "@/lib/utils";
import { StatsCard } from "@/components/stats-card";
import { ExpenseFormDialog } from "@/components/expenses/expense-form-dialog";
import AddStudentModal from "@/components/AddStudentModal";
import { AddClassFormContent } from "@/components/filters";
import type { FinancialSummary } from "@/lib/finance";
import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Area,
  AreaChart,
} from "recharts";
import type { Student, Attendance, Class } from "@/lib/schema";
import { Loader } from "@/components/loader";
import { EmptyState } from "@/components/empty-state";
import { format, subDays, eachDayOfInterval } from "date-fns";
import Link from "next/link";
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

/**
 * The single dashboard experience, shared by the `/` and `/dashboard` routes.
 * Route files stay thin wrappers so both URLs always render the same screen.
 */
export default function DashboardView() {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isAbsentModalOpen, setIsAbsentModalOpen] = useState(false);
  const [isAddClassOpen, setIsAddClassOpen] = useState(false);
  // Add-expense dialog, opened by the Quick Action tile (not a page nav).
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);

  // Student rows open the profile page; recorded so its back button returns
  // here. The dashboard is statically prerendered, so it passes no query
  // string (useSearchParams would opt the route out of static generation).
  const origin = useOriginParam();

  // Signed-in user, for the personalized greeting hero.
  const { data: session } = useSession();
  const firstName = session?.user?.name?.trim().split(" ")[0] || "there";

  const {
    data: stats,
    isLoading: statsLoading,
  } = useQuery<Stats>({
    queryKey: ["/api/stats"],
    refetchInterval: 30000, // Refresh every 30 seconds
  });

  const { data: students = [] } = useQuery<Student[]>({
    queryKey: ["/api/students"],
  });

  const { data: classes = [] } = useQuery<Class[]>({
    queryKey: ["/api/classes"],
  });

  const { data: allAttendance = [] } = useQuery<Attendance[]>({
    queryKey: ["/api/attendance"],
  });

  // Current-month financial overview (server-computed money math, spec §9).
  const { data: finance } = useQuery<FinancialSummary>({
    queryKey: ["/api/financial-summary"],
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

  // Sort by recordedAt descending to show most recent first
  const sortedTodayAttendance = todayAttendance.sort(
    (a, b) =>
      new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime()
  );

  const recentActivity = sortedTodayAttendance.slice(0, 8).map((att) => {
    const student = students.find((s) => s.id === att.studentId);
    const studentClass = classes.find((c) => c.id === att.classId);
    return {
      id: att.id,
      student,
      name: student?.name || "Unknown Student",
      avatar: student?.avatar || null,
      gender: student?.gender || "male",
      status: att.status as "present" | "absent" | "late",
      time: format(new Date(att.recordedAt), "h:mm a"),
      class: studentClass?.name || "Unknown Class",
    };
  });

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

  const attendanceDistribution = [
    {
      name: "Present",
      value: stats?.presentToday || 0,
      color: "hsl(var(--success))",
    },
    {
      name: "Late",
      value: stats?.lateToday || 0,
      color: "hsl(var(--warning))",
    },
    {
      name: "Absent",
      value: stats?.absentToday || 0,
      color: "hsl(var(--destructive))",
    },
  ];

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
            asChild
          >
            <Link href="/attendance" className="flex items-center gap-3">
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
            </Link>
          </Button>

          <Button
            asChild
            variant="outline"
            className="w-full justify-start h-auto gap-3 p-3 sm:p-4"
          >
            <Link href="/fees" className="flex items-center gap-3">
              <div className="h-8 w-8 sm:h-10 sm:w-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <Coins className="h-4 w-4 sm:h-5 sm:w-5 text-primary" />
              </div>
              <div className="text-left min-w-0 flex-1">
                <p className="font-semibold text-sm sm:text-base truncate">
                  Record Fee Payment
                </p>
                <p className="text-xs sm:text-sm text-muted-foreground truncate">
                  Collect a student's fee payment
                </p>
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto shrink-0" />
            </Link>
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

        <Card
          data-testid="stats-today's-attendance"
          className={cn("relative bg-card", todayCardBg)}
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

        <Card
          data-testid="stats-this-week"
          className={cn("relative bg-card", weekCardBg)}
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
            <Button
              variant="ghost"
              size="sm"
              className="mt-1 self-end px-2"
              onClick={() => setIsAbsentModalOpen(true)}
            >
              View list
              <ArrowRight />
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Finance Overview (this month, server-computed) — links to Expenses
          and the Reports Financial tab for the full picture */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Link href="/reports" className="group">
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
        <Link href="/reports">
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
        <Link href="/reports">
          <StatsCard
            title="Outstanding Fees"
            value={finance ? formatAFN(finance.outstandingFees) : "—"}
            icon={Wallet}
            tone="warning"
            description="Student fees not yet received"
          />
        </Link>
      </div>

      {/* Charts and Activity Grid */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
        {/* Attendance Trends Chart */}
        <Card className="lg:col-span-2">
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

        {/* Attendance Distribution Pie Chart */}
        <Card>
          <CardHeader className="pb-4">
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-primary shrink-0" />
              <span className="truncate">Today's Distribution</span>
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Present vs Absent breakdown
            </p>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            <div className="w-full">
              <ResponsiveContainer width="100%" height={250} minWidth={250}>
                <PieChart>
                  <Pie
                    data={attendanceDistribution}
                    cx="50%"
                    cy="50%"
                    innerRadius={35}
                    outerRadius={70}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {attendanceDistribution.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap justify-center gap-2 sm:gap-4 mt-4">
              {attendanceDistribution.map((item, index) => (
                <div key={index} className="flex items-center gap-2 min-w-0">
                  <div
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-sm font-medium truncate">
                    {item.name}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent Activity — full-width row now that Quick Actions lives up top */}
      <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0 flex-1">
                <CardTitle className="flex items-center gap-2">
                  <Clock className="h-5 w-5 text-primary shrink-0" />
                  <span className="truncate">Recent Activity</span>
                </CardTitle>
                <p className="text-sm text-muted-foreground mt-1">
                  Today's attendance records
                </p>
              </div>
              <Button variant="ghost" size="sm" asChild className="w-fit">
                <Link href="/attendance" className="flex items-center gap-1">
                  View All
                  <ChevronRight className="h-3 w-3" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            {recentActivity.length === 0 ? (
              <EmptyState
                bare
                icon={Activity}
                title="No recent activity"
                description="Attendance records will appear here"
              />
            ) : (
              recentActivity.map((activity) => {
                const row = (
                  <>
                    <Avatar className="h-10 w-10 sm:h-12 sm:w-12 border-2 border-background shrink-0">
                      <AvatarImage
                        src={getStudentAvatarSrc(
                          activity.avatar,
                          activity.gender
                        )}
                        alt={activity.name}
                      />
                      <AvatarFallback className="bg-primary/10 text-primary font-semibold text-xs sm:text-sm">
                        {getInitials(activity.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate text-sm sm:text-base">
                        {activity.name}
                      </p>
                      <p className="text-xs sm:text-sm text-muted-foreground truncate">
                        {activity.class}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 sm:gap-2 shrink-0">
                      <AttendanceBadge status={activity.status} />
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {activity.time}
                      </span>
                    </div>
                  </>
                );
                const rowClassName =
                  "flex items-center gap-3 sm:gap-4 p-3 rounded-lg transition-colors";

                // A record for a known student opens their profile page; a
                // record whose student can't be resolved stays a plain row.
                return activity.student ? (
                  <Link
                    key={activity.id}
                    href={`/students/${activity.student.id}${origin}`}
                    aria-label={`Open ${activity.name}'s profile`}
                    className={`${rowClassName} outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring`}
                    data-testid={`activity-${activity.id}`}
                  >
                    {row}
                  </Link>
                ) : (
                  <div
                    key={activity.id}
                    className={rowClassName}
                    data-testid={`activity-${activity.id}`}
                  >
                    {row}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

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
    </div>
  );
}
