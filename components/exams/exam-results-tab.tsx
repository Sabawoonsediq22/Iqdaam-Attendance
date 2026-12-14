"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ResponsiveDialog } from "@/components/responsive-dialog";
import {
  Award,
  CheckCircle2,
  Loader2,
  PenLine,
  ShieldBan,
  Upload,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import {
  useCorrectResult,
  useExamResults,
  usePublishResults,
  type ExamDetail,
  type ExamResultRow,
} from "@/hooks/use-exams";
import { humanizeError } from "@/lib/humanizeError";
import { formatIsoDate } from "@/lib/dates";
import { toast } from "sonner";
import { Loader } from "../loader";

type MarkStatus = "present" | "absent" | "exempt";

/** One prefilled correction row (the student's current saved marks). */
interface CorrectionDraft {
  sessionId: string;
  sessionTitle: string;
  maxMarks: number;
  marks: string;
  status: MarkStatus;
}

/** The student being corrected — mounting the dialog requires it. */
interface CorrectionTarget {
  student: ExamResultRow;
  drafts: CorrectionDraft[];
}

const STATUS_OPTIONS: { value: MarkStatus; label: string }[] = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "exempt", label: "Exempt" },
];

/**
 * Plan §11.2: a withheld result (every session absent/exempt) is rendered
 * as "Withheld", never as a failing score.
 */
function isWithheld(result: ExamResultRow): boolean {
  return (
    result.totalSessions > 0 &&
    !result.passed &&
    result.grade === null &&
    result.obtained === "0.00" &&
    result.percent === "0.00"
  );
}

/**
 * "obtained / total" when the snapshot has a denominator; older rows (or an
 * all-absent exam) fall back to the obtained value alone.
 */
function obtainedLabel(result: ExamResultRow): string {
  return result.totalMarks === "0.00"
    ? result.obtained
    : `${result.obtained} / ${result.totalMarks}`;
}

/**
 * The Results tab (plan §11.3): the publication transaction trigger with
 * missing-marks reporting, then the published list with per-student
 * authorized corrections.
 */
