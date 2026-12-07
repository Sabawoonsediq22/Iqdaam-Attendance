import * as React from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

type LoaderVariant = "orbit" | "skeleton";

/**
 * Page-aware skeleton shapes. Each mirrors the real layout of the page it
 * precedes, so loading feels like a preview rather than a blank placeholder.
 * Grid columns, card counts, section order and block dimensions match the
 * final rendered content at every breakpoint to avoid layout shift.
 */
type SkeletonShape =
  | "generic"
  | "dashboard"
  | "users"
  | "students"
  | "classes"
  | "class-list"
  | "profile"
  | "fees"
  | "notifications"
  | "attendance"
  | "attendance-tiles"
  | "attendance-card"
  | "programs"
  | "teachers"
  | "reports"
  | "settings"
  | "expenses"
  | "exams"
  | "exam-detail"
  | "exam-setup";

type LoaderSize = "sm" | "md" | "lg";

interface LoaderProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: LoaderSize;
  text?: string;
  variant?: LoaderVariant;
  /** Layout preview to show when variant="skeleton" (default: generic). */
  shape?: SkeletonShape;
}

/* Brand mark with dots orbiting around it */
const orbitSizes: Record<LoaderSize, { tile: string; logo: number; dot: string }> = {
  sm: { tile: "h-8 w-8", logo: 16, dot: "h-1 w-1" },
  md: { tile: "h-12 w-12", logo: 26, dot: "h-1.5 w-1.5" },
  lg: { tile: "h-16 w-16", logo: 36, dot: "h-2 w-2" },
};

/* Number of repeating rows in row-based skeletons */
const rowsBySize: Record<LoaderSize, number> = { sm: 2, md: 4, lg: 6 };

const Loader = React.forwardRef<HTMLDivElement, LoaderProps>(
  (
    { className, size = "md", text, variant = "orbit", shape = "generic", ...props },
    ref
  ) => {
    return (
      <div
        ref={ref}
        role="status"
        aria-busy="true"
        className={cn(
          "flex flex-col gap-3",
          variant === "skeleton"
            ? "w-full max-w-lg select-none"
            : "items-center justify-center",
          className
        )}
        {...props}
      >
        {variant === "skeleton" ? (
          <SkeletonPreview size={size} shape={shape} />
        ) : (
          <OrbitLoader size={size} />
        )}

        {text ? (
          <p
            className={cn(
              "animate-pulse text-sm text-muted-foreground",
              variant === "skeleton" && "text-center"
            )}
          >
            {text}
          </p>
        ) : (
          <span className="sr-only">Loading…</span>
        )}
      </div>
    );
  }
);
Loader.displayName = "Loader";

function OrbitLoader({ size }: { size: LoaderSize }) {
  const { tile, logo, dot } = orbitSizes[size];

  return (
    <div className={cn("relative", tile)}>
      {/* Track */}
      <span className="absolute inset-0 rounded-full border border-border" />

      {/* Orbiting dots */}
      <span className="loading-orbit-spin absolute inset-0">
        <span
          className={cn(
            "absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary",
            dot
          )}
        />
        <span
          className={cn(
            "absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 rounded-full bg-primary/30",
            dot
          )}
        />
      </span>

      {/* Breathing brand tile */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="loading-breathe flex h-[58.5%] w-[58.5%] items-center justify-center overflow-hidden rounded-xl border border-card-border bg-card shadow-xs">
          <Image
            src="/iqdaam.jpg"
            alt=""
            width={logo}
            height={logo}
            aria-hidden
            className="object-cover"
          />
        </div>
      </div>
    </div>
  );
}

function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />;
}

function SkeletonPreview({
  size,
  shape,
}: {
  size: LoaderSize;
  shape: SkeletonShape;
}) {
  switch (shape) {
    case "dashboard":
      return <DashboardSkeleton />;
    case "users":
      return <UsersSkeleton rows={rowsBySize[size]} />;
    case "students":
      return <StudentsSkeleton />;
    case "classes":
      return <ClassesSkeleton />;
    case "class-list":
      return <ClassListSkeleton rows={rowsBySize[size]} />;
    case "profile":
      return <ProfileSkeleton />;
    case "fees":
      return <FeesSkeleton />;
    case "notifications":
      return <NotificationsSkeleton rows={rowsBySize[size]} />;
    case "attendance":
      return <AttendanceSkeleton rows={rowsBySize[size]} />;
    case "attendance-tiles":
      return <AttendanceTilesSkeleton rows={rowsBySize[size]} />;
    case "attendance-card":
      return <AttendanceCardSkeleton rows={rowsBySize[size]} />;
    case "programs":
      return <ProgramsSkeleton />;
    case "teachers":
      return <TeachersSkeleton rows={rowsBySize[size]} />;
    case "reports":
      return <ReportsSkeleton />;
    case "settings":
      return <SettingsSkeleton />;
    case "expenses":
      return <ExpensesSkeleton />;
    case "exams":
      return <ExamsSkeleton />;
    case "exam-detail":
      return <ExamDetailSkeleton />;
    case "exam-setup":
      return <ExamSetupSkeleton />;
    default:
      return <GenericSkeleton size={size} />;
  }
}

