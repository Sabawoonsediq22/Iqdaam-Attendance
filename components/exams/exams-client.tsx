"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  BookOpenCheck,
  CalendarRange,
  ClipboardList,
  Eye,
  Pencil,
  Plus,
  Settings2,
  Trash2,
  Trophy,
} from "lucide-react";
import OfflineIndicator from "@/components/OfflineIndicator";
import { Loader } from "@/components/loader";
import { PageHeader } from "@/components/page-header";
import { StatsCard } from "@/components/stats-card";
import { EmptyState } from "@/components/empty-state";
import { SearchInput } from "@/components/filters/search-input";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { ExamFormDialog, type ExamFormValues } from "@/components/exams/exam-form-dialog";
import { ExamSetupDialog } from "@/components/exams/exam-setup-dialog";
import { ExamStatusBadge } from "@/components/exams/exam-status-badge";
import {
  useExams,
  useInvalidateExamData,
  type ExamFilters,
  type ExamWithDetails,
} from "@/hooks/use-exams";
import { usePrograms } from "@/hooks/use-programs";
import { useExamTypes } from "@/hooks/use-exam-types";
import { EXAM_STATUSES } from "@/lib/schema";
import { formatIsoDate } from "@/lib/dates";
import { examReadiness, type ExamReadinessStep } from "@/lib/exams/readiness";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const SORT_OPTIONS = [
  { value: "startDate:desc", label: "Start date: newest first" },
  { value: "startDate:asc", label: "Start date: oldest first" },
  { value: "createdAt:desc", label: "Created: newest first" },
  { value: "title:asc", label: "Title: A to Z" },
];

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  ongoing: "Ongoing",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** One concise next action per readiness step, for the list column. */
const NEXT_STEP_LABELS: Record<ExamReadinessStep, string> = {
  cancelled: "—",
  papers: "Add papers",
  participants: "Add participants",
  timetable: "Place papers",
  marks: "Enter marks",
  start: "Start exam",
  publish: "Publish results",
  done: "Complete",
};