export function ExamResultsTab({ exam }: { exam: ExamDetail }) {
  const { data: results = [], isLoading } = useExamResults(exam.id);
  const publishResults = usePublishResults(exam.id);
  const correctResult = useCorrectResult(exam.id);

  const publishing = publishResults.isPending;
  const [missingCount, setMissingCount] = useState<number | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [correctionTarget, setCorrectionTarget] = useState<CorrectionTarget | null>(
    null
  );

  const published = exam.resultsPublishedAt !== null;
  const sessions = exam.sessions.filter(
    (session) => session.status !== "cancelled"
  );
  const canPublish =
    !published &&
    (exam.status === "ongoing" || exam.status === "completed") &&
    sessions.length > 0;
  const marksReady =
    exam.requiredMarkEntries > 0 &&
    exam.recordedMarkEntries >= exam.requiredMarkEntries;

  const handlePublish = async () => {
    setMissingCount(null);
    try {
      // The mutation invalidates the exam detail and results caches and
      // awaits the refetch, so the table (and the published header) update
      // before this resolves — no manual reload needed.
      const data = await publishResults.mutateAsync();
      setPublishOpen(false);
      toast.success(
        `Results published for ${data.published} student${
          data.published === 1 ? "" : "s"
        }${data.withheld > 0 ? ` — ${data.withheld} withheld` : ""}`
      );
    } catch (error) {
      const missing = (
        error as Error & { missing?: { studentId: string; sessionId: string }[] }
      ).missing;
      if (Array.isArray(missing) && missing.length > 0) {
        setMissingCount(missing.length);
      }
      toast.error(humanizeError(error));
    }
  };

  /**
   * Opens the correction dialog with the student's current marks prefilled:
   * fetches every session's grid and extracts the student's row — plain
   * async in the click handler, so no setState-in-effect is needed.
   */
  const openCorrection = async (student: ExamResultRow) => {
    toast.loading("Loading current marks…", { id: "correction-load" });
    try {
      const grids = await Promise.all(
        sessions.map(async (session) => {
          const res = await fetch(
            `/api/exams/${exam.id}/sessions/${session.id}/marks`
          );
          if (!res.ok) throw new Error("Failed to load the marks grid");
          return (await res.json()) as {
            session: { id: string; title: string; effectiveMaxMarks: number };
            rows: {
              studentId: string;
              marks: string | null;
              status: MarkStatus;
            }[];
          };
        })
      );

      const drafts: CorrectionDraft[] = grids.map((grid) => {
        const row = grid.rows.find((item) => item.studentId === student.studentId);
        return {
          sessionId: grid.session.id,
          sessionTitle: grid.session.title,
          maxMarks: grid.session.effectiveMaxMarks,
          marks: row?.marks ?? "",
          status: row?.status ?? "present",
        };
      });

      toast.dismiss("correction-load");
      setCorrectionTarget({ student, drafts });
    } catch (error) {
      toast.dismiss("correction-load");
      toast.error(humanizeError(error));
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
        <div className="min-w-0 space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <Award className="h-4 w-4" />
            Results
          </CardTitle>
          <CardDescription>
            {published
              ? `Published ${formatIsoDate(exam.resultsPublishedAt!)} — corrections below are audited with a reason.`
              : "Publishing stamps the exam as completed."}
          </CardDescription>
        </div>
        {!published && (
          <Button
            className="ml-auto"
            onClick={() => setPublishOpen(true)}
            disabled={!canPublish || publishing}
          >
            {publishing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span className="hidden sm:block">Publish Results</span>
            <span className="sm:hidden">Publish</span>
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {!published && !canPublish && (
          <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
            <ShieldBan className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p>
              {exam.status === "draft" || exam.status === "scheduled"
                ? "Move the exam to Ongoing (or Completed) from the header's status action before publishing results."
                : exam.status === "cancelled"
                  ? "A cancelled exam can never publish results."
                  : "Add at least one session (paper) before publishing."}
            </p>
          </div>
        )}

        {missingCount !== null && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm">
            <ShieldBan className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <p>
              Publication blocked: {missingCount} participant/session{" "}
              {missingCount === 1 ? "entry is" : "entries are"} still missing
              marks. Complete every marks grid (Marks tab) first.
            </p>
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader />
          </div>
        ) : results.length === 0 ? (
          <EmptyState
            icon={Award}
            title={published ? "No results stored" : "Results not published yet"}
            description={
              published
                ? "Publication ran but stored no rows — this should not happen; re-publish after checking the roster."
                : "Enter marks for every paper, then publish."
            }
          />
        ) : (
          <>
            {/* Mobile: compact result cards */}
            <div className="flex flex-col gap-3 md:hidden">
              {results.map((result) => {
                const withheld = isWithheld(result);
                return (
                  <div
                    key={result.studentId}
                    className="rounded-lg border p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {result.studentName}
                        </p>
                        {result.studentCode && (
                          <p className="text-xs text-muted-foreground">
                            {result.studentCode}
                          </p>
                        )}
                      </div>
                      {withheld ? (
                        <Badge variant="secondary">Withheld</Badge>
                      ) : result.passed ? (
                        <Badge className="gap-1 bg-emerald-600 text-white hover:bg-emerald-600">
                          <CheckCircle2 className="h-3 w-3" />
                          Passed
                        </Badge>
                      ) : (
                        <Badge variant="destructive">Failed</Badge>
                      )}
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                      <dt className="text-muted-foreground">Obtained</dt>
                      <dd>{withheld ? "—" : obtainedLabel(result)}</dd>
                      <dt className="text-muted-foreground">Percent</dt>
                      <dd>{withheld ? "—" : `${result.percent}%`}</dd>
                      <dt className="text-muted-foreground">Grade</dt>
                      <dd>{result.grade ?? "—"}</dd>
                      <dt className="text-muted-foreground">Missed</dt>
                      <dd>
                        {result.absentSessions}/{result.totalSessions}
                      </dd>
                    </dl>
                    <div className="mt-3 flex justify-end border-t pt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void openCorrection(result)}
                      >
                        <PenLine className="h-4 w-4" />
                        Correct
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* md+: full table */}
            <div className="hidden overflow-x-auto rounded-lg border md:block">
              <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Obtained</TableHead>
                  <TableHead>Percent</TableHead>
                  <TableHead>Grade</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead className="hidden lg:table-cell">Missed</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.map((result) => {
                  const withheld = isWithheld(result);
                  return (
                    <TableRow key={result.studentId}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">{result.studentName}</span>
                          {result.studentCode && (
                            <span className="text-xs text-muted-foreground">
                              {result.studentCode}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {withheld ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          obtainedLabel(result)
                        )}
                      </TableCell>
                      <TableCell>
                        {withheld ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          `${result.percent}%`
                        )}
                      </TableCell>
                      <TableCell>{result.grade ?? "—"}</TableCell>
                      <TableCell>
                        {withheld ? (
                          <Badge variant="secondary">Withheld</Badge>
                        ) : result.passed ? (
                          <Badge className="gap-1 bg-emerald-600 text-white hover:bg-emerald-600">
                            <CheckCircle2 className="h-3 w-3" />
                            Passed
                          </Badge>
                        ) : (
                          <Badge variant="destructive">Failed</Badge>
                        )}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        {result.absentSessions}/{result.totalSessions}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void openCorrection(result)}
                        >
                          <PenLine className="h-4 w-4" />
                          Correct
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            </div>
          </>
        )}
      </CardContent>

      {/* Final confirmation: a short readiness checklist before the results
          become permanent. */}
      {publishOpen && (
        <ResponsiveDialog
          open
          onOpenChange={(open) => {
            if (!open) setPublishOpen(false);
          }}
          title="Publish results?"
          description="Publishing finalises the exam and locks marks. Later changes go through audited corrections."
          footer={
            <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
              <Button
                variant="outline"
                onClick={() => setPublishOpen(false)}
                disabled={publishing}
              >
                Cancel
              </Button>
              <Button
                onClick={handlePublish}
                disabled={publishing || !marksReady}
              >
                {publishing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                Publish results
              </Button>
            </div>
          }
        >
          <ul className="flex flex-col gap-3 text-sm">
            {[
              {
                label: "Exam is under way",
                ok: exam.status === "ongoing" || exam.status === "completed",
                detail:
                  exam.status === "ongoing" || exam.status === "completed"
                    ? exam.status === "ongoing"
                      ? "Ongoing"
                      : "Completed"
                    : "Start the exam first",
              },
              {
                label: `${sessions.length} paper${sessions.length === 1 ? "" : "s"}`,
                ok: sessions.length > 0,
                detail: sessions.length > 0 ? "Scheduled" : "Add at least one paper",
              },
              {
                label: `${exam.includedCount} student${exam.includedCount === 1 ? "" : "s"}`,
                ok: exam.includedCount > 0,
                detail:
                  exam.includedCount > 0 ? "On the roster" : "Add participants",
              },
              {
                label: "Marks complete",
                ok: marksReady,
                detail: `${exam.recordedMarkEntries}/${exam.requiredMarkEntries} entries`,
              },
              {
                label: `Pass mark ≥ ${exam.passPercent}%`,
                ok: true,
                detail: `Overall across scored papers · ${exam.totalMarks} per paper`,
              },
            ].map((item) => (
              <li key={item.label} className="flex items-start gap-2">
                {item.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                ) : (
                  <ShieldBan className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                )}
                <div className="min-w-0">
                  <p className="font-medium">{item.label}</p>
                  <p className="text-xs text-muted-foreground">{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          {!marksReady && (
            <p className="mt-4 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm">
              Enter the remaining {exam.requiredMarkEntries - exam.recordedMarkEntries}{" "}
              mark {exam.requiredMarkEntries - exam.recordedMarkEntries === 1 ? "entry" : "entries"} in
              the Marks tab before publishing.
            </p>
          )}
        </ResponsiveDialog>
      )}

      {/* Mounted only while a correction target exists — draft state resets
          naturally on close (no setState-in-effect). */}
      {correctionTarget && (
        <CorrectionDialog
          target={correctionTarget}
          pending={correctResult.isPending}
          onClose={() => setCorrectionTarget(null)}
          onSubmit={async (reason, entries) => {
            try {
              await correctResult.mutateAsync({
                studentId: correctionTarget.student.studentId,
                reason,
                entries,
              });
              toast.success(
                `Corrected result for ${correctionTarget.student.studentName}`
              );
              setCorrectionTarget(null);
            } catch (error) {
              toast.error(humanizeError(error));
            }
          }}
        />
      )}
    </Card>
  );
}

/**
 * The authorized-correction dialog (plan §11.1): a required reason plus the
 * student's corrected rows — every session is submitted so the recomputed
 * result always reflects the full picture.
 */
function CorrectionDialog({
  target,
  pending,
  onClose,
  onSubmit,
}: {
  target: CorrectionTarget;
  pending: boolean;
  onClose: () => void;
  onSubmit: (
    reason: string,
    entries: {
      sessionId: string;
      studentId: string;
      marks: number | null;
      status: MarkStatus;
      comment?: string | null;
    }[]
  ) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [drafts, setDrafts] = useState<CorrectionDraft[]>(target.drafts);

  const student = target.student;
  const update = (sessionId: string, patch: Partial<CorrectionDraft>) => {
    setDrafts((current) =>
      current.map((row) =>
        row.sessionId === sessionId ? { ...row, ...patch } : row
      )
    );
  };

  const valid =
    reason.trim().length >= 3 &&
    drafts.every((row) => {
      if (row.status !== "present") return true;
      if (row.marks.trim() === "") return true;
      const value = Number(row.marks);
      return (
        Number.isFinite(value) &&
        value >= 0 &&
        value <= row.maxMarks &&
        !/\.\d{3,}/.test(row.marks.trim())
      );
    });

  const handleSubmit = () => {
    void onSubmit(
      reason.trim(),
      drafts.map((row) => ({
        sessionId: row.sessionId,
        studentId: student.studentId,
        marks:
          row.status === "present" && row.marks.trim() !== ""
            ? Number(row.marks)
            : null,
        status: row.status,
        comment: null,
      }))
    );
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Correct result — ${student.studentName}`}
      description={`Current: ${student.obtained} (${student.percent}%)${student.grade ? ` · grade ${student.grade}` : ""}. Changes are audited with the reason you enter.`}
      contentClassName="sm:max-w-2xl"
      footer={
        <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={pending || !valid}>
            {pending && <Loader2 className="h-4 w-4 animate-spin" />}
            Save Correction
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="correction-reason">
            Reason <span className="text-destructive">*</span>
          </Label>
          <Textarea
            id="correction-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. Paper 2 was re-marked after an addition error"
            rows={2}
          />
        </div>
        <div className="overflow-x-auto rounded-md border">
          <Table className="min-w-[420px]">
            <TableHeader>
              <TableRow>
                <TableHead>Session</TableHead>
                <TableHead className="w-28">Marks</TableHead>
                <TableHead className="w-32">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {drafts.map((row) => (
                <TableRow key={row.sessionId}>
                  <TableCell>
                    <span className="font-medium">{row.sessionTitle}</span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      /{row.maxMarks}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      step="0.25"
                      min={0}
                      max={row.maxMarks}
                      value={row.marks}
                      disabled={row.status !== "present"}
                      onChange={(event) =>
                        update(row.sessionId, { marks: event.target.value })
                      }
                      aria-label={`Corrected marks for ${row.sessionTitle}`}
                    />
                  </TableCell>
                  <TableCell>
                    <Select
                      value={row.status}
                      onValueChange={(value) =>
                        update(row.sessionId, {
                          status: value as MarkStatus,
                          marks: value === "present" ? row.marks : "",
                        })
                      }
                    >
                      <SelectTrigger
                        aria-label={`Status for ${row.sessionTitle}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </ResponsiveDialog>
  );
}