/* ---------- Shape primitives ---------- */

function PersonRow({ pill = true }: { pill?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <SkeletonBlock className="h-9 w-9 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <SkeletonBlock className="h-3 w-2/3 rounded-full" />
        <SkeletonBlock className="h-2.5 w-1/4 rounded-full" />
      </div>
      {pill && <SkeletonBlock className="h-6 w-14 shrink-0 rounded-full" />}
    </div>
  );
}

/* ---------- Page shapes ---------- */

/* Dashboard: greeting hero + needs-attention card + quick actions card +
   key-metrics grid + finance overview grid + charts grid */
function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {/* Greeting hero */}
      <div className="rounded-xl border border-primary/20 bg-linear-to-br from-primary/10 via-primary/5 to-transparent p-4 sm:p-6 lg:p-8">
        <div className="space-y-1.5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonBlock className="h-6 w-52 rounded-lg" />
              <SkeletonBlock className="h-3.5 w-72 max-w-full rounded-full" />
            </div>
            <div className="flex shrink-0 gap-2">
              <SkeletonBlock className="h-9 w-40 rounded-lg" />
              <SkeletonBlock className="h-9 w-36 rounded-lg" />
            </div>
          </div>
          <div className="mt-4 flex items-center gap-4">
            <SkeletonBlock className="h-3 w-32 rounded-full" />
            <SkeletonBlock className="h-7 w-20 rounded-lg" />
          </div>
        </div>
      </div>

      {/* Needs attention card */}
      <div className="rounded-xl border border-card-border bg-card">
        <div className="px-4 sm:px-6 pb-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonBlock className="h-4 w-40 rounded-lg" />
              <SkeletonBlock className="h-3 w-48 max-w-full rounded-full" />
            </div>
            <SkeletonBlock className="h-8 w-20 shrink-0 rounded-lg" />
          </div>
        </div>
        <div className="px-4 sm:px-6 space-y-2">
          <SkeletonBlock className="h-9 rounded-lg" />
          <SkeletonBlock className="h-9 rounded-lg" />
        </div>
      </div>

      {/* Quick actions card */}
      <div className="rounded-xl border border-card-border bg-card">
        <div className="px-4 sm:px-6 pb-4">
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-5 w-5 shrink-0 rounded-md" />
            <SkeletonBlock className="h-4 w-40 rounded-lg" />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 px-4 sm:px-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      </div>

      {/* Key metrics grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-28 rounded-xl" />
        ))}
      </div>

      {/* Finance overview grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-24 rounded-xl" />
        ))}
      </div>

      {/* Charts grid */}
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
        <SkeletonBlock className="h-72 rounded-xl" />
        <SkeletonBlock className="h-64 rounded-xl" />
      </div>
    </div>
  );
}

