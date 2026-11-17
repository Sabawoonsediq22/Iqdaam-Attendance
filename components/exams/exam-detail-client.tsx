"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Loader2,
  Pencil,
  Play,
  Timer,
  Trash2,
  UserCheck,
  XCircle,
} from "lucide-react";
import OfflineIndicator from "@/components/OfflineIndicator";
import { Loader } from "@/components/loader";
import { EmptyState } from "@/components/empty-state";
import { DetailRow } from "@/components/detail-row";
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
import { formatIsoDate } from "@/lib/dates";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";
import type { GradeBand } from "@/lib/schema";

/** One forward lifecycle action (plan §3.3) offered on the exam header. */
const STATUS_ACTIONS: Record<
  string,
  { status: "scheduled" | "ongoing" | "completed"; label: string; icon: typeof Play }[]
> = {
  draft: [
    { status: "scheduled", label: "Move to Scheduled", icon: CalendarCheck },
    { status: "ongoing", label: "Start Exam", icon: Play },
  ],
  scheduled: [{ status: "ongoing", label: "Start Exam", icon: Play }],
  ongoing: [{ status: "completed", label: "Mark Completed", icon: CheckCircle2 }],
};

/**
 * Exam detail shell (Phase 1): exam header information, status lifecycle
 * actions (edit / cancel / delete-draft), and the session list. Session
 * management, participants, marks, and scheduling arrive in later phases and
 * will mount as tabs/sections on this page.
 */
export function ExamDetailClient() {
  const params = useParams<{ id: string }>();
  const examId = params.id;

  const [formOpen, setFormOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [advancing, setAdvancing] = useState(false);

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
      <div className="p-4 lg:p-6" data-testid="exam-detail-loading">
        <Loader variant="skeleton" shape="exam-detail" className="max-w-none" />
      </div>
    );
  }

  if (error || !exam) {
    return (
      <div data-testid="exam-detail-error">
        <Button variant="ghost" size="sm" asChild className="mb-4">
          <Link href="/exams">
            <ArrowLeft className="h-4 w-4" />
            Back to Examinations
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

  const gradeBands = (exam.gradeBands as GradeBand[] | null) ?? [];
  const canDelete = exam.status === "draft" && exam.sessionCount === 0;
  const canCancel =
    exam.status !== "cancelled" && exam.status !== "completed" && !exam.resultsPublishedAt;
  const statusActions = STATUS_ACTIONS[exam.status] ?? [];
  const PrimaryStatusIcon = statusActions[0]?.icon;

  return (
    <div className="flex flex-col gap-4" data-testid="exam-detail-page">
      <OfflineIndicator />

      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <Button variant="ghost" size="sm" asChild className="-ml-2">
            <Link href="/exams">
              <ArrowLeft className="h-4 w-4" />
              Back to Examinations
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight">
              {exam.title}
            </h2>
            <ExamStatusBadge status={exam.status} />
            <Badge variant="outline">{exam.examType}</Badge>
            {exam.program && <Badge variant="secondary">{exam.program}</Badge>}
            {exam.term && <Badge variant="secondary">{exam.term}</Badge>}
          </div>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:shrink-0 sm:flex-row sm:items-center">
          {statusActions.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  disabled={advancing}
                  className="w-full justify-between sm:w-auto sm:justify-start"
                >
                  <span className="inline-flex items-center gap-2">
                    {advancing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      PrimaryStatusIcon && <PrimaryStatusIcon className="h-4 w-4" />
                    )}
                    {statusActions[0].label}
                  </span>
                  <ChevronDown className="h-4 w-4 opacity-50 sm:hidden" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {statusActions.map((action) => (
                  <DropdownMenuItem
                    key={action.status}
                    onClick={() =>
                      handleAdvanceStatus(action.status, action.label)
                    }
                  >
                    <action.icon className="h-4 w-4" />
                    {action.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button
            variant="outline"
            className="w-full sm:w-auto"
            onClick={() => setFormOpen(true)}
            disabled={exam.status === "cancelled"}
            data-testid="button-edit-exam"
          >
            <Pencil className="h-4 w-4" />
            Edit
          </Button>
          {canCancel && (
            <Button
              variant="outline"
              className="w-full sm:w-auto"
              onClick={() => setCancelOpen(true)}
            >
              <XCircle className="h-4 w-4" />
              Cancel Exam
            </Button>
          )}
          {canDelete && (
            <Button
              variant="destructive"
              className="w-full sm:w-auto"
              onClick={() => setDeleteOpen(true)}
              data-testid="button-delete-exam"
            >
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          )}
        </div>
      </div>

      {exam.cancelReason && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium">Cancelled</p>
            <p className="text-muted-foreground">{exam.cancelReason}</p>
          </div>
        </div>
      )}

      {/* Exam information */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Exam Information</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <DetailRow
            icon={CalendarDays}
            label="Examination Window"
          >
            {`${formatIsoDate(exam.startDate)} → ${formatIsoDate(exam.endDate)}`}
          </DetailRow>
          <DetailRow
            icon={ClipboardList}
            label="Marks"
          >
            {`Pass ${exam.passingMarks} / ${exam.totalMarks} per paper`}
          </DetailRow>
          <DetailRow
            icon={UserCheck}
            label="Participants"
          >
            {exam.includedCount > 0
              ? `${exam.includedCount} student${exam.includedCount === 1 ? "" : "s"}`
              : "No roster yet"}
          </DetailRow>
          <DetailRow
            icon={Timer}
            label="Sessions"
          >
            {`${exam.sessionCount} session${exam.sessionCount === 1 ? "" : "s"}`}
          </DetailRow>
          {exam.resultsPublishedAt && (
            <DetailRow
              icon={UserCheck}
              label="Results Published"
            >
              {`Yes · ${formatIsoDate(exam.resultsPublishedAt.split("T")[0])}`}
            </DetailRow>
          )}
          <DetailRow
            icon={UserCheck}
            label="Created By"
          >
            {`${exam.createdByName} · ${formatIsoDate(exam.createdAt.split("T")[0])}`}
          </DetailRow>
        </CardContent>
      </Card>

      {exam.description && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Description</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {exam.description}
            </p>
          </CardContent>
        </Card>
      )}

      {gradeBands.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Grade Bands</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {gradeBands.map((band, index) => (
              <Badge key={index} variant="secondary">
                {band.label} ≥ {band.minPercent}%
              </Badge>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Sessions, participants, marks, and results tabs */}
      <Tabs defaultValue="sessions">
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
