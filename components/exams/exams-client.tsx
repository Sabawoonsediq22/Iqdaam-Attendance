"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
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
import { ApiError, humanizeError } from "@/lib/humanizeError";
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

export function ExamsClient() {
  const [search, setSearch] = useState("");
  const [programId, setProgramId] = useState("all");
  const [examTypeId, setExamTypeId] = useState("all");
  const [status, setStatus] = useState("all");
  const [sortValue, setSortValue] = useState("startDate:desc");
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<ExamFormValues | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExamWithDetails | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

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
        description="Create exams, build exam papers, and generate conflict-free timetables."
        actions={
          <div className="flex items-center gap-2 ml-auto">
            <Button
              variant="outline"
              onClick={() => setSetupOpen(true)}
              data-testid="button-exam-setup"
            >
              <Settings2 className="h-4 w-4" />
              Exam Setup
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
      <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3 sm:flex-row sm:flex-wrap sm:items-center sm:p-4">
        <SearchInput
          value={search}
          onChange={(value) => updateFilter("search", value)}
          placeholder="Search exams or terms..."
        />
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Select
            value={programId}
            onValueChange={(value) => updateFilter("programId", value)}
          >
            <SelectTrigger className="w-full sm:w-44">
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
            value={examTypeId}
            onValueChange={(value) => updateFilter("examTypeId", value)}
          >
            <SelectTrigger className="w-full sm:w-40">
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
          <Select value={sortValue} onValueChange={setSortValue}>
            <SelectTrigger className="col-span-2 w-full sm:col-span-1 sm:w-52">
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

      {/* Summary cards */}
      {stats && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <StatsCard
            title="Total Exams"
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
            description="Being prepared"
          />
          <StatsCard
            title="Scheduled / Ongoing"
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
            description="Results lifecycle finished"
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
            {exams.map((exam) => (
              <div
                key={exam.id}
                className="rounded-xl border bg-card p-4"
                data-testid={`exam-card-${exam.id}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/exams/${exam.id}?origin=/exams`}
                    className="min-w-0 flex-1 font-medium leading-snug hover:underline"
                    data-testid={`exam-card-title-${exam.id}`}
                  >
                    {exam.title}
                  </Link>
                  <ExamStatusBadge status={exam.status} />
                </div>
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span>{exam.examType}</span>
                  {exam.program && (
                    <>
                      <span aria-hidden>·</span>
                      <span className="truncate">{exam.program}</span>
                    </>
                  )}
                  {exam.term && (
                    <>
                      <span aria-hidden>·</span>
                      <span>{exam.term}</span>
                    </>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <CalendarRange className="h-3.5 w-3.5" />
                    {formatIsoDate(exam.startDate)} → {formatIsoDate(exam.endDate)}
                  </span>
                  <span aria-hidden>·</span>
                  <span>
                    {exam.sessionCount} session
                    {exam.sessionCount === 1 ? "" : "s"}
                  </span>
                  {exam.participantCount > 0 && (
                    <>
                      <span aria-hidden>·</span>
                      <span>{exam.participantCount} students</span>
                    </>
                  )}
                </div>
                <div className="mt-3 flex items-center justify-end gap-1 border-t pt-2">
                  <Button
                    size="icon"
                    variant="ghost"
                    asChild
                    aria-label={`View ${exam.title}`}
                  >
                    <Link href={`/exams/${exam.id}?origin=/exams`}>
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
                        passingMarks: exam.passingMarks,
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
            ))}
          </div>

          {/* sm+: full table */}
          <div className="hidden rounded-xl border border-card-border bg-card sm:block">
            <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Exam</TableHead>
                <TableHead className="hidden md:table-cell">Type</TableHead>
                <TableHead className="hidden lg:table-cell">Program</TableHead>
                <TableHead className="hidden sm:table-cell">Window</TableHead>
                <TableHead className="hidden xl:table-cell">Marks</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden sm:table-cell">Sessions</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {exams.map((exam) => (
                <TableRow key={exam.id} data-testid={`exam-row-${exam.id}`}>
                  <TableCell className="max-w-[220px]">
                    <Link
                      href={`/exams/${exam.id}?origin=/exams`}
                      className="block truncate font-medium hover:underline"
                      data-testid={`exam-title-${exam.id}`}
                    >
                      {exam.title}
                    </Link>
                    {exam.term && (
                      <span className="text-xs text-muted-foreground">
                        {exam.term}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <span className="text-sm text-muted-foreground">
                      {exam.examType}
                    </span>
                  </TableCell>
                  <TableCell className="hidden max-w-[160px] truncate lg:table-cell">
                    <span className="text-sm text-muted-foreground">
                      {exam.program ?? "—"}
                    </span>
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap sm:table-cell">
                    <span className="text-sm text-muted-foreground">
                      {formatIsoDate(exam.startDate)} →{" "}
                      {formatIsoDate(exam.endDate)}
                    </span>
                  </TableCell>
                  <TableCell className="hidden xl:table-cell">
                    <span className="text-sm text-muted-foreground">
                      Pass {exam.passingMarks}/{exam.totalMarks}
                    </span>
                  </TableCell>
                  <TableCell>
                    <ExamStatusBadge status={exam.status} />
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <span className="text-sm text-muted-foreground">
                      {exam.sessionCount} session{exam.sessionCount === 1 ? "" : "s"}
                      {exam.participantCount > 0 && (
                        <> · {exam.participantCount} students</>
                      )}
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
                        <Link href={`/exams/${exam.id}?origin=/exams`}>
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
                            passingMarks: exam.passingMarks,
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
              ))}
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
