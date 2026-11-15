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
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  AlertTriangle,
  CalendarClock,
  Clock,
  Lock,
  Sparkles,
  Trash2,
  TriangleAlert,
  Wand2,
  X,
} from "lucide-react";
import {
  useApplySchedule,
  useGenerateSchedule,
  useInvalidateExamData,
  type ExamDetail,
  type ScheduleProposal,
} from "@/hooks/use-exams";
import { useExamRooms } from "@/hooks/use-exam-rooms";
import { useTeachers } from "@/hooks/use-teachers";
import { ExamTimetableGrid } from "@/components/exams/exam-timetable-grid";
import { humanizeError } from "@/lib/humanizeError";
import { formatIsoDate } from "@/lib/dates";
import { formatTime, parseTime } from "@/lib/time";
import { toast } from "sonner";

const WEEKDAYS = [
  { value: 0, label: "Sun" },
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

/** Raw HH:MM values from `<Input type="time">`, converted on submit. */
interface SlotDraft {
  start: string;
  end: string;
}

const DEFAULT_SLOT: SlotDraft = { start: "08:00", end: "13:00" };

function canonicalTime(value: string): string | null {
  const parsed = parseTime(value);
  return parsed ? formatTime(parsed) : null;
}

/**
 * The Smart Scheduling tab (plan §5.1): generator preferences, resource
 * selection, and window/slot configuration in one panel; the engine's
 * proposal renders below for review before "Apply" persists it inside the
 * server's locked transaction. Generation is a pure proposal — nothing is
 * saved until Apply.
 */
export function ExamSchedulingTab({ exam }: { exam: ExamDetail }) {
  const invalidateExamData = useInvalidateExamData();
  const generateSchedule = useGenerateSchedule(exam.id);
  const applySchedule = useApplySchedule(exam.id);

  const storedPrefs = (exam.schedulingPrefs ?? {}) as {
    weekdays?: number[];
    dailySlots?: { start: string; end: string }[];
    maxExamsPerStudentPerDay?: number;
    minRestMinutes?: number;
    roomTurnaroundMinutes?: number;
    preferredPeriod?: "morning" | "afternoon" | null;
    classTeacherFirst?: boolean;
    roomIds?: string[];
    invigilatorIds?: string[];
  };

  const [maxPerDay, setMaxPerDay] = useState(
    storedPrefs.maxExamsPerStudentPerDay ?? 2
  );
  const [minRest, setMinRest] = useState(storedPrefs.minRestMinutes ?? 30);
  const [turnaround, setTurnaround] = useState(
    storedPrefs.roomTurnaroundMinutes ?? 15
  );
  const [preferredPeriod, setPreferredPeriod] = useState<"none" | "morning" | "afternoon">(
    storedPrefs.preferredPeriod ?? "none"
  );
  const [classTeacherFirst, setClassTeacherFirst] = useState(
    storedPrefs.classTeacherFirst ?? false
  );
  const [weekdays, setWeekdays] = useState<number[]>(
    storedPrefs.weekdays?.length ? storedPrefs.weekdays : [0, 1, 2, 3, 4, 5, 6]
  );
  const [slots, setSlots] = useState<SlotDraft[]>(
    storedPrefs.dailySlots?.length
      ? storedPrefs.dailySlots.map((slot) => ({
          start: toTimeInput(slot.start),
          end: toTimeInput(slot.end),
        }))
      : [DEFAULT_SLOT]
  );
  const [roomIds, setRoomIds] = useState<string[]>(storedPrefs.roomIds ?? []);
  const [invigilatorIds, setInvigilatorIds] = useState<string[]>(
    storedPrefs.invigilatorIds ?? []
  );
  const [seed, setSeed] = useState(1);
  const [proposal, setProposal] = useState<ScheduleProposal | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);

  const { data: rooms = [] } = useExamRooms(true);
  const { data: teachers = [] } = useTeachers();
  const activeTeachers = teachers.filter((teacher) => teacher.isActive);

  const schedulingLocked = exam.status === "cancelled" || exam.status === "completed";
  const replacesExisting = exam.status === "scheduled";

  const toggleWeekday = (value: number) => {
    setWeekdays((current) =>
      current.includes(value)
        ? current.filter((day) => day !== value)
        : [...current, value].sort((a, b) => a - b)
    );
  };

  const toggleIn = (list: string[], id: string) =>
    list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

  const handleGenerate = (nextSeed?: number) => {
    if (slots.length === 0) {
      toast.error("Add at least one daily time slot");
      return;
    }
    if (weekdays.length === 0) {
      toast.error("Select at least one weekday for exams");
      return;
    }
    const dailySlots = slots
      .map((slot) => {
        const start = canonicalTime(slot.start);
        const end = canonicalTime(slot.end);
        return start && end ? { start, end } : null;
      })
      .filter((slot): slot is { start: string; end: string } => slot !== null);

    if (dailySlots.length === 0) {
      toast.error("Enter valid slot times (e.g., 8:00 AM – 1:00 PM)");
      return;
    }

    generateSchedule.mutate(
      {
        weekdays,
        dailySlots,
        maxExamsPerStudentPerDay: maxPerDay,
        minRestMinutes: minRest,
        roomTurnaroundMinutes: turnaround,
        preferredPeriod:
          preferredPeriod === "none" ? null : (preferredPeriod as "morning" | "afternoon"),
        classTeacherFirst,
        roomIds: roomIds.length > 0 ? roomIds : undefined,
        invigilatorIds: invigilatorIds.length > 0 ? invigilatorIds : undefined,
        seed: nextSeed ?? seed,
      },
      {
        onSuccess: (result) => {
          setConfirmReplace(false);
          setProposal(result);
          if (result.infeasible) {
            toast.error("The window cannot produce a conflict-free timetable");
          } else if (result.unscheduled.length > 0) {
            toast.warning(
              `${result.unscheduled.length} session${result.unscheduled.length === 1 ? "" : "s"} could not be placed`
            );
          } else {
            toast.success("Conflict-free timetable generated — review it below");
          }
        },
        onError: (error) => toast.error(humanizeError(error)),
      }
    );
  };

  const handleApply = () => {
    if (!proposal) return;
    applySchedule.mutate(
      {
        placements: proposal.placements.map((placement) => ({
          sessionId: placement.sessionId,
          date: placement.date,
          startMin: placement.startMin,
          endMin: placement.endMin,
          roomId: placement.roomId,
          invigilatorId: placement.invigilatorId,
        })),
        confirmReplace,
      },
      {
        onSuccess: (result) => {
          toast.success(
            result.replacedExisting
              ? "Timetable replaced — participants notified of the changes"
              : `Timetable applied — ${result.applied} session${result.applied === 1 ? "" : "s"} scheduled`
          );
          setProposal(null);
          invalidateExamData();
        },
        onError: (error) => {
          toast.error(humanizeError(error));
          // A stale proposal must be re-generated against fresh state.
          if (error.message.includes("already")) setConfirmReplace(false);
        },
      }
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* ── Generator settings ─────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Wand2 className="h-4 w-4" />
            Smart Scheduling
          </CardTitle>
          <CardDescription>
            Window {formatIsoDate(exam.startDate)} → {formatIsoDate(exam.endDate)} ·{" "}
            {exam.sessions.filter((session) => session.status !== "cancelled").length}{" "}
            paper{exam.sessions.some((session) => session.status !== "cancelled") ? "s" : ""} to
            place · generation only proposes — Apply saves it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="max-per-day">Max exams / student / day</Label>
              <Input
                id="max-per-day"
                type="number"
                min={1}
                max={12}
                value={maxPerDay}
                onChange={(event) =>
                  setMaxPerDay(Number(event.target.value) || 1)
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="min-rest">Min rest between exams (min)</Label>
              <Input
                id="min-rest"
                type="number"
                min={0}
                max={480}
                value={minRest}
                onChange={(event) => setMinRest(Number(event.target.value) || 0)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="turnaround">Room turnaround (min)</Label>
              <Input
                id="turnaround"
                type="number"
                min={0}
                max={240}
                value={turnaround}
                onChange={(event) =>
                  setTurnaround(Number(event.target.value) || 0)
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label>Preferred period</Label>
              <Select
                value={preferredPeriod}
                onValueChange={(value) =>
                  setPreferredPeriod(value as "none" | "morning" | "afternoon")
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">
                    Long papers in the morning
                  </SelectItem>
                  <SelectItem value="morning">Mornings</SelectItem>
                  <SelectItem value="afternoon">Afternoons</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Label className="text-sm font-medium">Exam days</Label>
            {WEEKDAYS.map((weekday) => (
              <Button
                key={weekday.value}
                type="button"
                size="sm"
                variant={weekdays.includes(weekday.value) ? "default" : "outline"}
                className="h-8 px-3"
                onClick={() => toggleWeekday(weekday.value)}
              >
                {weekday.label}
              </Button>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">Daily time slots</Label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={slots.length >= 4}
                onClick={() => setSlots((current) => [...current, { ...DEFAULT_SLOT }])}
              >
                Add slot
              </Button>
            </div>
            {slots.map((slot, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  type="time"
                  value={slot.start}
                  onChange={(event) =>
                    setSlots((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, start: event.target.value }
                          : item
                      )
                    )
                  }
                  className="w-32"
                  aria-label={`Slot ${index + 1} start`}
                />
                <span className="text-sm text-muted-foreground">→</span>
                <Input
                  type="time"
                  value={slot.end}
                  onChange={(event) =>
                    setSlots((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, end: event.target.value }
                          : item
                      )
                    )
                  }
                  className="w-32"
                  aria-label={`Slot ${index + 1} end`}
                />
                {slots.length > 1 && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() =>
                      setSlots((current) =>
                        current.filter((_, itemIndex) => itemIndex !== index)
                      )
                    }
                    aria-label={`Remove slot ${index + 1}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ResourcePicker
              title={`Rooms (${roomIds.length === 0 ? "all active selected" : `${roomIds.length} selected`})`}
              description="None selected = every active room."
              options={rooms.map((room) => ({
                id: room.id,
                label: `${room.name} (${room.capacity} seats)`,
              }))}
              selected={roomIds}
              onToggle={(id) => setRoomIds((current) => toggleIn(current, id))}
            />
            <ResourcePicker
              title={`Invigilators (${invigilatorIds.length === 0 ? "all active selected" : `${invigilatorIds.length} selected`})`}
              description="None selected = every active teacher."
              options={activeTeachers.map((teacher) => ({
                id: teacher.id,
                label: teacher.name,
              }))}
              selected={invigilatorIds}
              onToggle={(id) => setInvigilatorIds((current) => toggleIn(current, id))}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Checkbox
              id="class-teacher-first"
              checked={classTeacherFirst}
              onCheckedChange={(checked) => setClassTeacherFirst(checked === true)}
            />
            <Label htmlFor="class-teacher-first" className="text-sm">
              Prefer the class&apos;s own teacher as invigilator when free
            </Label>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => {
                const nextSeed = seed + 1;
                setSeed(nextSeed);
                handleGenerate(nextSeed);
              }}
              disabled={generateSchedule.isPending || schedulingLocked}
              data-testid="button-generate-alternative"
            >
              <Sparkles className="h-4 w-4" />
              {generateSchedule.isPending
                ? "Generating…"
                : "Try another arrangement"}
            </Button>
            <Button
              onClick={() => {
                setSeed(1);
                handleGenerate(1);
              }}
              variant="secondary"
              disabled={generateSchedule.isPending || schedulingLocked}
              data-testid="button-generate"
            >
              <Wand2 className="h-4 w-4" />
              {generateSchedule.isPending ? "Generating…" : "Generate Timetable"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* ── Proposal review ────────────────────────────────────────────── */}
      {proposal && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4" />
              Proposed Timetable
            </CardTitle>
            <CardDescription>
              {proposal.placements.length} of{" "}
              {proposal.resourceSummary.sessions} session
              {proposal.resourceSummary.sessions === 1 ? "" : "s"} placed across{" "}
              {proposal.resourceSummary.availableDays} available day
              {proposal.resourceSummary.availableDays === 1 ? "" : "s"} · soft-penalty
              score {proposal.score.toFixed(1)} (lower is better)
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {proposal.infeasible ? (
              <div className="flex items-start gap-2 rounded-md border border-destructive/20 bg-destructive/10 p-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                <div className="space-y-1">
                  <p className="font-medium">Cannot schedule this exam yet</p>
                  <ul className="list-inside list-disc space-y-1 text-muted-foreground">
                    {proposal.infeasibleReasons.map((reason, index) => (
                      <li key={index}>{reason.message}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <>
                {proposal.unscheduled.length > 0 && (
                  <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div className="space-y-1">
                      <p className="font-medium">
                        {proposal.unscheduled.length} session
                        {proposal.unscheduled.length === 1 ? "" : "s"} could not be
                        placed
                      </p>
                      <ul className="list-inside list-disc space-y-1 text-muted-foreground">
                        {proposal.unscheduled.flatMap((item) =>
                          item.reasons.map((reason, index) => (
                            <li key={`${item.sessionId}-${index}`}>
                              {reason.message}
                            </li>
                          ))
                        )}
                      </ul>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Session</TableHead>
                        <TableHead>Date</TableHead>
                        <TableHead>Time</TableHead>
                        <TableHead>Room</TableHead>
                        <TableHead>Invigilator</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {proposal.placements.map((placement) => (
                        <TableRow key={placement.sessionId}>
                          <TableCell className="font-medium">
                            <span className="flex items-center gap-1.5">
                              {placement.sessionTitle}
                              {placement.locked && (
                                <Badge variant="outline" className="gap-1">
                                  <Lock className="h-3 w-3" />
                                  locked
                                </Badge>
                              )}
                            </span>
                          </TableCell>
                          <TableCell>{formatIsoDate(placement.date)}</TableCell>
                          <TableCell>
                            <span className="flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                              {placement.startTime} – {placement.endTime}
                            </span>
                          </TableCell>
                          <TableCell>{placement.roomName ?? "—"}</TableCell>
                          <TableCell>{placement.invigilatorName ?? "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                {proposal.warnings.length > 0 && (
                  <div className="space-y-1 rounded-md border p-3 text-sm">
                    <p className="font-medium">Heads-up</p>
                    <ul className="list-inside list-disc space-y-1 text-muted-foreground">
                      {proposal.warnings.map((warning, index) => (
                        <li key={index}>{warning.message}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-col gap-3 border-t pt-4">
                  {replacesExisting && (
                    <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
                      <Checkbox
                        id="confirm-replace"
                        checked={confirmReplace}
                        onCheckedChange={(checked) =>
                          setConfirmReplace(checked === true)
                        }
                      />
                      <Label
                        htmlFor="confirm-replace"
                        className="font-normal leading-snug"
                      >
                        This exam already has an applied timetable. I understand
                        this replaces it and participants will be notified of
                        the changes.
                      </Label>
                    </div>
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      variant="outline"
                      onClick={() => setProposal(null)}
                      disabled={applySchedule.isPending}
                    >
                      <X className="h-4 w-4" />
                      Discard
                    </Button>
                    <Button
                      onClick={handleApply}
                      disabled={
                        applySchedule.isPending ||
                        proposal.unscheduled.length > 0 ||
                        (replacesExisting && !confirmReplace)
                      }
                      data-testid="button-apply-timetable"
                    >
                      {applySchedule.isPending ? "Applying…" : "Apply Timetable"}
                    </Button>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Applied timetable (day grid, plan §9.1) ──────────────────────── */}
      {!proposal && <ExamTimetableGrid sessions={exam.sessions} />}
    </div>
  );
}

/** Converts a canonical `h:mm A` string into the `HH:MM` the time input wants. */
function toTimeInput(value: string): string {
  const parsed = parseTime(value);
  if (!parsed) return "08:00";
  const hours = parsed.hour.toString().padStart(2, "0");
  const minutes = parsed.minute.toString().padStart(2, "0");
  return `${hours}:${minutes}`;
}

/** A scrollable checkbox list for rooms/invigilators (none selected = all). */
function ResourcePicker({
  title,
  description,
  options,
  selected,
  onToggle,
}: {
  title: string;
  description: string;
  options: { id: string; label: string }[];
  selected: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label className="text-sm font-medium">{title}</Label>
      <p className="text-xs text-muted-foreground">{description}</p>
      <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-md border p-3">
        {options.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nothing available yet — configure rooms/teachers first.
          </p>
        )}
        {options.map((option) => (
          <div key={option.id} className="flex items-center gap-2">
            <Checkbox
              id={`resource-${option.id}`}
              checked={selected.includes(option.id)}
              onCheckedChange={() => onToggle(option.id)}
            />
            <Label
              htmlFor={`resource-${option.id}`}
              className="text-sm font-normal"
            >
              {option.label}
            </Label>
          </div>
        ))}
      </div>
    </div>
  );
}
