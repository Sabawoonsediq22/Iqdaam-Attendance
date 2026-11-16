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
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  ResponsiveDialog,
} from "@/components/responsive-dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Check,
  Loader2,
  Search,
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
import { cn } from "@/lib/utils";
import { toast } from "sonner";

/**
 * The Participants tab of the exam detail page: the materialized roster
 * (plan §10) with manual add and per-student include/exclude/exempt
 * controls. Exclusions and exemptions require a note (the API enforces it;
 * the note dialog here collects it).
 */
export function ExamParticipantsTab({ exam }: { exam: ExamDetail }) {
  const { data: participants = [], isLoading } = useExamParticipants(exam.id);
  const invalidateParticipants = useInvalidateExamParticipants();

  const [addOpen, setAddOpen] = useState(false);
  const [addClassOpen, setAddClassOpen] = useState(false);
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
              onClick={() => setAddClassOpen(true)}
            >
              <Users className="h-4 w-4" />
              Add Class
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAddOpen(true)}
            >
              <UserPlus className="h-4 w-4" />
              Add Student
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
            description="Add a whole class's enrollment or pick individual students. Exclusions and exemptions are noted on the roster itself."
            action={
              canManage ? (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button variant="outline" onClick={() => setAddClassOpen(true)}>
                    <Users className="h-4 w-4" />
                    Add Class
                  </Button>
                  <Button onClick={() => setAddOpen(true)}>
                    <UserPlus className="h-4 w-4" />
                    Add Student
                  </Button>
                </div>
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
                          participant.source === "auto" ? "outline" : "secondary"
                        }
                      >
                        {participant.source === "manual"
                          ? "Manual"
                          : participant.source === "class"
                            ? "Class"
                            : "Enrollment"}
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
                          {(participant.source === "manual" ||
                            participant.source === "class") && (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label={`Remove ${participant.studentName}`}
                              title={
                                participant.source === "class"
                                  ? "Remove class-added participant"
                                  : "Remove manually added participant"
                              }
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
      {addClassOpen && (
        <AddClassParticipantsDialog
          examId={exam.id}
          onClose={() => setAddClassOpen(false)}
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
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const invalidateParticipants = useInvalidateExamParticipants();

  // The shared students cache — same key the students page uses, so the
  // dialog never issues its own duplicate request while that page is warm.
  const {
    data: students = [],
    isLoading: studentsLoading,
    isError: studentsError,
    refetch: refetchStudents,
  } = useQuery<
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
  const selectedSet = new Set(selectedIds);

  const toggleStudent = (studentId: string) => {
    setSelectedIds((current) =>
      current.includes(studentId)
        ? current.filter((id) => id !== studentId)
        : [...current, studentId]
    );
  };

  const handleAdd = async () => {
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/exams/${examId}/participants/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentIds: selectedIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add participants");
      toast.success(
        data.added === 1
          ? "1 student added to the roster"
          : `${data.added} students added to the roster`
      );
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
      title="Add Students"
      description="Search and select one or more students to add to this exam's roster."
      contentClassName="sm:max-w-md"
    >
      <div className="space-y-4">
        <Command className="rounded-lg border">
          <CommandInput
            placeholder="Search by name, father name or student ID..."
            autoFocus
          />
          <CommandList className="max-h-64">
            {studentsLoading ? (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Loading students...
              </div>
            ) : studentsError ? (
              <div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-muted-foreground">
                <p>Couldn&apos;t load students.</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => refetchStudents()}
                >
                  Retry
                </Button>
              </div>
            ) : options.length === 0 ? (
              <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
                No matching students
              </CommandEmpty>
            ) : (
              <CommandGroup className="p-2">
                {options.map((student) => (
                  <CommandItem
                    key={student.id}
                    value={`${student.name} ${student.fatherName} ${student.studentId ?? ""}`}
                    onSelect={() => toggleStudent(student.id)}
                    className="flex cursor-pointer items-center gap-3 rounded-md p-2.5 transition-colors hover:bg-muted/50"
                  >
                    <Check
                      className={cn(
                        "h-4 w-4 shrink-0",
                        selectedSet.has(student.id)
                          ? "opacity-100"
                          : "opacity-0"
                      )}
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-sm font-medium">
                        {student.name}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {student.fatherName}
                        {student.studentId ? ` · ${student.studentId}` : ""}
                      </span>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {studentsLoading
            ? "Loading students..."
            : selectedIds.length === 0
              ? `${options.length} unrostered student${options.length === 1 ? "" : "s"} available`
              : `${selectedIds.length} student${selectedIds.length === 1 ? "" : "s"} selected`}
        </p>
        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={handleAdd}
            disabled={studentsLoading || selectedIds.length === 0 || saving}
          >
            {saving ? <Loader2 className="animate-spin" /> : <UserPlus className="h-4 w-4" />}
            Add to Roster
          </Button>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

/* ── Class-based add dialog ────────────────────────────────────────────── */

interface ClassOption {
  id: string;
  name: string;
  teacher: string;
  program: string | null;
  studentCount: number;
  rosteredCount: number;
}

function AddClassParticipantsDialog({
  examId,
  onClose,
}: {
  examId: string;
  onClose: () => void;
}) {
  // Mounted only while open (the parent renders it conditionally), so the
  // selection starts empty without a reset effect.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const invalidateParticipants = useInvalidateExamParticipants();

  const {
    data: classOptions = [],
    isLoading: classesLoading,
    isError: classesError,
    refetch: refetchClasses,
  } = useQuery<ClassOption[]>({
    queryKey: ["exam-class-options", examId],
    queryFn: async () => {
      const res = await fetch(
        `/api/exams/${examId}/participants/class-options`,
        { cache: "no-store" }
      );
      if (!res.ok) throw new Error("Failed to fetch classes");
      return res.json();
    },
  });

  const selectedSet = new Set(selectedIds);
  // Total new students the selected classes will contribute (per-class
  // count minus that class's already-rostered students; a student enrolled
  // in two selected classes is only inserted once by the API).
  const willAddCount = classOptions
    .filter((option) => selectedSet.has(option.id))
    .reduce(
      (sum, option) =>
        sum + Math.max(option.studentCount - option.rosteredCount, 0),
      0
    );

  const toggleClass = (classId: string) => {
    setSelectedIds((current) =>
      current.includes(classId)
        ? current.filter((id) => id !== classId)
        : [...current, classId]
    );
  };

  const handleAdd = async () => {
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/exams/${examId}/participants/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classIds: selectedIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add participants");
      toast.success(
        data.added === 1
          ? "1 student added to the roster"
          : `${data.added} students added to the roster`
      );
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
      title="Add Class Participants"
      description="Select one or more classes to add every currently enrolled student of each class to this exam's roster."
      contentClassName="sm:max-w-md"
    >
      <div className="space-y-4">
        <Command className="rounded-lg border">
          <CommandInput
            placeholder="Search classes by name, teacher or program..."
            autoFocus
          />
          <CommandList className="max-h-64">
            {classesLoading ? (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Loading classes...
              </div>
            ) : classesError ? (
              <div className="flex flex-col items-center gap-3 py-6 text-center text-sm text-muted-foreground">
                <p>Couldn&apos;t load classes.</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => refetchClasses()}
                >
                  Retry
                </Button>
              </div>
            ) : classOptions.length === 0 ? (
              <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
                No matching classes
              </CommandEmpty>
            ) : (
              <CommandGroup className="p-2">
                {classOptions.map((option) => {
                  const selectable = option.studentCount > 0;
                  return (
                    <CommandItem
                      key={option.id}
                      value={`${option.name} ${option.teacher} ${option.program ?? ""}`}
                      disabled={!selectable}
                      onSelect={() => selectable && toggleClass(option.id)}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-md p-2.5 transition-colors hover:bg-muted/50",
                        !selectable && "cursor-not-allowed opacity-60"
                      )}
                    >
                      <Check
                        className={cn(
                          "h-4 w-4 shrink-0",
                          selectedSet.has(option.id) ? "opacity-100" : "opacity-0"
                        )}
                      />
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium">
                          {option.name}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {option.teacher}
                          {option.program ? ` · ${option.program}` : ""}
                        </span>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {selectable
                          ? option.rosteredCount > 0
                            ? `${option.studentCount - option.rosteredCount} new · ${option.rosteredCount} on roster`
                            : `${option.studentCount} student${option.studentCount === 1 ? "" : "s"}`
                          : "No students"}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {classesLoading
            ? "Loading classes..."
            : selectedIds.length === 0
              ? `${classOptions.length} class${classOptions.length === 1 ? "" : "es"} available`
              : `${selectedIds.length} class${selectedIds.length === 1 ? "" : "es"} selected · ${willAddCount} new student${willAddCount === 1 ? "" : "s"} will be added`}
        </p>
        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={handleAdd}
            disabled={classesLoading || selectedIds.length === 0 || saving}
          >
            {saving ? <Loader2 className="animate-spin" /> : <Users className="h-4 w-4" />}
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
          The note is kept on the roster.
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
