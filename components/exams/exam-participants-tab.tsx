"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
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
  BookOpen,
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
import type { ExamParticipantStatus, Student } from "@/lib/schema";
import { ApiError, humanizeError } from "@/lib/humanizeError";
import { cn, getInitials, getStudentAvatarSrc } from "@/lib/utils";
import { toast } from "sonner";
import { Loader } from "../loader";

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
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
        <CardTitle className="text-base">
          Participants{" "}
          <span className="text-sm font-normal text-muted-foreground">
            ({counts.included} included · {counts.exempt} exempt ·{" "}
            {counts.excluded} excluded)
          </span>
        </CardTitle>
        {canManage && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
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
            <Loader />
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
          <>
            {/* Mobile: compact cards */}
            <div className="flex flex-col gap-3 md:hidden">
              {participants.map((participant) => (
                <div key={participant.id} className="rounded-lg border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {participant.studentName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {participant.studentCode ??
                          participant.studentId.slice(0, 8)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      <RosterStatusBadge status={participant.status} />
                      <Badge
                        variant={
                          participant.source === "auto"
                            ? "outline"
                            : "secondary"
                        }
                      >
                        {participant.source === "manual"
                          ? "Manual"
                          : participant.source === "class"
                            ? "Class"
                            : "Enrollment"}
                      </Badge>
                    </div>
                  </div>
                  {participant.classNames.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {participant.classNames.map((className) => (
                        <Badge
                          key={className}
                          variant="outline"
                          className="max-w-full"
                        >
                          <span className="truncate">{className}</span>
                        </Badge>
                      ))}
                    </div>
                  )}
                  {participant.note && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {participant.note}
                    </p>
                  )}
                  {canManage && (
                    <div className="mt-3 flex items-center justify-end gap-1 border-t pt-2">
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
                  )}
                </div>
              ))}
            </div>

            {/* md+: full table */}
            <div className="hidden overflow-x-auto rounded-lg border md:block">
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
          </>
        )}
      </CardContent>

      {addOpen && (
        <AddParticipantDialog
          examId={exam.id}
          examTitle={exam.title}
          rosteredIds={participants.map((participant) => participant.studentId)}
          onClose={() => setAddOpen(false)}
        />
      )}
      {addClassOpen && (
        <AddClassParticipantsDialog
          examId={exam.id}
          examTitle={exam.title}
          rosteredIds={participants.map((participant) => participant.studentId)}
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
  examTitle,
  rosteredIds,
  onClose,
}: {
  examId: string;
  examTitle: string;
  rosteredIds: string[];
  onClose: () => void;
}) {
  // Mounted only while open (the parent renders it conditionally), so the
  // selection starts empty without a reset effect.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const invalidateParticipants = useInvalidateExamParticipants();

  // The shared students cache — same key the students page and the
  // enrollment modal use, so the dialog never issues its own duplicate
  // request while those are warm.
  const {
    data: students = [],
    isLoading: studentsLoading,
    isError: studentsError,
    refetch: refetchStudents,
  } = useQuery<Student[]>({
    queryKey: ["/api/students"],
    queryFn: async () => {
      const res = await fetch("/api/students", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch students");
      return res.json();
    },
  });

  const rostered = new Set(rosteredIds);
  const availableCount = students.filter(
    (student) => !rostered.has(student.id)
  ).length;

  const toggleStudent = (studentId: string) => {
    setSelectedIds((current) =>
      current.includes(studentId)
        ? current.filter((id) => id !== studentId)
        : [...current, studentId]
    );
  };

  const handleAdd = async () => {
    // Drop any selection that landed on the roster since it was made (live
    // roster updates, double submissions) — already-rostered students are
    // never sent, so a duplicate row can't be created from here.
    const effectiveIds = selectedIds.filter((id) => !rostered.has(id));
    if (effectiveIds.length === 0) {
      toast.warning("No students were added — they are already on the roster.");
      onClose();
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/exams/${examId}/participants/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentIds: effectiveIds }),
      });
      const data = await res.json();
      if (!res.ok) {
        // ApiError keeps the server's own wording instead of a generic
        // fallback message (enrollment-modal pattern).
        throw new ApiError(data.error || "Failed to add participants");
      }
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

  const submitLabel =
    selectedIds.length > 1 ? `Add ${selectedIds.length} Students` : "Add Student";

  return (
    <ResponsiveDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Add Students"
      description={`Add existing students to ${examTitle}'s roster.`}
      contentClassName="sm:max-w-xl"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-2 sm:justify-start">
            <p aria-live="polite" className="text-sm text-muted-foreground">
              {selectedIds.length === 0
                ? "Nothing selected"
                : `${selectedIds.length} selected`}
            </p>
            {selectedIds.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedIds([])}
                disabled={saving}
              >
                Clear
              </Button>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleAdd}
              disabled={saving || studentsLoading || selectedIds.length === 0}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" aria-hidden />}
              {saving ? "Adding..." : submitLabel}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {/* Context strip: which exam, and how full the roster already is */}
        <div className="rounded-lg border bg-primary/5 p-3">
          <p className="font-semibold text-primary">{examTitle}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {rostered.size} on roster · {availableCount} available to add
          </p>
        </div>

        {studentsLoading ? (
          <div
            role="status"
            className="flex items-center justify-center py-10 text-sm text-muted-foreground"
          >
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
            Loading...
          </div>
        ) : studentsError ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground">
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
        ) : (
          <Command className="rounded-lg border">
            <CommandInput placeholder="Search by name, student ID, father's name..." />
            <CommandList className="max-h-72">
              <CommandEmpty>
                {students.length === 0
                  ? "No students yet. Add students first."
                  : "No students match your search."}
              </CommandEmpty>
              <CommandGroup>
                {students.map((student) => {
                  const isOnRoster = rostered.has(student.id);
                  const isChecked = selectedIds.includes(student.id);
                  return (
                    <CommandItem
                      key={student.id}
                      value={`${student.name} ${student.studentId ?? ""} ${student.fatherName}`}
                      disabled={isOnRoster}
                      onSelect={() => toggleStudent(student.id)}
                      className={cn(
                        "flex items-start gap-3 p-3 data-[disabled=true]:opacity-100",
                        isChecked
                          ? "bg-accent text-accent-foreground"
                          : "cursor-pointer"
                      )}
                    >
                      <Checkbox
                        checked={isChecked}
                        disabled={isOnRoster}
                        tabIndex={-1}
                        onClick={(event) => event.stopPropagation()}
                        onCheckedChange={() => toggleStudent(student.id)}
                        aria-label={`Select ${student.name}`}
                        className="mt-1"
                      />
                      <Avatar className="h-9 w-9 shrink-0">
                        <AvatarImage
                          src={getStudentAvatarSrc(
                            student.avatar,
                            student.gender
                          )}
                          alt={student.name}
                        />
                        <AvatarFallback className="text-xs">
                          {getInitials(student.name)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="truncate font-medium">
                            {student.name}
                          </span>
                          {student.studentId && (
                            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                              {student.studentId}
                            </span>
                          )}
                          {isOnRoster && (
                            <Badge variant="secondary">On roster</Badge>
                          )}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          Father: {student.fatherName} · {student.gender}
                          {student.phone ? ` · ${student.phone}` : ""}
                        </p>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        )}

        {!studentsLoading && !studentsError && (
          <p className="text-xs text-muted-foreground">
            Students
            already on this exam&apos;s roster are marked{" "}
            <span className="font-medium">On roster</span> and can&apos;t be
            picked again.
          </p>
        )}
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
  examTitle,
  rosteredIds,
  onClose,
}: {
  examId: string;
  examTitle: string;
  rosteredIds: string[];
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

  const rostered = new Set(rosteredIds);
  const selectableClassCount = classOptions.filter(
    (option) => option.studentCount - option.rosteredCount > 0
  ).length;

  const toggleClass = (classId: string) => {
    setSelectedIds((current) =>
      current.includes(classId)
        ? current.filter((id) => id !== classId)
        : [...current, classId]
    );
  };

  const handleAdd = async () => {
    // Drop any selected class whose students all landed on the roster since
    // the selection was made (live roster updates, double submissions) —
    // nothing new to add means nothing is sent.
    const effectiveIds = selectedIds.filter((id) => {
      const option = classOptions.find((item) => item.id === id);
      return option ? option.studentCount - option.rosteredCount > 0 : false;
    });
    if (effectiveIds.length === 0) {
      toast.warning("No students were added — they are already on the roster.");
      onClose();
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/exams/${examId}/participants/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ classIds: effectiveIds }),
      });
      const data = await res.json();
      if (!res.ok) {
        // ApiError keeps the server's own wording instead of a generic
        // fallback message (enrollment-modal pattern).
        throw new ApiError(data.error || "Failed to add participants");
      }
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

  const submitLabel =
    selectedIds.length > 1
      ? `Add ${selectedIds.length} Classes`
      : "Add Class";

  return (
    <ResponsiveDialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Add Class Participants"
      description={`Add every currently enrolled student of the selected classes to ${examTitle}'s roster.`}
      contentClassName="sm:max-w-xl"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-2 sm:justify-start">
            <p aria-live="polite" className="text-sm text-muted-foreground">
              {selectedIds.length === 0
                ? "Nothing selected"
                : `${selectedIds.length} class${selectedIds.length === 1 ? "" : "es"} selected`}
            </p>
            {selectedIds.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedIds([])}
                disabled={saving}
              >
                Clear
              </Button>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleAdd}
              disabled={saving || classesLoading || selectedIds.length === 0}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" aria-hidden />}
              {saving ? "Adding..." : submitLabel}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        {/* Context strip: which exam, and how full the roster already is */}
        <div className="rounded-lg border bg-primary/5 p-3">
          <p className="font-semibold text-primary">{examTitle}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {rostered.size} on roster · {selectableClassCount} class
            {selectableClassCount === 1 ? "" : "es"} with students to add
          </p>
        </div>

        {classesLoading ? (
          <div
            role="status"
            className="flex items-center justify-center py-10 text-sm text-muted-foreground"
          >
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
            Loading...
          </div>
        ) : classesError ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center text-sm text-muted-foreground">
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
        ) : (
          <Command className="rounded-lg border">
            <CommandInput placeholder="Search classes by name, teacher or program..." />
            <CommandList className="max-h-72">
              <CommandEmpty>
                {classOptions.length === 0
                  ? "No classes yet. Create a class first."
                  : "No classes match your search."}
              </CommandEmpty>
              <CommandGroup>
                {classOptions.map((option) => {
                  const newCount = Math.max(
                    option.studentCount - option.rosteredCount,
                    0
                  );
                  // A class whose students are all on the roster cannot add
                  // anyone — keep it visible but unselectable, marked with a
                  // badge so the reason is readable (Enrolled-badge pattern).
                  const isOnRoster =
                    option.studentCount > 0 && newCount === 0;
                  const isSelectable = newCount > 0;
                  const isChecked = selectedIds.includes(option.id);
                  return (
                    <CommandItem
                      key={option.id}
                      value={`${option.name} ${option.teacher} ${option.program ?? ""}`}
                      disabled={!isSelectable}
                      onSelect={() => isSelectable && toggleClass(option.id)}
                      className={cn(
                        "flex items-start gap-3 p-3 data-[disabled=true]:opacity-100",
                        isChecked
                          ? "bg-accent text-accent-foreground"
                          : "cursor-pointer"
                      )}
                    >
                      <Checkbox
                        checked={isChecked}
                        disabled={!isSelectable}
                        tabIndex={-1}
                        onClick={(event) => event.stopPropagation()}
                        onCheckedChange={() => isSelectable && toggleClass(option.id)}
                        aria-label={`Select ${option.name}`}
                        className="mt-1"
                      />
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <BookOpen className="h-4 w-4" aria-hidden />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="truncate font-medium">
                            {option.name}
                          </span>
                          {isOnRoster && (
                            <Badge variant="secondary">On roster</Badge>
                          )}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {option.teacher}
                          {option.program ? ` · ${option.program}` : ""} ·{" "}
                          {option.studentCount === 0
                            ? "No students"
                            : isOnRoster
                              ? `All ${option.studentCount} on roster`
                              : `${newCount} student${newCount === 1 ? "" : "s"} to add`}
                        </p>
                      </div>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        )}

        {!classesLoading && !classesError && (
          <p className="text-xs text-muted-foreground">
            Classes whose
            students are all on the roster are marked{" "}
            <span className="font-medium">On roster</span> and can&apos;t be
            picked again; partially rostered classes only add their new
            students.
          </p>
        )}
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
