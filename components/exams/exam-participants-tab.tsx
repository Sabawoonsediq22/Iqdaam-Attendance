"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ResponsiveDialog,
} from "@/components/responsive-dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Download,
  Loader2,
  ShieldBan,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { useExamParticipants, useInvalidateExamParticipants, type ExamParticipantRow } from "@/hooks/use-exam-participants";
import type { ExamDetail } from "@/hooks/use-exams";
import type { ExamParticipantStatus } from "@/lib/schema";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";

/**
 * The Participants tab of the exam detail page: the materialized roster
 * (plan §10) with Sync-from-enrollment, manual add, and per-student
 * include/exclude/exempt controls. Exclusions and exemptions require a note
 * (the API enforces it; the note dialog here collects it).
 */
export function ExamParticipantsTab({ exam }: { exam: ExamDetail }) {
  const { data: participants = [], isLoading } = useExamParticipants(exam.id);
  const invalidateParticipants = useInvalidateExamParticipants();

  const [syncing, setSyncing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [noteTarget, setNoteTarget] = useState<{
    participant: ExamParticipantRow;
    status: ExamParticipantStatus;
  } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(() => {
    const result = { included: 0, excluded: 0, exempt: 0 };
    for (const participant of participants) {
      if (participant.status in result) {
        result[participant.status as keyof typeof result] += 1;
      }
    }
    return result;
  }, [participants]);

  const canManage =
    exam.status !== "cancelled" && exam.status !== "completed";

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await fetch(`/api/exams/${exam.id}/participants/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to sync roster");

      if (data.added === 0 && data.eligible === 0) {
        toast.info("No enrolled students found in the derivation set");
      } else if (data.added === 0) {
        toast.success(`Roster up to date — ${data.alreadyPresent} already present`);
      } else {
        toast.success(
          `${data.added} student${data.added === 1 ? "" : "s"} added to the roster`
        );
      }
      invalidateParticipants();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSyncing(false);
    }
  };

  const handleStatus = async (
    participant: ExamParticipantRow,
    status: ExamParticipantStatus,
    note: string | null
  ) => {
    setBusyId(participant.id);
    try {
      const res = await fetch(
        `/api/exams/${exam.id}/participants/${participant.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status, note }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update participant");
      toast.success(
        status === "included"
          ? "Participant re-included"
          : `Participant ${status === "excluded" ? "excluded" : "exempted"}`
      );
      invalidateParticipants();
      setNoteTarget(null);
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (participant: ExamParticipantRow) => {
    setBusyId(participant.id);
    try {
      const res = await fetch(
        `/api/exams/${exam.id}/participants/${participant.id}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to remove participant");
      }
      toast.success("Participant removed");
      invalidateParticipants();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base">
          Participants{" "}
          <span className="text-sm font-normal text-muted-foreground">
            ({counts.included} included · {counts.exempt} exempt ·{" "}
            {counts.excluded} excluded)
          </span>
        </CardTitle>
        {canManage && (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAddOpen(true)}
            >
              <UserPlus className="h-4 w-4" />
              Add Student
            </Button>
            <Button size="sm" onClick={handleSync} disabled={syncing}>
              {syncing ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Sync from Enrollment
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : participants.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No participants yet"
            description="Sync the roster from class enrollment, or add individual students manually. Exclusions and exemptions stay in place across re-syncs."
            action={
              canManage ? (
                <Button onClick={handleSync} disabled={syncing}>
                  {syncing ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  Sync from Enrollment
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead className="hidden md:table-cell">Classes</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden lg:table-cell">Source</TableHead>
                  <TableHead className="hidden xl:table-cell">Note</TableHead>
                  {canManage && (
                    <TableHead className="text-right">Actions</TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {participants.map((participant) => (
                  <TableRow key={participant.id}>
                    <TableCell>
                      <p className="font-medium">{participant.studentName}</p>
                      <p className="text-xs text-muted-foreground">
                        {participant.studentCode ?? participant.studentId.slice(0, 8)}
                      </p>
                    </TableCell>
                    <TableCell className="hidden max-w-[220px] md:table-cell">
                      {participant.classNames.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {participant.classNames.map((className) => (
                            <Badge
                              key={className}
                              variant="outline"
                              className="max-w-[180px]"
                            >
                              <span className="truncate">{className}</span>
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Not enrolled
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <RosterStatusBadge status={participant.status} />
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <Badge
                        variant={
                          participant.source === "manual"
                            ? "secondary"
                            : "outline"
                        }
                      >
                        {participant.source === "manual" ? "Manual" : "Enrollment"}
                      </Badge>
                    </TableCell>
                    <TableCell className="hidden max-w-[200px] truncate text-xs text-muted-foreground xl:table-cell">
                      {participant.note ?? "—"}
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {participant.status !== "included" && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Include ${participant.studentName}`}
                              title="Include again"
                              disabled={busyId === participant.id}
                              onClick={() =>
                                handleStatus(participant, "included", null)
                              }
                            >
                              <ShieldCheck className="h-4 w-4 text-success" />
                            </Button>
                          )}
                          {participant.status !== "excluded" && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Exclude ${participant.studentName}`}
                              title="Exclude (requires a reason)"
                              disabled={busyId === participant.id}
                              onClick={() =>
                                setNoteTarget({
                                  participant,
                                  status: "excluded",
                                })
                              }
                            >
                              <ShieldBan className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                          {participant.status !== "exempt" && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Exempt ${participant.studentName}`}
                              title="Exempt (requires a reason)"
                              disabled={busyId === participant.id}
                              onClick={() =>
                                setNoteTarget({
                                  participant,
                                  status: "exempt",
                                })
                              }
                            >
                              <ShieldCheck className="h-4 w-4 text-warning" />
                            </Button>
                          )}
                          {participant.source === "manual" && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Remove ${participant.studentName}`}
                              title="Remove manually added participant"
                              disabled={busyId === participant.id}
                              onClick={() => handleDelete(participant)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      {addOpen && (
        <AddParticipantDialog
          examId={exam.id}
          rosteredIds={participants.map((participant) => participant.studentId)}
          onClose={() => setAddOpen(false)}
        />
      )}
      {noteTarget && (
        <ParticipantNoteDialog
          target={noteTarget}
          onClose={() => setNoteTarget(null)}
          onSubmit={handleStatus}
          busy={busyId === noteTarget.participant.id}
        />
      )}
    </Card>
  );
}

/** Tonal roster-status badge (badge variant semantics). */
function RosterStatusBadge({ status }: { status: string }) {
  const variant =
    status === "included"
      ? "success"
      : status === "exempt"
        ? "warning"
        : "danger";
  const label =
    status === "included"
      ? "Included"
      : status === "exempt"
        ? "Exempt"
        : "Excluded";
  return <Badge variant={variant}>{label}</Badge>;
}

/* ── Manual add dialog ─────────────────────────────────────────────────── */

function AddParticipantDialog({
  examId,
  rosteredIds,
  onClose,
}: {
  examId: string;
  rosteredIds: string[];
  onClose: () => void;
}) {
  // Mounted only while open (the parent renders it conditionally), so the
  // selection starts empty without a reset effect.
  const [studentId, setStudentId] = useState("");
  const [saving, setSaving] = useState(false);
  const invalidateParticipants = useInvalidateExamParticipants();

  // The shared students cache — same key the students page uses, so the
  // dialog never issues its own duplicate request while that page is warm.
  const { data: students = [] } = useQuery<
    { id: string; name: string; fatherName: string; studentId: string | null }[]
  >({
    queryKey: ["/api/students"],
    queryFn: async () => {
      const res = await fetch("/api/students", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch students");
      return res.json();
    },
  });

  const rostered = new Set(rosteredIds);
  const options = students.filter((student) => !rostered.has(student.id));

  const handleAdd = async () => {
    if (!studentId) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/exams/${examId}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add participant");
      toast.success("Student added to the roster");
      invalidateParticipants();
      onClose();
    } catch (error) {
      toast.error(humanizeError(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Add Student"
      description="Manually add a student from any class — e.g. a transfer student. They participate in every session and count toward room capacity."
      contentClassName="sm:max-w-md"
    >
      <div className="space-y-4">
        <Select value={studentId} onValueChange={setStudentId}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Select a student" />
          </SelectTrigger>
          <SelectContent>
            {options.length === 0 ? (
              <div className="px-2 py-1.5 text-sm text-muted-foreground">
                No unrostered students
              </div>
            ) : (
              options.map((student) => (
                <SelectItem key={student.id} value={student.id}>
                  {student.name}
                  {student.studentId ? ` (${student.studentId})` : ""}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleAdd} disabled={!studentId || saving}>
            {saving ? <Loader2 className="animate-spin" /> : <UserPlus className="h-4 w-4" />}
            Add to Roster
          </Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

/* ── Exclude / exempt note dialog ──────────────────────────────────────── */

function ParticipantNoteDialog({
  target,
  onClose,
  onSubmit,
  busy,
}: {
  target: {
    participant: ExamParticipantRow;
    status: ExamParticipantStatus;
  };
  onClose: () => void;
  onSubmit: (
    participant: ExamParticipantRow,
    status: ExamParticipantStatus,
    note: string | null
  ) => void;
  busy: boolean;
}) {
  // Mounted fresh per invocation (the parent renders this only when a
  // target is set), so the note starts empty without a reset effect.
  const [note, setNote] = useState("");

  const isExempt = target.status === "exempt";
  const valid = note.trim().length >= 3;

  return (
    <ResponsiveDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={isExempt ? "Exempt Participant" : "Exclude Participant"}
      description={
        isExempt
          ? `${target.participant.studentName} will be listed as exempt — never scheduled, marked "exempt" on result sheets.`
          : `${target.participant.studentName} will be removed from every session, marks grid, and capacity count of this exam.`
      }
      contentClassName="sm:max-w-md"
    >
      <div className="space-y-4">
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={
            isExempt
              ? "Why is this student exempt? (required)"
              : "Why is this student excluded? (required)"
          }
          maxLength={300}
          rows={3}
          autoFocus
        />
        <p className="text-xs text-muted-foreground">
          The note is kept on the roster and survives re-syncs from enrollment.
        </p>
        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            Back
          </Button>
          <Button
            variant={isExempt ? "default" : "destructive"}
            disabled={!valid || busy}
            onClick={() =>
              onSubmit(target.participant, target.status, note.trim())
            }
          >
            {busy ? <Loader2 className="animate-spin" /> : isExempt ? (
              <ShieldCheck className="h-4 w-4" />
            ) : (
              <ShieldBan className="h-4 w-4" />
            )}
            {isExempt ? "Exempt" : "Exclude"}
          </Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
}