/* Users: PageHeader + CardHeader (title + Create User) + user tiles grid */
function UsersSkeleton({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {/* PageHeader */}
      <div className="space-y-2">
        <SkeletonBlock className="h-6 w-32 rounded-lg" />
        <SkeletonBlock className="h-4 w-64 rounded-full" />
      </div>

      {/* Card with header */}
      <div className="rounded-xl border border-card-border bg-card">
        {/* CardHeader: title + Create User button */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between p-4 sm:p-6 border-b">
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-5 w-5 shrink-0 rounded-md" />
            <SkeletonBlock className="h-4 w-24 rounded-lg" />
          </div>
          <SkeletonBlock className="h-9 w-32 rounded-lg" />
        </div>

        {/* CardContent: user tiles */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 p-4 sm:p-6">
          {Array.from({ length: rows }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-3 sm:gap-4 rounded-lg border bg-card p-3 sm:p-4"
            >
              <SkeletonBlock
                className="h-12 w-12 shrink-0 rounded-full ring-2 ring-muted sm:h-14 sm:w-14 md:h-16 md:w-16"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <SkeletonBlock className="h-3.5 w-2/3 rounded-full" />
                <SkeletonBlock className="h-2.5 w-1/2 rounded-full" />
                <div className="flex gap-1.5">
                  <SkeletonBlock className="h-5 w-16 rounded-full" />
                  <SkeletonBlock className="h-5 w-20 rounded-full" />
                </div>
              </div>
              <SkeletonBlock className="h-6 w-6 shrink-0 rounded-md" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* Students: class cards, each holding a responsive tile grid —
   the page header and toolbar above are static */
function StudentsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {[
        { tiles: 8 },
        { tiles: 4 },
      ].map(({ tiles }, i) => (
        <div key={i} className="rounded-xl border border-card-border bg-card">
          {/* CardHeader: icon + class name + count badge */}
          <div className="flex items-center gap-2 px-4 pb-2 pt-4 sm:px-6">
            <SkeletonBlock className="h-5 w-5 shrink-0 rounded-md" />
            <SkeletonBlock className="h-4 w-40 rounded-lg" />
            <SkeletonBlock className="ml-auto h-5 w-20 shrink-0 rounded-full" />
          </div>

          {/* CardContent: student tiles */}
          <div className="grid gap-4 px-4 pb-4 pt-2 sm:px-6 sm:pb-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: tiles }).map((_, j) => (
              <div
                key={j}
                className="relative flex items-center gap-3 rounded-lg border border-card-border bg-card p-4"
              >
                <SkeletonBlock className="h-12 w-12 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <SkeletonBlock className="h-3.5 w-2/3 rounded-full" />
                  <SkeletonBlock className="h-2.5 w-1/2 rounded-full" />
                  <SkeletonBlock className="h-2.5 w-2/5 rounded-full" />
                </div>
                <SkeletonBlock className="absolute right-2 top-2 h-5 w-5 rounded-md" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* Classes: PageHeader + AddClassFormContent + ClassFilters + bulk delete bar + class cards grid */
function ClassesSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {/* PageHeader */}
      <div className="space-y-2">
        <SkeletonBlock className="h-6 w-32 rounded-lg" />
        <SkeletonBlock className="h-4 w-80 rounded-full" />
        <SkeletonBlock className="h-9 w-32 rounded-lg" />
      </div>

      {/* AddClassFormContent placeholder */}
      <div className="rounded-xl border border-card-border bg-card p-4">
        <SkeletonBlock className="h-10 w-32 rounded-lg" />
      </div>

      {/* Bulk delete bar (shown when classes selected) */}
      <div className="sticky top-0 z-30 rounded-lg border bg-background/95 backdrop-blur p-4">
        <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-4 w-40 rounded-full" />
            <SkeletonBlock className="h-8 w-32 rounded-lg" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-8 w-32 rounded-lg" />
            <SkeletonBlock className="h-8 w-32 rounded-lg" />
          </div>
        </div>
      </div>

      {/* ClassFilters */}
      <div className="rounded-lg border bg-muted/30 p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <SkeletonBlock className="h-10 w-full rounded-lg sm:max-w-xs" />
          <div className="flex flex-wrap items-center gap-2">
            <SkeletonBlock className="h-10 w-40 shrink-0 rounded-lg" />
            <SkeletonBlock className="h-10 w-40 shrink-0 rounded-lg" />
            <SkeletonBlock className="h-10 w-36 shrink-0 rounded-lg" />
          </div>
        </div>
      </div>

      {/* Class cards grid */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="relative rounded-xl border border-card-border bg-card"
          >
            {/* Selection checkbox */}
            <SkeletonBlock className="absolute top-3 right-3 h-5 w-5 rounded-md" />

            {/* CardHeader: name + badges + actions */}
            <div className="px-4 sm:px-6 pb-4">
              <div className="flex items-center justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="min-w-0">
                    <SkeletonBlock className="h-4 w-1/3 rounded-lg" />
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <SkeletonBlock className="h-5 w-16 shrink-0 rounded-full" />
                      <SkeletonBlock className="h-5 w-14 shrink-0 rounded-full" />
                    </div>
                  </div>
                </div>
                <SkeletonBlock className="h-8 w-8 shrink-0 rounded-lg" />
              </div>
            </div>

            {/* CardContent: teacher + schedule boxes, duration box, action */}
            <div className="px-4 sm:px-6 space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SkeletonBlock className="h-12 rounded-lg border bg-muted/40" />
                <SkeletonBlock className="h-12 rounded-lg border bg-muted/40" />
              </div>
              <SkeletonBlock className="h-10 rounded-lg border bg-muted/40" />
              <SkeletonBlock className="mt-2 h-10 w-full rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Programs: PageHeader + card grid of name + class-count badge + description */
function ProgramsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {/* PageHeader */}
      <div className="space-y-2">
        <SkeletonBlock className="h-6 w-32 rounded-lg" />
        <SkeletonBlock className="h-4 w-80 rounded-full" />
        <SkeletonBlock className="h-9 w-32 rounded-lg" />
      </div>

      {/* Card grid */}
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-card-border bg-card p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <SkeletonBlock className="h-4 min-w-0 flex-1 rounded-lg" />
                <SkeletonBlock className="h-5 w-16 shrink-0 rounded-full" />
              </div>
              <SkeletonBlock className="h-8 w-8 shrink-0 rounded-md" />
            </div>
            <div className="mt-3 space-y-2">
              <SkeletonBlock className="h-2.5 w-full rounded-full" />
              <SkeletonBlock className="h-2.5 w-5/6 rounded-full" />
              <SkeletonBlock className="h-2.5 w-2/3 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Teachers: PageHeader + Toolbar (search + status/contract filters) + avatar tiles grid */
function TeachersSkeleton({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {/* PageHeader */}
      <div className="space-y-2">
        <SkeletonBlock className="h-6 w-32 rounded-lg" />
        <SkeletonBlock className="h-4 w-80 rounded-full" />
        <SkeletonBlock className="h-9 w-32 rounded-lg" />
      </div>

      {/* Toolbar: search + status filter + contract filter */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <SkeletonBlock className="h-10 w-full rounded-lg sm:max-w-xs" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <SkeletonBlock className="h-10 w-40 shrink-0 rounded-lg" />
          <SkeletonBlock className="h-10 w-44 shrink-0 rounded-lg" />
        </div>
      </div>

      {/* Avatar tiles grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="relative rounded-xl border border-card-border bg-card p-4"
          >
            <div className="flex items-center gap-4">
              <SkeletonBlock className="h-12 w-12 shrink-0 rounded-full ring-2 ring-muted" />
              <div className="min-w-0 flex-1 space-y-2 pr-7">
                <SkeletonBlock className="h-4 w-2/3 rounded-lg" />
                <div className="flex gap-1.5">
                  <SkeletonBlock className="h-5 w-16 rounded-full" />
                  <SkeletonBlock className="h-5 w-20 rounded-full" />
                </div>
              </div>
            </div>
            <SkeletonBlock className="absolute right-2 top-2 h-6 w-6 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}

/* Exams: summary cards first, then toolbar (search + filters), then table rows —
   mirrors the real /exams layout */
function ExamsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      {/* Summary cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-24 rounded-xl" />
        ))}
      </div>

      {/* Toolbar: search + filters */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4">
        <SkeletonBlock className="h-10 w-full rounded-lg sm:max-w-xs" />
        <div className="flex flex-wrap items-center gap-2">
          <SkeletonBlock className="h-10 w-44 shrink-0 rounded-lg" />
          <SkeletonBlock className="h-10 w-40 shrink-0 rounded-lg" />
          <SkeletonBlock className="h-10 w-36 shrink-0 rounded-lg" />
          <SkeletonBlock className="h-10 w-52 shrink-0 rounded-lg" />
        </div>
      </div>

      {/* Table rows: title + type + program + window + status */}
      <div className="rounded-xl border border-card-border bg-card">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center justify-between gap-3 border-b p-4 last:border-b-0"
          >
            <div className="flex min-w-0 items-center gap-3">
              <SkeletonBlock className="h-5 w-40 rounded-lg" />
              <SkeletonBlock className="h-5 w-20 shrink-0 rounded-full" />
            </div>
            <div className="flex items-center gap-3">
              <SkeletonBlock className="hidden h-5 w-28 rounded-lg sm:block" />
              <SkeletonBlock className="hidden h-5 w-24 rounded-lg md:block" />
              <SkeletonBlock className="h-5 w-16 shrink-0 rounded-full" />
              <SkeletonBlock className="h-8 w-16 shrink-0 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Exam detail: back link + title/badges header with action buttons, the
   "Exam Information" card of DetailRows, and the five exam tabs */
function ExamDetailSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      {/* Header: back link, title + status/type/program/term badges, actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-2">
          <SkeletonBlock className="h-8 w-44 rounded-lg" />
          <div className="flex flex-wrap items-center gap-2">
            <SkeletonBlock className="h-6 w-56 rounded-lg" />
            <SkeletonBlock className="h-5 w-20 shrink-0 rounded-full" />
            <SkeletonBlock className="h-5 w-24 shrink-0 rounded-full" />
            <SkeletonBlock className="hidden h-5 w-24 shrink-0 rounded-full sm:block" />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <SkeletonBlock className="h-9 w-24 rounded-lg" />
          <SkeletonBlock className="hidden h-9 w-32 rounded-lg sm:block" />
        </div>
      </div>

      {/* Exam information: 2-column DetailRow grid inside a card */}
      <div className="rounded-xl border border-card-border bg-card p-4 sm:p-6">
        <SkeletonBlock className="h-4 w-40 rounded-lg" />
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-start gap-3">
              <SkeletonBlock className="mt-0.5 h-8 w-8 shrink-0 rounded-md bg-primary/10" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <SkeletonBlock className="h-2.5 w-24 rounded-full" />
                <SkeletonBlock className="h-3.5 w-32 max-w-full rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Tabs: Sessions / Participants / Marks / Results / Settings */}
      <div className="flex w-fit gap-2 rounded-lg border bg-muted/30 p-1">
        <SkeletonBlock className="h-8 w-20 rounded-md" />
        <SkeletonBlock className="h-8 w-24 rounded-md" />
        <SkeletonBlock className="h-8 w-20 rounded-md" />
        <SkeletonBlock className="h-8 w-16 rounded-md" />
        <SkeletonBlock className="h-8 w-20 rounded-md" />
      </div>
    </div>
  );
}

/* Exam setup dialog: compact list of named rows (exam types / rooms), each
   with small edit/delete actions — mirrors the dialog's bordered list */
function ExamSetupSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-4" aria-hidden>
      <div className="divide-y rounded-lg border border-card-border bg-card">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-2 px-3 py-2.5">
            <SkeletonBlock className="h-4 w-36 rounded-full" />
            <div className="flex shrink-0 items-center gap-1">
              <SkeletonBlock className="h-7 w-7 rounded-md" />
              <SkeletonBlock className="h-7 w-7 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Notifications: Toolbar (filters + Mark All Read) + list of separate notification Cards */
function NotificationsSkeleton({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      {/* Toolbar: filter select + Mark All Read button */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SkeletonBlock className="h-10 w-44 shrink-0 rounded-lg" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
          <SkeletonBlock className="h-10 w-40 shrink-0 rounded-lg" />
          <SkeletonBlock className="h-9 w-32 rounded-lg" />
        </div>
      </div>

      {/* Notification rows */}
      <div className="space-y-4">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="flex items-start gap-4 rounded-xl border border-card-border bg-card p-6"
          >
            {/* Type icon */}
            <SkeletonBlock className="h-8 w-8 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <SkeletonBlock className="h-3.5 w-3/4 rounded-full" />
              <SkeletonBlock className="h-2.5 w-full rounded-full" />
              <SkeletonBlock className="h-2.5 w-1/3 rounded-full" />
              <div className="flex gap-2 pt-1">
                <SkeletonBlock className="h-8 w-24 rounded-lg" />
                <SkeletonBlock className="h-8 w-24 rounded-lg" />
              </div>
            </div>
            {/* Time */}
            <SkeletonBlock className="h-2.5 w-14 shrink-0 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

/* Attendance tiles only: bordered 2-column grid of students with three
   status buttons — the card header and save footer above/below are static */
function AttendanceTilesSkeleton({ rows }: { rows: number }) {
  return (
    <div className="grid gap-3 sm:gap-4 lg:grid-cols-2" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 sm:gap-4 rounded-lg border bg-card p-3 sm:p-4"
        >
          <SkeletonBlock
            className="h-12 w-12 shrink-0 rounded-full ring-2 ring-muted sm:h-14 sm:w-14 md:h-16 md:w-16"
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <SkeletonBlock className="h-3.5 w-2/3 rounded-full" />
            <SkeletonBlock className="h-2.5 w-1/2 rounded-full" />
            <SkeletonBlock className="h-2.5 w-1/3 rounded-full" />
          </div>
          {/* Attendance status badge */}
          <SkeletonBlock className="hidden h-6 w-16 shrink-0 rounded-full sm:block" />
          {/* Present / late / absent buttons */}
          <div className="flex shrink-0 gap-1">
            {[0, 1, 2].map((_, j) => (
              <SkeletonBlock key={j} className="h-9 w-9 rounded-md" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* Whole attendance card: header row + tiles + save footer (chrome that the
   page has not rendered yet while the class is still loading) */
function AttendanceCardSkeleton({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col" aria-hidden>
      {/* CardHeader: class name + date + count badge + bulk menu */}
      <div className="flex items-start justify-between gap-3 pb-4">
        <div className="min-w-0 flex-1 space-y-2">
          <SkeletonBlock className="h-5 w-52 max-w-full rounded-lg" />
          <SkeletonBlock className="h-3 w-36 rounded-full" />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <SkeletonBlock className="h-6 w-24 rounded-full" />
          <SkeletonBlock className="h-9 w-9 rounded-md" />
        </div>
      </div>

      <AttendanceTilesSkeleton rows={rows} />

      {/* Save footer */}
      <div className="mt-4 flex items-center justify-center border-t pt-6">
        <SkeletonBlock className="h-10 w-44 rounded-lg" />
      </div>
    </div>
  );
}

/* Attendance: class/date toolbar + the full card (Suspense covers whole page) */
function AttendanceSkeleton({ rows }: { rows: number }) {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      {/* Class / date toolbar */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:items-center sm:p-4">
        <SkeletonBlock className="h-10 w-full rounded-lg sm:w-64" />
        <SkeletonBlock className="h-10 w-full rounded-lg sm:w-48" />
      </div>

      {/* Class card: header + tiles + save footer */}
      <div className="rounded-xl border border-card-border bg-card p-4 sm:p-6">
        <AttendanceCardSkeleton rows={rows} />
      </div>
    </div>
  );
}

/* Reports: mirrors the Attendance view (default) —
   PageHeader + launcher cards + scheduled strip + filters card +
   4 summary cards + status filter + records table */
function ReportsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {/* PageHeader area: title + description + actions */}
      <div className="space-y-2">
        <SkeletonBlock className="h-6 w-48 rounded-lg" />
        <SkeletonBlock className="h-4 w-80 rounded-full" />
        <div className="flex items-center gap-2">
          <SkeletonBlock className="h-9 w-40 rounded-lg" />
          <SkeletonBlock className="h-9 w-32 rounded-lg" />
          <SkeletonBlock className="h-9 w-9 rounded-lg" />
        </div>
      </div>

      {/* Report launcher: 3 cards (Attendance, Financial, Examinations) */}
      <div className="grid gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="flex items-start gap-3 rounded-lg border bg-card p-4"
          >
            <SkeletonBlock className="h-10 w-10 shrink-0 rounded-md" />
            <div className="min-w-0 space-y-2">
              <SkeletonBlock className="h-4 w-28 rounded-lg" />
              <SkeletonBlock className="h-3 w-48 rounded-full" />
              <SkeletonBlock className="h-3 w-12 rounded-full" />
            </div>
          </div>
        ))}
      </div>

      {/* Inline scheduled-report strip */}
      <div className="rounded-xl border border-card-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <SkeletonBlock className="h-3 w-24 rounded-full" />
          <SkeletonBlock className="h-5 w-16 rounded-full" />
          <SkeletonBlock className="h-5 w-20 rounded-full" />
          <SkeletonBlock className="h-3 w-32 rounded-full" />
          <SkeletonBlock className="h-5 w-20 rounded-lg" />
          <SkeletonBlock className="h-5 w-20 rounded-lg" />
        </div>
      </div>

      {/* Date range + class/student filters card */}
      <div className="rounded-xl border border-card-border bg-card p-4">
        {/* Range presets */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 mt-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonBlock key={i} className="h-8 w-20 rounded-lg" />
            ))}
          </div>
          <SkeletonBlock className="h-3 w-32 rounded-full" />
        </div>

        {/* Custom date inputs (shown when preset=custom) */}
        <div className="mt-3 flex flex-wrap items-end gap-2 border-t pt-3">
          <div className="space-y-1">
            <SkeletonBlock className="h-2.5 w-12 rounded-full" />
            <SkeletonBlock className="h-9 w-40 rounded-lg" />
          </div>
          <div className="space-y-1">
            <SkeletonBlock className="h-2.5 w-12 rounded-full" />
            <SkeletonBlock className="h-9 w-40 rounded-lg" />
          </div>
        </div>

        {/* Class + Student selects */}
        <div className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <SkeletonBlock className="h-2.5 w-12 rounded-full" />
            <SkeletonBlock className="h-9 w-full rounded-lg" />
          </div>
          <div className="space-y-1.5">
            <SkeletonBlock className="h-2.5 w-16 rounded-full" />
            <SkeletonBlock className="h-9 w-full rounded-lg" />
          </div>
        </div>

        {/* Active filter badges + Clear all */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <SkeletonBlock className="h-5 w-24 rounded-full" />
          <SkeletonBlock className="h-5 w-28 rounded-full" />
          <SkeletonBlock className="h-8 w-20 rounded-lg" />
        </div>
      </div>

      {/* 4 Summary cards (KPIs) */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-xl border bg-card p-4">
            <SkeletonBlock className="h-4 w-8 shrink-0 rounded-md" />
            <SkeletonBlock className="mt-2 h-7 w-20 rounded-lg" />
            <SkeletonBlock className="mt-1 h-10 w-24 rounded-lg" />
            <SkeletonBlock className="mt-2 h-3 w-32 rounded-full" />
          </div>
        ))}
      </div>

      {/* Status filter bar (shown when filtering) */}
      <div className="flex items-center gap-2">
        <SkeletonBlock className="h-4 w-16 rounded-full" />
        <SkeletonBlock className="h-5 w-16 rounded-full" />
        <SkeletonBlock className="h-4 w-12 rounded-full" />
        <SkeletonBlock className="h-8 w-16 rounded-lg" />
      </div>

      {/* Attendance Records table */}
      <div className="rounded-xl border border-card-border bg-card">
        {/* Table header */}
        <div className="flex items-center gap-4 border-b p-4">
          <SkeletonBlock className="h-4 w-16 rounded-full" />
          <SkeletonBlock className="h-4 w-20 rounded-full" />
          <SkeletonBlock className="hidden h-4 w-16 rounded-full sm:block" />
          <SkeletonBlock className="h-4 w-16 rounded-full" />
          <SkeletonBlock className="ml-auto h-8 w-20 rounded-lg" />
        </div>

        {/* Table rows */}
        <div className="divide-y divide-card-border">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 p-4">
              <SkeletonBlock className="h-4 w-20 rounded-full" />
              <div className="flex min-w-0 items-center gap-3 flex-1">
                <SkeletonBlock className="h-8 w-8 shrink-0 rounded-full" />
                <div className="min-w-0 space-y-1.5">
                  <SkeletonBlock className="h-3.5 w-2/3 rounded-full" />
                  <SkeletonBlock className="h-2.5 w-1/3 rounded-full" />
                </div>
              </div>
              <SkeletonBlock className="hidden h-4 w-16 text-muted-foreground sm:block" />
              <SkeletonBlock className="h-5 w-16 rounded-full" />
              <SkeletonBlock className="ml-auto h-8 w-16 rounded-lg" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* Settings: PageHeader + 3-column (Profile / Appearance / Notification Preferences)
   row on md+, then Danger Zone card full width */
function SettingsSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {/* PageHeader */}
      <div className="space-y-2">
        <SkeletonBlock className="h-6 w-32 rounded-lg" />
        <SkeletonBlock className="h-4 w-80 rounded-full" />
      </div>

      {/* Profile Information + Appearance + Notification Preferences */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Profile Information card */}
        <div className="rounded-xl border border-card-border bg-card p-4 sm:p-6">
          <div className="space-y-2 pb-4">
            <SkeletonBlock className="h-4 w-44 rounded-lg" />
            <SkeletonBlock className="h-3 w-64 max-w-full rounded-full" />
          </div>

          {/* Avatar block */}
          <div className="flex items-center gap-6 rounded-lg border bg-muted/30 p-4">
            <SkeletonBlock className="h-20 w-20 shrink-0 rounded-full" />
            <div className="space-y-3">
              <SkeletonBlock className="h-8 w-32 rounded-lg" />
              <SkeletonBlock className="h-3 w-40 rounded-full" />
            </div>
          </div>

          {/* Name / email inputs + save button */}
          <div className="mt-5 space-y-4">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <SkeletonBlock className="h-3 w-24 rounded-full" />
                <SkeletonBlock className="h-10 w-full rounded-lg" />
              </div>
            ))}
            <SkeletonBlock className="h-10 w-32 rounded-lg" />
          </div>
        </div>

        {/* Appearance card */}
        <div className="rounded-xl border border-card-border bg-card p-4 sm:p-6">
          <div className="space-y-2 pb-4">
            <SkeletonBlock className="h-4 w-36 rounded-lg" />
            <SkeletonBlock className="h-3 w-56 max-w-full rounded-full" />
          </div>
          <div className="mt-5 space-y-4">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="flex items-center gap-2">
                <SkeletonBlock className="h-9 w-24 rounded-lg" />
                <SkeletonBlock className="h-9 w-24 rounded-lg" />
              </div>
            ))}
          </div>
        </div>

        {/* Notification Preferences card */}
        <div className="rounded-xl border border-card-border bg-card p-4 sm:p-6">
          <div className="space-y-2 pb-4">
            <SkeletonBlock className="h-4 w-44 rounded-lg" />
            <SkeletonBlock className="h-3 w-64 max-w-full rounded-full" />
          </div>
          <div className="mt-5 space-y-6">
            <div className="grid gap-3 sm:grid-cols-2">
              {Array.from({ length: 2 }).map((_, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 p-4"
                >
                  <div className="space-y-0.5">
                    <SkeletonBlock className="h-3.5 w-2/5 rounded-full" />
                    <SkeletonBlock className="h-2.5 w-3/5 rounded-full" />
                  </div>
                  <SkeletonBlock className="h-5 w-9 shrink-0 rounded-full" />
                </div>
              ))}
            </div>
            <SkeletonBlock className="h-10 w-full rounded-lg" />
          </div>
        </div>
      </div>

      {/* Danger Zone (destructive border) */}
      <div className="rounded-xl border border-destructive/50 bg-card p-4 sm:p-6">
        <div className="space-y-2 pb-4">
          <SkeletonBlock className="h-4 w-32 rounded-lg" />
          <SkeletonBlock className="h-3 w-80 max-w-full rounded-full" />
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <SkeletonBlock className="h-3.5 w-2/3 rounded-full" />
            <SkeletonBlock className="h-2.5 w-1/2 rounded-full" />
          </div>
          <SkeletonBlock className="h-9 w-40 shrink-0 rounded-lg" />
        </div>
      </div>
    </div>
  );
}

/* Profile (student & teacher): hero card + facts grid + a section card */
function ProfileSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {/* Hero: banner + avatar + identity/badges + edit/delete actions */}
      <div className="overflow-hidden rounded-xl border border-card-border bg-card">
        <SkeletonBlock className="h-20 w-full rounded-none" />
        <div className="flex flex-col gap-4 px-4 pb-4 sm:-mt-12 sm:flex-row sm:items-end sm:justify-between sm:px-6 sm:pb-6">
          <div className="flex min-w-0 gap-4">
            <SkeletonBlock className="-mt-12 h-24 w-24 shrink-0 rounded-full ring-4 ring-background sm:mt-0" />
            <div className="min-w-0 flex-1 space-y-2 pt-2">
              <SkeletonBlock className="h-6 w-48 max-w-full rounded-lg" />
              <SkeletonBlock className="h-3.5 w-64 max-w-full rounded-full" />
              <div className="flex flex-wrap gap-1.5 pt-1">
                <SkeletonBlock className="h-5 w-16 rounded-full" />
                <SkeletonBlock className="h-5 w-20 rounded-full" />
                <SkeletonBlock className="h-5 w-16 rounded-full" />
              </div>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <SkeletonBlock className="h-9 w-24 rounded-lg" />
            <SkeletonBlock className="h-9 w-24 rounded-lg" />
          </div>
        </div>
      </div>

      {/* Facts: Contact + information cards side by side */}
      <div className="grid gap-6 md:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-card-border bg-card p-4 sm:p-6">
            <SkeletonBlock className="h-4 w-36 rounded-lg" />
            <div className="mt-4 space-y-4">
              {Array.from({ length: 3 }).map((_, j) => (
                <div key={j} className="flex items-center gap-3">
                  <SkeletonBlock className="h-8 w-8 shrink-0 rounded-md" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <SkeletonBlock className="h-2.5 w-24 rounded-full" />
                    <SkeletonBlock className="h-3 w-2/3 rounded-full" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Section card: enrolled / taught classes */}
      <div className="rounded-xl border border-card-border bg-card p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <SkeletonBlock className="h-4 w-4 shrink-0 rounded-md" />
            <SkeletonBlock className="h-4 w-36 rounded-lg" />
            <SkeletonBlock className="h-5 w-16 shrink-0 rounded-full" />
          </div>
          <SkeletonBlock className="h-8 w-32 shrink-0 rounded-lg" />
        </div>
        <div className="divide-y divide-card-border">
          {Array.from({ length: 3 }).map((_, j) => (
            <div key={j} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                <SkeletonBlock className="h-3.5 w-2/3 rounded-full" />
                <SkeletonBlock className="h-2.5 w-1/3 rounded-full" />
              </div>
              <SkeletonBlock className="h-4 w-24 shrink-0 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* Class list: divided rows inside an existing card (enrolled / taught) */
function ClassListSkeleton({ rows }: { rows: number }) {
  return (
    <div className="divide-y divide-card-border" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 py-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <SkeletonBlock className="h-3.5 w-2/3 rounded-full" />
            <SkeletonBlock className="h-2.5 w-1/3 rounded-full" />
          </div>
          {/* Clock + time */}
          <SkeletonBlock className="h-4 w-24 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/* Fees: toolbar + monthly stat cards + wide payment cards — no avatars,
   the search/filter row above is static so the toolbar block sits first */
function FeesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      {/* Toolbar: search + month filter + status select */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4">
        <SkeletonBlock className="h-10 w-full rounded-lg sm:max-w-xs" />
        <div className="flex items-center gap-2">
          <SkeletonBlock className="h-10 w-36 shrink-0 rounded-lg" />
          <SkeletonBlock className="h-10 w-48 shrink-0 rounded-lg" />
        </div>
      </div>

      {/* Monthly summary cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-24 rounded-xl" />
        ))}
      </div>

      {/* Total count */}
      <div className="flex justify-end">
        <SkeletonBlock className="h-6 w-32 rounded-full" />
      </div>

      {/* Fee cards: name + class/paid badges + edit button, then amounts */}
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="rounded-xl border border-card-border bg-card p-4 sm:p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <SkeletonBlock className="h-5 w-32 rounded-lg" />
                <SkeletonBlock className="h-5 w-20 shrink-0 rounded-full" />
                <SkeletonBlock className="hidden h-5 w-16 shrink-0 rounded-full sm:block" />
              </div>
              <SkeletonBlock className="h-8 w-16 shrink-0 rounded-lg" />
            </div>
            <SkeletonBlock className="mt-3 h-3 w-2/3 rounded-full" />
            <div className="mt-3 flex flex-wrap gap-2 sm:gap-4">
              {Array.from({ length: 5 }).map((_, j) => (
                <SkeletonBlock key={j} className="h-3 w-20 rounded-full" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Expenses: summary cards first, then toolbar (search + filters), then
   table rows — mirrors the real /expenses layout */
function ExpensesSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden>
      {/* Summary cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-24 rounded-xl" />
        ))}
      </div>

      {/* Toolbar: search + selects + manage categories button */}
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:p-4">
        <SkeletonBlock className="h-10 w-full rounded-lg" />
        <div className="flex flex-wrap items-center gap-2">
          <SkeletonBlock className="h-10 w-40 shrink-0 rounded-lg" />
          <SkeletonBlock className="h-10 w-40 shrink-0 rounded-lg" />
          <SkeletonBlock className="h-10 w-36 shrink-0 rounded-lg" />
          <SkeletonBlock className="h-10 w-36 shrink-0 rounded-lg" />
        </div>
      </div>

      {/* Table rows: title + category + amount + date + status */}
      <div className="rounded-xl border border-card-border bg-card">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center justify-between gap-3 border-b p-4 last:border-b-0"
          >
            <div className="flex min-w-0 items-center gap-3">
              <SkeletonBlock className="h-5 w-36 rounded-lg" />
              <SkeletonBlock className="h-5 w-20 shrink-0 rounded-full" />
            </div>
            <div className="flex items-center gap-3">
              <SkeletonBlock className="hidden h-5 w-24 rounded-lg sm:block" />
              <SkeletonBlock className="hidden h-5 w-24 rounded-lg md:block" />
              <SkeletonBlock className="h-5 w-16 shrink-0 rounded-full" />
              <SkeletonBlock className="h-8 w-16 shrink-0 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* Generic fallback (previous default) */
function GenericSkeleton({ size }: { size: LoaderSize }) {
  return (
    <div className="flex flex-col" aria-hidden>
      <div className="flex items-center gap-3">
        <SkeletonBlock className="h-10 w-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 space-y-2">
          <SkeletonBlock className="h-3.5 w-1/2 rounded-full" />
          <SkeletonBlock className="h-2.5 w-1/3 rounded-full" />
        </div>
      </div>

      <div className="mt-4 flex gap-3">
        <SkeletonBlock className="h-24 flex-1 rounded-xl" />
        <SkeletonBlock className="h-24 flex-1 rounded-xl" />
        <SkeletonBlock className="hidden h-24 flex-1 rounded-xl sm:block" />
      </div>

      <div className="mt-5 space-y-3">
        {Array.from({ length: rowsBySize[size] }).map((_, i) => (
          <PersonRow key={i} />
        ))}
      </div>
    </div>
  );
}

export { Loader };
export type { SkeletonShape };
