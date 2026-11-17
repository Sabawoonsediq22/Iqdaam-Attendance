"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  CalendarPlus,
  DoorOpen,
  Loader2,
  Pencil,
  Timer,
  Trash2,
  UserCheck,
  XCircle,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import DeleteConfirmationModal from "@/components/DeleteConfirmationModal";
import { ExamSessionDialog } from "@/components/exams/exam-session-dialog";
import { useInvalidateExamData, type ExamDetail, type ExamSessionRow } from "@/hooks/use-exams";
import { formatDuration, formatTimeRange } from "@/lib/time";
import { formatIsoDate } from "@/lib/dates";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";

/**
 * The Sessions tab of the exam detail page: the exam's papers with their
 * placements, plus add/edit/cancel/delete. Cancellation (not deletion) is
 * the history-preserving path once marks exist — the API enforces this.
 */
export function ExamSessionsTab({ exam }: { exam: ExamDetail }) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<ExamSessionRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExamSessionRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const invalidateExamData = useInvalidateExamData();

  const canManage = exam.status !== "cancelled";

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      const res = await fetch(
        `/api/exams/${exam.id}/sessions/${deleteTarget.id}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to delete session");
      }
      toast.success("Session deleted");
      invalidateExamData();
      setDeleteTarget(null);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (session: ExamSessionRow) => {
    setBusyId(session.id);
    try {
      const res = await fetch(`/api/exams/${exam.id}/sessions/${session.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "cancelled" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to cancel session");
      toast.success("Session cancelled");
      invalidateExamData();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
        <CardTitle className="text-base">
          Exam Sessions{" "}
          <span className="text-sm font-normal text-muted-foreground">
            ({exam.sessions.length})
          </span>
        </CardTitle>
        {canManage && (
          <Button
            size="sm"
            className="ml-auto"
            onClick={() => {
              setEditingSession(null);
              setFormOpen(true);
            }}
            data-testid="button-add-session"
          >
            <CalendarPlus className="h-4 w-4" />
            Add Session
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {exam.sessions.length === 0 ? (
          <EmptyState
            icon={CalendarPlus}
            title="No exam sessions yet"
            description="Sessions are the exam's papers (e.g. Grammar, Reading). Add them here, then set each paper's date, time and room — every placement is conflict-checked."
            action={
              canManage ? (
                <Button
                  onClick={() => {
                    setEditingSession(null);
                    setFormOpen(true);
                  }}
                >
                  <CalendarPlus className="h-4 w-4" />
                  Add Session
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Mobile: compact cards */}
            <div className="flex flex-col gap-3 md:hidden">
              {exam.sessions.map((session) => (
                <div key={session.id} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 font-medium leading-snug">
                      <span className="mr-1 text-muted-foreground">
                        {session.sequence}.
                      </span>
                      {session.title}
                      {session.maxMarks !== null && (
                        <span className="block text-xs font-normal text-muted-foreground">
                          Max {session.maxMarks} marks
                        </span>
                      )}
                    </p>
                    <Badge
                      variant={
                        session.status === "scheduled"
                          ? "info"
                          : session.status === "completed"
                            ? "success"
                            : session.status === "cancelled"
                              ? "danger"
                              : "secondary"
                      }
                    >
                      {session.status.charAt(0).toUpperCase() +
                        session.status.slice(1)}
                    </Badge>
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                    <dt className="text-muted-foreground">Date</dt>
                    <dd className="text-right sm:text-left">
                      {session.date ? formatIsoDate(session.date) : "—"}
                    </dd>
                    <dt className="text-muted-foreground">Time</dt>
                    <dd>
                      {session.startTime && session.endTime
                        ? formatTimeRange(session.startTime, session.endTime)
                        : "—"}
                    </dd>
                    <dt className="text-muted-foreground">Duration</dt>
                    <dd>{formatDuration(session.durationMinutes)}</dd>
                    <dt className="text-muted-foreground">Room</dt>
                    <dd className="truncate">{session.room ?? "—"}</dd>
                    <dt className="text-muted-foreground">Invigilator</dt>
                    <dd className="truncate">{session.invigilator ?? "—"}</dd>
                  </dl>
                  {canManage && (
                    <div className="mt-3 flex items-center justify-end gap-1 border-t pt-2">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Edit ${session.title}`}
                        disabled={session.status === "cancelled"}
                        onClick={() => {
                          setEditingSession(session);
                          setFormOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Cancel ${session.title}`}
                        disabled={
                          session.status === "cancelled" ||
                          busyId === session.id
                        }
                        title={
                          session.status === "cancelled"
                            ? "Already cancelled"
                            : "Cancel session (keeps any marks history)"
                        }
                        onClick={() => handleCancel(session)}
                      >
                        {busyId === session.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <XCircle className="h-4 w-4 text-warning" />
                        )}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${session.title}`}
                        disabled={session.status === "cancelled"}
                        title="Delete session"
                        onClick={() => setDeleteTarget(session)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* md+: full table */}
            <div className="hidden overflow-x-auto rounded-lg border md:block">
              <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">#</TableHead>
                  <TableHead>Session</TableHead>
                  <TableHead className="hidden sm:table-cell">Date</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead className="hidden md:table-cell">Duration</TableHead>
                  <TableHead className="hidden lg:table-cell">Room</TableHead>
                  <TableHead className="hidden lg:table-cell">Invigilator</TableHead>
                  <TableHead>Status</TableHead>
                  {canManage && (
                    <TableHead className="text-right">Actions</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {exam.sessions.map((session) => (
                  <TableRow key={session.id}>
                    <TableCell>{session.sequence}</TableCell>
                    <TableCell className="font-medium">
                      {session.title}
                      {session.maxMarks !== null && (
                        <span className="block text-xs text-muted-foreground">
                          Max {session.maxMarks} marks
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap sm:table-cell">
                      {session.date ? formatIsoDate(session.date) : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {session.startTime && session.endTime
                        ? formatTimeRange(session.startTime, session.endTime)
                        : "—"}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <span className="inline-flex items-center gap-1.5">
                        <Timer className="h-3.5 w-3.5 text-muted-foreground" />
                        {formatDuration(session.durationMinutes)}
                      </span>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <span className="inline-flex items-center gap-1.5">
                        <DoorOpen className="h-3.5 w-3.5 text-muted-foreground" />
                        {session.room ?? "—"}
                      </span>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <span className="inline-flex items-center gap-1.5">
                        <UserCheck className="h-3.5 w-3.5 text-muted-foreground" />
                        {session.invigilator ?? "—"}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          session.status === "scheduled"
                            ? "info"
                            : session.status === "completed"
                              ? "success"
                              : session.status === "cancelled"
                                ? "danger"
                                : "secondary"
                        }
                      >
                        {session.status.charAt(0).toUpperCase() +
                          session.status.slice(1)}
                      </Badge>
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Edit ${session.title}`}
                            disabled={session.status === "cancelled"}
                            onClick={() => {
                              setEditingSession(session);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Cancel ${session.title}`}
                            disabled={
                              session.status === "cancelled" ||
                              busyId === session.id
                            }
                            title={
                              session.status === "cancelled"
                                ? "Already cancelled"
                                : "Cancel session (keeps any marks history)"
                            }
                            onClick={() => handleCancel(session)}
                          >
                            {busyId === session.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <XCircle className="h-4 w-4 text-warning" />
                            )}
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Delete ${session.title}`}
                            disabled={session.status === "cancelled"}
                            title="Delete session"
                            onClick={() => setDeleteTarget(session)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          </>
        )}
      </CardContent>

      <ExamSessionDialog
        open={formOpen}
        onOpenChange={(next) => {
          setFormOpen(next);
          if (!next) setEditingSession(null);
        }}
        exam={exam}
        session={editingSession}
      />
      <DeleteConfirmationModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete Session"
        description={`"${deleteTarget?.title ?? ""}" will be removed permanently. Sessions with entered marks must be cancelled instead.`}
        isDeleting={busyId === deleteTarget?.id}
      />
    </Card>
  );
}
