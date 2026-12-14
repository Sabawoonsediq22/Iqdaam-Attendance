"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Loader2,
  MoreHorizontal,
  Pencil,
  Play,
  Trash2,
  UserCheck,
  XCircle,
} from "lucide-react";
import OfflineIndicator from "@/components/OfflineIndicator";
import { Loader } from "@/components/loader";
import { EmptyState } from "@/components/empty-state";

import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { ExamFormDialog } from "@/components/exams/exam-form-dialog";
import { ExamCancelDialog } from "@/components/exams/exam-cancel-dialog";
import { ExamStatusBadge } from "@/components/exams/exam-status-badge";
import { ExamSessionsTab } from "@/components/exams/exam-sessions-tab";
import { ExamParticipantsTab } from "@/components/exams/exam-participants-tab";
import { ExamMarksTab } from "@/components/exams/exam-marks-tab";
import { ExamResultsTab } from "@/components/exams/exam-results-tab";
import {
  useExamDetail,
  useInvalidateExamData,
  type ExamDetail,
} from "@/hooks/use-exams";
import { backLabelFor, resolveBackHref } from "@/hooks/use-origin";
import { formatIsoDate } from "@/lib/dates";
import { sortGradeBands } from "@/lib/exams/marks";
import { examReadiness } from "@/lib/exams/readiness";
import { cn } from "@/lib/utils";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import type { GradeBand } from "@/lib/schema";

/** The only manual status move admins need. Scheduling/completion are automatic. */
function canStartExam(status: string, resultsPublishedAt: string | null) {
  return !resultsPublishedAt && (status === "draft" || status === "scheduled");
}

/**
 * Exam detail shell (Phase 1): exam header information, status lifecycle
 * actions (edit / cancel / delete-draft), and the session list. Session
 * management, participants, marks, and scheduling arrive in later phases and
 * will mount as tabs/sections on this page.
 */