export function ExamsClient() {
  const searchParams = useSearchParams();
  const pathname = usePathname();

  // Filters and page live in the URL so returning from an exam restores the
  // exact list view (the detail back link carries this location).
  const [search, setSearch] = useState(() => searchParams.get("search") ?? "");
  const [programId, setProgramId] = useState(
    () => searchParams.get("programId") ?? "all"
  );
  const [examTypeId, setExamTypeId] = useState(
    () => searchParams.get("examTypeId") ?? "all"
  );
  const [status, setStatus] = useState(
    () => searchParams.get("status") ?? "all"
  );
  const [sortValue, setSortValue] = useState(() => {
    const value = searchParams.get("sort") ?? "";
    return SORT_OPTIONS.some((option) => option.value === value)
      ? value
      : "startDate:desc";
  });
  const [page, setPage] = useState(() => {
    const value = Number(searchParams.get("page"));
    return Number.isInteger(value) && value > 0 ? value : 1;
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<ExamFormValues | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExamWithDetails | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  // Keep the URL in step with the view without adding history entries.
  // Native replaceState is integrated with the App Router, so the address
  // stays shareable/refresh-safe without triggering a server navigation.
  const viewQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (programId !== "all") params.set("programId", programId);
    if (examTypeId !== "all") params.set("examTypeId", examTypeId);
    if (status !== "all") params.set("status", status);
    if (sortValue !== "startDate:desc") params.set("sort", sortValue);
    if (page > 1) params.set("page", String(page));
    return params.toString();
  }, [search, programId, examTypeId, status, sortValue, page]);

  useEffect(() => {
    window.history.replaceState(
      null,
      "",
      viewQuery ? `${pathname}?${viewQuery}` : pathname
    );
  }, [viewQuery, pathname]);

  // Build the back link from the same state the URL mirrors, so the origin
  // never lags behind a just-typed filter.
  const origin = viewQuery ? `${pathname}?${viewQuery}` : pathname;
  const fromLink = `?from=${encodeURIComponent(origin)}`;

  const [sort, order] = sortValue.split(":");

  const filters = useMemo<ExamFilters>(
    () => ({
      search: search || undefined,
      programId: programId !== "all" ? programId : undefined,
      examTypeId: examTypeId !== "all" ? examTypeId : undefined,
      status: status !== "all" ? status : undefined,
      sort,
      order,
      page,
      pageSize: 20,
    }),
    [search, programId, examTypeId, status, sort, order, page]
  );

  const { data, isLoading } = useExams(filters);
  const { data: programs = [] } = usePrograms();
  const { data: examTypes = [] } = useExamTypes();
  const invalidateExamData = useInvalidateExamData();

  const exams = data?.data ?? [];
  const stats = data?.stats;

  // Reset to the first page whenever the filters change.
  const updateFilter = <K extends keyof typeof filters>(
    key: K,
    value: (typeof filters)[K]
  ) => {
    setPage(1);
    if (key === "search") setSearch(value as string);
    if (key === "programId") setProgramId(value as string);
    if (key === "examTypeId") setExamTypeId(value as string);
    if (key === "status") setStatus(value as string);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/exams/${deleteTarget.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const result = await res.json();
        // ApiError so humanizeError shows the server's exact reason verbatim
        // (e.g. "Only draft exams can be deleted…" / "entered marks…") instead
        // of the generic class-module fallback.
        throw new ApiError(result.error || "Failed to delete exam");
      }
      toast.success("Exam deleted");
      invalidateExamData();
      setDeleteTarget(null);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setDeleting(false);
    }
  };

  const totalPageCount = data ? Math.max(1, Math.ceil(data.total / 20)) : 1;

  return (
    <div className="flex flex-col gap-4" data-testid="exams-page">
      <OfflineIndicator />
      <PageHeader
        description="Plan exams, place papers, record marks, and publish results."
        actions={
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="ghost"
              onClick={() => setSetupOpen(true)}
              data-testid="button-exam-setup"
            >
              <Settings2 className="h-4 w-4" />
              Setup
            </Button>
            <Button
              onClick={() => {
                setEditingExam(null);
                setFormOpen(true);
              }}
              data-testid="button-add-exam"
            >
              <Plus className="h-4 w-4" />
              New Exam
            </Button>
          </div>
        }
      />

      {/* Toolbar: search + filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <SearchInput
          value={search}
          onChange={(value) => updateFilter("search", value)}
          placeholder="Search exams..."
        />
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Select
            value={programId}
            onValueChange={(value) => updateFilter("programId", value)}
          >
            <SelectTrigger className="w-full sm:w-40">
              <SelectValue placeholder="Program" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All programs</SelectItem>
              {programs.map((program) => (
                <SelectItem key={program.id} value={program.id}>
                  {program.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={status}
            onValueChange={(value) => updateFilter("status", value)}
          >
            <SelectTrigger className="w-full sm:w-36">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {EXAM_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {STATUS_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={examTypeId}
            onValueChange={(value) => updateFilter("examTypeId", value)}
          >
            <SelectTrigger className="w-full sm:w-36">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {examTypes.map((type) => (
                <SelectItem key={type.id} value={type.id}>
                  {type.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={sortValue} onValueChange={setSortValue}>
            <SelectTrigger className="col-span-2 w-full sm:col-span-1 sm:w-48">
              <SelectValue placeholder="Sort" />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Summary */}
      {stats && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatsCard
            title="Total"
            value={stats.total}
            icon={Trophy}
            tone="primary"
            description={`${stats.cancelled} cancelled`}
          />
          <StatsCard
            title="Draft"
            value={stats.draft}
            icon={ClipboardList}
            tone="info"
            description="Being set up"
          />
          <StatsCard
            title="In progress"
            value={stats.scheduled + stats.ongoing}
            icon={CalendarRange}
            tone="warning"
            description={`${stats.scheduled} scheduled · ${stats.ongoing} ongoing`}
          />
          <StatsCard
            title="Completed"
            value={stats.completed}
            icon={BookOpenCheck}
            tone="success"
            description="Finished"
          />
        </div>
      )}

      {/* Content */}
      {isLoading ? (
        <Loader variant="skeleton" shape="exams" className="max-w-none" />
      ) : exams.length === 0 ? (
        search || programId !== "all" || examTypeId !== "all" || status !== "all" ? (
          <EmptyState
            icon={ClipboardList}
            title="No exams match your filters"
            description="Try adjusting the search or clearing a filter."
          />
        ) : (
          <EmptyState
            icon={Trophy}
            title="No examinations yet"
            description="Create your first exam to start building exam papers and timetables."
            action={
              <Button
                onClick={() => {
                  setEditingExam(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                New Exam
              </Button>
            }
          />
        )
      ) : (
        <div className="flex flex-col gap-3" data-testid="exams-list">
          {/* Mobile: compact cards */}
          <div className="flex flex-col gap-3 sm:hidden">
            {exams.map((exam) => {
              const { step } = examReadiness({
                status: exam.status,
                resultsPublished: Boolean(exam.resultsPublishedAt),
                activeSessionCount: exam.activeSessionCount,
                placedCount: exam.placedCount,
                participantCount: exam.participantCount,
                requiredMarkEntries: exam.requiredMarkEntries,
                recordedMarkEntries: exam.recordedMarkEntries,
              });
              return (
                <div
                  key={exam.id}
                  className="rounded-xl border bg-card p-4"
                  data-testid={`exam-card-${exam.id}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/exams/${exam.id}${fromLink}`}
                        className="block truncate font-medium hover:underline"
                        data-testid={`exam-card-title-${exam.id}`}
                      >
                        {exam.title}
                      </Link>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {[exam.examType, exam.program].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <ExamStatusBadge status={exam.status} />
                  </div>

                  <div className="mt-3 space-y-1 text-sm text-muted-foreground">
                    <p>
                      {formatIsoDate(exam.startDate)} → {formatIsoDate(exam.endDate)}
                    </p>
                    <p className="text-xs">
                      {exam.sessionCount} paper{exam.sessionCount === 1 ? "" : "s"}
                      {" · "}
                      {exam.participantCount} student
                      {exam.participantCount === 1 ? "" : "s"}
                    </p>
                  </div>

                  {step !== "done" && step !== "cancelled" ? (
                    <p className="mt-3 text-sm">
                      <span className="text-muted-foreground">Next: </span>
                      <span className="font-medium text-foreground">
                        {NEXT_STEP_LABELS[step]}
                      </span>
                    </p>
                  ) : step === "done" ? (
                    <p className="mt-3 text-sm text-muted-foreground">All set</p>
                  ) : null}

                  <div className="mt-3 flex items-center justify-end gap-1 border-t pt-2">
                    <Button size="icon" variant="ghost" asChild aria-label={`View ${exam.title}`}>
                      <Link href={`/exams/${exam.id}${fromLink}`}>
                        <Eye className="h-4 w-4" />
                      </Link>
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Edit ${exam.title}`}
                      disabled={exam.status === "cancelled"}
                      onClick={() => {
                        setEditingExam({
                          id: exam.id,
                          title: exam.title,
                          examTypeId: exam.examTypeId,
                          programId: exam.programId,
                          term: exam.term,
                          description: exam.description,
                          startDate: exam.startDate,
                          endDate: exam.endDate,
                          totalMarks: exam.totalMarks,
                          passPercent: exam.passPercent,
                          gradeBands: exam.gradeBands,
                        });
                        setFormOpen(true);
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Delete ${exam.title}`}
                      disabled={exam.status !== "draft"}
                      title={
                        exam.status !== "draft"
                          ? "Only draft exams can be deleted — cancel instead"
                          : "Delete exam"
                      }
                      onClick={() => setDeleteTarget(exam)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* sm+: full table */}
          <div className="hidden rounded-xl border border-card-border bg-card sm:block">
            <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Exam</TableHead>
                <TableHead className="hidden md:table-cell">Window</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden lg:table-cell">Next step</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {exams.map((exam) => {
                const { step } = examReadiness({
                  status: exam.status,
                  resultsPublished: Boolean(exam.resultsPublishedAt),
                  activeSessionCount: exam.activeSessionCount,
                  placedCount: exam.placedCount,
                  participantCount: exam.participantCount,
                  requiredMarkEntries: exam.requiredMarkEntries,
                  recordedMarkEntries: exam.recordedMarkEntries,
                });
                return (
                <TableRow key={exam.id} data-testid={`exam-row-${exam.id}`}>
                  <TableCell className="max-w-[280px]">
                    <Link
                      href={`/exams/${exam.id}${fromLink}`}
                      className="block truncate font-medium hover:underline"
                      data-testid={`exam-title-${exam.id}`}
                    >
                      {exam.title}
                    </Link>
                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                      {[exam.examType, exam.program, exam.term].filter(Boolean).join(" · ")}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground sm:hidden">
                      {formatIsoDate(exam.startDate)} → {formatIsoDate(exam.endDate)}
                    </div>
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap md:table-cell">
                    <span className="text-sm text-muted-foreground">
                      {formatIsoDate(exam.startDate)} → {formatIsoDate(exam.endDate)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <ExamStatusBadge status={exam.status} />
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    <span className={cn("text-sm", step === "done" || step === "cancelled" ? "text-muted-foreground" : "text-foreground")}>
                      {NEXT_STEP_LABELS[step]}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        asChild
                        aria-label={`View ${exam.title}`}
                      >
                        <Link href={`/exams/${exam.id}${fromLink}`}>
                          <Eye className="h-4 w-4" />
                        </Link>
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Edit ${exam.title}`}
                        disabled={exam.status === "cancelled"}
                        onClick={() => {
                          setEditingExam({
                            id: exam.id,
                            title: exam.title,
                            examTypeId: exam.examTypeId,
                            programId: exam.programId,
                            term: exam.term,
                            description: exam.description,
                            startDate: exam.startDate,
                            endDate: exam.endDate,
                            totalMarks: exam.totalMarks,
                            passPercent: exam.passPercent,
                            gradeBands: exam.gradeBands,
                          });
                          setFormOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${exam.title}`}
                        disabled={exam.status !== "draft"}
                        title={
                          exam.status !== "draft"
                            ? "Only draft exams can be deleted — cancel instead"
                            : "Delete exam"
                        }
                        onClick={() => setDeleteTarget(exam)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
                );
              })}
            </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Pagination */}
      {data && data.total > 20 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            Showing {(data.page - 1) * 20 + 1}–
            {Math.min(data.page * 20, data.total)} of {data.total}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPageCount}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Dialogs */}
      <ExamFormDialog
        open={formOpen}
        onOpenChange={(next) => {
          setFormOpen(next);
          if (!next) setEditingExam(null);
        }}
        exam={editingExam}
      />
      <ExamSetupDialog open={setupOpen} onOpenChange={setSetupOpen} />
      <DeleteConfirmationModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Exam"
        description={`"${deleteTarget?.title ?? ""}" is a draft and will be removed permanently, including its sessions and roster.`}
        isDeleting={deleting}
      />
    </div>
  );
}