export function ExamDetailClient() {
  const params = useParams<{ id: string }>();
  const examId = params.id;
  const searchParams = useSearchParams();
  const backHref = resolveBackHref(searchParams, "/exams");
  const backLabel = backLabelFor(searchParams, "Back to Examinations");

  const [formOpen, setFormOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [tab, setTab] = useState("sessions");
  const [detailsOpen, setDetailsOpen] = useState(false);

  const { data: exam, isLoading, error } = useExamDetail(examId ?? null);
  const invalidateExamData = useInvalidateExamData();

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/exams/${examId}`, { method: "DELETE" });
      if (!res.ok) {
        const result = await res.json();
        // ApiError so humanizeError shows the server's exact reason verbatim
        // instead of the generic class-module fallback.
        throw new ApiError(result.error || "Failed to delete exam");
      }
      toast.success("Exam deleted");
      invalidateExamData();
      window.location.href = "/exams";
    } catch (error) {
      toast.error(humanizeError(error));
      setDeleting(false);
    }
  };

  const handleAdvanceStatus = async (nextStatus: string, label: string) => {
    setAdvancing(true);
    try {
      const res = await fetch(`/api/exams/${examId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) {
        const result = await res.json();
        throw new ApiError(result.error || "Failed to update the exam status");
      }
      toast.success(`${label} — "${exam?.title}"`);
      invalidateExamData();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setAdvancing(false);
    }
  };

  if (isLoading) {
    return (
      <div data-testid="exam-detail-loading">
        <Loader variant="skeleton" shape="exam-detail" className="max-w-none" />
      </div>
    );
  }

  if (error || !exam) {
    return (
      <div data-testid="exam-detail-error">
        <Button variant="ghost" size="sm" asChild className="mb-4">
          <Link href={backHref}>
            <ArrowLeft className="h-4 w-4" />
            {backLabel}
          </Link>
        </Button>
        <EmptyState
          icon={AlertTriangle}
          title="Exam not found"
          description={
            error ? humanizeError(error) : "This exam may have been deleted."
          }
        />
      </div>
    );
  }

  const gradeBands = sortGradeBands(
    (exam.gradeBands as GradeBand[] | null) ?? []
  );
  const canDelete = exam.status === "draft" && exam.sessionCount === 0;
  const canCancel =
    exam.status !== "cancelled" && exam.status !== "completed" && !exam.resultsPublishedAt;
  const showStartAction = canStartExam(exam.status, exam.resultsPublishedAt);

  // Readiness is derived from server counts, so the header always tells the
  // admin the one next thing to do instead of making them infer it from tabs.
  const activeSessions = exam.activeSessionCount;
  const remainingPlacements = Math.max(
    0,
    activeSessions - exam.placedCount
  );
  const { stages, firstPending, step } = examReadiness({
    status: exam.status,
    resultsPublished: Boolean(exam.resultsPublishedAt),
    activeSessionCount: exam.activeSessionCount,
    placedCount: exam.placedCount,
    participantCount: exam.includedCount,
    requiredMarkEntries: exam.requiredMarkEntries,
    recordedMarkEntries: exam.recordedMarkEntries,
  });

  const goToTab = (value: string) => {
    setTab(value);
    requestAnimationFrame(() =>
      document
        .getElementById("exam-tabs")
        ?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
  };

  let nextAction:
    | { label: string; icon: typeof Play; run: () => void }
    | null = null;
  switch (step) {
    case "start":
      nextAction = {
        label: "Start Exam",
        icon: Play,
        run: () => void handleAdvanceStatus("ongoing", "Start Exam"),
      };
      break;
    case "papers":
      nextAction = {
        label: "Add papers",
        icon: ClipboardList,
        run: () => goToTab("sessions"),
      };
      break;
    case "participants":
      nextAction = {
        label: "Add participants",
        icon: UserCheck,
        run: () => goToTab("participants"),
      };
      break;
    case "timetable":
      nextAction = {
        label: `Place ${remainingPlacements} paper${remainingPlacements === 1 ? "" : "s"}`,
        icon: CalendarCheck,
        run: () => goToTab("sessions"),
      };
      break;
    case "marks": {
      const missing = Math.max(
        0,
        exam.requiredMarkEntries - exam.recordedMarkEntries
      );
      nextAction = {
        label: `${missing} mark ${missing === 1 ? "entry" : "entries"} left`,
        icon: Pencil,
        run: () => goToTab("marks"),
      };
      break;
    }
    case "publish":
      nextAction = {
        label: "Publish results",
        icon: CheckCircle2,
        run: () => goToTab("results"),
      };
      break;
    default:
      nextAction = null;
  }

  return (
    <div className="flex flex-col gap-4" data-testid="exam-detail-page">
      <OfflineIndicator />

      <div className="flex flex-col gap-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2 w-fit">
          <Link href={backHref}>
            <ArrowLeft className="h-4 w-4" />
            {backLabel}
          </Link>
        </Button>

        <div className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
                  {exam.title}
                </h1>
                <ExamStatusBadge status={exam.status} />
              </div>
              <p className="text-sm text-muted-foreground">
                {[
                  exam.examType,
                  exam.program,
                  exam.term,
                  `${formatIsoDate(exam.startDate)} → ${formatIsoDate(exam.endDate)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {nextAction && (
                <p className="text-sm">
                  <span className="text-muted-foreground">Next step: </span>
                  <span className="font-medium text-foreground">
                    {nextAction.label}
                  </span>
                </p>
              )}
            </div>

            <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
              {nextAction && (
                <Button
                  className="flex-1 sm:flex-none"
                  onClick={nextAction.run}
                  disabled={advancing}
                  data-testid="button-exam-next"
                >
                  {advancing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <nextAction.icon className="h-4 w-4" />
                  )}
                  {nextAction.label}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label="More exam actions"
                    title="More exam actions"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  {showStartAction && (
                    <DropdownMenuItem
                      disabled={advancing}
                      onClick={() => handleAdvanceStatus("ongoing", "Start Exam")}
                    >
                      <Play className="h-4 w-4" />
                      Start exam
                    </DropdownMenuItem>
                  )}
                  {showStartAction && <DropdownMenuSeparator />}
                  <DropdownMenuItem
                    disabled={exam.status === "cancelled"}
                    onClick={() => setFormOpen(true)}
                    data-testid="button-edit-exam"
                  >
                    <Pencil className="h-4 w-4" />
                    Edit exam
                  </DropdownMenuItem>
                  {canCancel && (
                    <DropdownMenuItem onClick={() => setCancelOpen(true)}>
                      <XCircle className="h-4 w-4" />
                      Cancel exam
                    </DropdownMenuItem>
                  )}
                  {canDelete && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive"
                        onClick={() => setDeleteOpen(true)}
                        data-testid="button-delete-exam"
                      >
                        <Trash2 className="h-4 w-4" />
                        Delete exam
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>
      </div>

      {/* Readiness */}
      {stages.length > 0 && (
        <div className="rounded-xl border bg-card px-4 py-3">
          <div className="grid gap-3 sm:grid-cols-4">
            {stages.map((stage, index) => {
              const isCurrent = stage.key === firstPending?.key;
              return (
                <div key={stage.key} className="flex items-start gap-2.5">
                  <span
                    className={cn(
                      "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-medium",
                      stage.done
                        ? "bg-success/15 text-success"
                        : isCurrent
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                    )}
                  >
                    {stage.done ? <Check className="h-3 w-3" /> : index + 1}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={cn(
                        "text-sm leading-5",
                        isCurrent
                          ? "font-medium text-foreground"
                          : stage.done
                            ? "text-foreground"
                            : "text-muted-foreground"
                      )}
                    >
                      {stage.label}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {stage.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {exam.cancelReason && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium">Cancelled</p>
            <p className="text-muted-foreground">{exam.cancelReason}</p>
          </div>
        </div>
      )}

      <Card>
        <CardHeader className="flex-row items-center justify-between gap-3 space-y-0 pb-3">
          <div className="space-y-1">
            <CardTitle className="text-base">Exam summary</CardTitle>
            <p className="text-sm text-muted-foreground">
              The key setup details, kept out of the way.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDetailsOpen((open) => !open)}
            aria-expanded={detailsOpen}
            aria-controls="exam-summary-details"
          >
            {detailsOpen ? "Hide details" : "Show details"}
            <ChevronDown
              className={cn(
                "h-4 w-4 transition-transform",
                detailsOpen && "rotate-180"
              )}
            />
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Window</p>
              <p className="text-sm">
                {formatIsoDate(exam.startDate)} → {formatIsoDate(exam.endDate)}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Pass rule</p>
              <p className="text-sm">
                Pass ≥ {exam.passPercent}% overall · {exam.totalMarks} per paper
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">People</p>
              <p className="text-sm">
                {exam.includedCount} student{exam.includedCount === 1 ? "" : "s"} ·{" "}
                {exam.sessionCount} session{exam.sessionCount === 1 ? "" : "s"}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Results</p>
              <p className="text-sm">
                {exam.resultsPublishedAt
                  ? `Published ${formatIsoDate(exam.resultsPublishedAt.split("T")[0])}`
                  : "Not published"}
              </p>
            </div>
          </div>

          {detailsOpen && (
            <div
              id="exam-summary-details"
              className="grid gap-4 border-t pt-4 sm:grid-cols-2"
            >
              <div className="space-y-1 sm:col-span-2">
                <p className="text-xs font-medium text-muted-foreground">Description</p>
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {exam.description || "No description."}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Created by</p>
                <p className="text-sm">
                  {exam.createdByName} · {formatIsoDate(exam.createdAt.split("T")[0])}
                </p>
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">Grade bands</p>
                {gradeBands.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {gradeBands.map((band, index) => (
                      <Badge key={index} variant="secondary">
                        {band.label} ≥ {band.minPercent}%
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Pass / fail only.
                  </p>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Sessions, participants, marks, and results tabs */}
      <Tabs
        id="exam-tabs"
        value={tab}
        onValueChange={setTab}
        className="scroll-mt-4"
      >
        <TabsList className="grid h-auto w-full grid-cols-4 sm:inline-flex sm:h-10 sm:w-auto">
          <TabsTrigger value="sessions" className="h-auto min-w-0 px-1 py-2 text-xs sm:px-3 sm:py-1.5 sm:text-sm">
            Sessions
          </TabsTrigger>
          <TabsTrigger value="participants" className="h-auto min-w-0 px-1 py-2 text-xs sm:px-3 sm:py-1.5 sm:text-sm">
            Participants
          </TabsTrigger>
          <TabsTrigger value="marks" className="h-auto min-w-0 px-1 py-2 text-xs sm:px-3 sm:py-1.5 sm:text-sm">
            Marks
          </TabsTrigger>
          <TabsTrigger value="results" className="h-auto min-w-0 px-1 py-2 text-xs sm:px-3 sm:py-1.5 sm:text-sm">
            Results
          </TabsTrigger>
        </TabsList>
        <TabsContent value="sessions" className="mt-4">
          <ExamSessionsTab exam={exam} />
        </TabsContent>
        <TabsContent value="participants" className="mt-4">
          <ExamParticipantsTab exam={exam} />
        </TabsContent>
        <TabsContent value="marks" className="mt-4">
          <ExamMarksTab exam={exam} />
        </TabsContent>
        <TabsContent value="results" className="mt-4">
          <ExamResultsTab exam={exam} />
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <ExamFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        exam={exam as ExamDetail}
      />
      <ExamCancelDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        examId={examId}
        examTitle={exam.title}
      />
      <DeleteConfirmationModal
        isOpen={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={handleDelete}
        title="Delete Exam"
        description={`"${exam.title}" is a draft and will be removed permanently.`}
        isDeleting={deleting}
      />
    </div>
  );
}
