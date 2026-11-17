"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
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
import { ClipboardList, Lock, Loader2, Save } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Loader } from "@/components/loader";
import {
  useExamMarks,
  type ExamDetail,
  type MarksGridData,
} from "@/hooks/use-exams";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";

type MarkStatus = "present" | "absent" | "exempt";

/** One editable draft row of the marks grid. */
interface DraftRow {
  studentId: string;
  studentName: string;
  studentCode: string | null;
  marks: string;
  status: MarkStatus;
  comment: string;
}

const STATUS_OPTIONS: { value: MarkStatus; label: string }[] = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "exempt", label: "Exempt" },
];

/**
 * The Marks tab (plan §11.1): pick a session, edit the grid (marks value,
 * present/absent/exempt, comment), bulk-save. Read-only once the exam's
 * results are published — corrections then happen on the Results tab.
 */
export function ExamMarksTab({ exam }: { exam: ExamDetail }) {
  const sessions = exam.sessions.filter(
    (session) => session.status !== "cancelled"
  );
  const [sessionId, setSessionId] = useState<string | null>(
    sessions[0]?.id ?? null
  );

  const { data: grid, isLoading, isError, error } = useExamMarks(
    exam.id,
    sessionId
  );

  if (sessions.length === 0) {
    return (
      <Card>
        <CardContent className="py-10">
          <EmptyState
            icon={ClipboardList}
            title="No sessions to score"
            description="Add the exam's papers (sessions) first — each one gets its own marks grid."
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
        <div className="min-w-0 space-y-1">
          <CardTitle className="text-base">Marks Entry</CardTitle>
          <CardDescription>
            One grid per paper.
          </CardDescription>
        </div>
        <div className="ml-auto w-32 sm:w-64">
          <Select
            value={sessionId ?? undefined}
            onValueChange={(value) => setSessionId(value)}
          >
            <SelectTrigger aria-label="Session">
              <SelectValue placeholder="Select a session" />
            </SelectTrigger>
            <SelectContent>
              {sessions.map((session) => (
                <SelectItem key={session.id} value={session.id}>
                  {session.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading || !sessionId ? (
          <div className="flex items-center justify-center py-10">
            <Loader />
          </div>
        ) : isError ? (
          <p className="py-6 text-center text-sm text-destructive">
            {humanizeError(error)}
          </p>
        ) : (
          <MarksGridEditor key={grid!.session.id} examId={exam.id} grid={grid!} />
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The editable grid for one session. Mounted with a `key` per session so
 * draft state resets on session switch (no setState-in-effect, per the
 * react-compiler rule). Read-only after publication.
 */
function MarksGridEditor({
  examId,
  grid,
}: {
  examId: string;
  grid: MarksGridData;
}) {
  const [drafts, setDrafts] = useState<DraftRow[]>(() =>
    grid.rows.map((row) => ({
      studentId: row.studentId,
      studentName: row.studentName,
      studentCode: row.studentCode,
      marks: row.marks ?? "",
      status: row.status,
      comment: row.comment ?? "",
    }))
  );

  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  // Marks already exist for this session when any row was saved before
  // (the grid left-joins saved marks, so only untouched rows have no
  // enteredAt). The first successful save flips this to "update" mode.
  const [hasSavedMarks, setHasSavedMarks] = useState(() =>
    grid.rows.some((row) => row.enteredAt !== null)
  );

  const published = grid.exam.resultsPublished;
  const maxMarks = grid.session.effectiveMaxMarks;

  const update = (studentId: string, patch: Partial<DraftRow>) => {
    setDrafts((current) =>
      current.map((row) =>
        row.studentId === studentId ? { ...row, ...patch } : row
      )
    );
  };

  const handleSave = async () => {
    // Client-side validation mirroring the server schema: numeric bounds,
    // at most 2 decimals, ceiling = the session's effective max, and the
    // absent/exempt rule.
    for (const row of drafts) {
      if (row.status !== "present") continue;
      if (row.marks.trim() === "") continue; // missing marks block publication
      const value = Number(row.marks);
      if (!Number.isFinite(value) || value < 0 || value > maxMarks) {
        toast.error(
          `${row.studentName}: marks must be between 0 and ${maxMarks}`
        );
        return;
      }
      if (/\.\d{3,}/.test(row.marks.trim())) {
        toast.error(
          `${row.studentName}: marks can have at most 2 decimal places`
        );
        return;
      }
    }

    setSaving(true);
    try {
      const res = await fetch(
        `/api/exams/${examId}/sessions/${grid.session.id}/marks`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entries: drafts.map((row) => ({
              studentId: row.studentId,
              marks:
                row.status === "present" && row.marks.trim() !== ""
                  ? Number(row.marks)
                  : null,
              status: row.status,
              comment: row.comment.trim() || null,
            })),
          }),
        }
      );
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to save the marks");
      }
      const saved = (await res.json()) as { saved: number };
      setHasSavedMarks(true);
      // Refresh the cached grid so its enteredAt stamps stay accurate
      // (the button then keeps reading "Update Marks" on revisit).
      await queryClient.invalidateQueries({
        queryKey: ["/api/exams", examId, "sessions", grid.session.id, "marks"],
      });
      if (hasSavedMarks) {
        toast.success(
          `Updated ${saved.saved} entr${saved.saved === 1 ? "y" : "ies"} for "${grid.session.title}"`
        );
      } else {
        toast.success(
          `Saved ${saved.saved} entr${saved.saved === 1 ? "y" : "ies"} for "${grid.session.title}"`
        );
      }
    } catch (saveError) {
      toast.error(humanizeError(saveError));
    } finally {
      setSaving(false);
    }
  };

  const entered = drafts.filter(
    (row) =>
      row.status !== "present" ||
      (row.marks.trim() !== "" && Number.isFinite(Number(row.marks)))
  ).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="outline">Max {maxMarks} marks</Badge>
          {grid.session.date && (
            <Badge variant="outline">
              {grid.session.date}
              {grid.session.startTime ? ` · ${grid.session.startTime}` : ""}
            </Badge>
          )}
          <span>
            {entered}/{drafts.length} rows ready
          </span>
        </div>
        {published ? (
          <Badge variant="secondary" className="gap-1">
            <Lock className="h-3 w-3" />
            Results published — read-only
          </Badge>
        ) : (
          <Button onClick={handleSave} disabled={saving} size="sm" className="ml-auto">
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {hasSavedMarks ? "Update Marks" : "Save Marks"}
          </Button>
        )}
      </div>

      {/* Mobile: one card per student */}
      <div className="flex flex-col gap-3 md:hidden">
        {drafts.map((row) => (
          <div key={row.studentId} className="rounded-lg border p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium">{row.studentName}</p>
                {row.studentCode && (
                  <p className="text-xs text-muted-foreground">
                    {row.studentCode}
                  </p>
                )}
              </div>
              <Select
                value={row.status}
                onValueChange={(value) =>
                  update(row.studentId, {
                    status: value as MarkStatus,
                    marks: value === "present" ? row.marks : "",
                  })
                }
                disabled={published}
              >
                <SelectTrigger
                  className="w-28 shrink-0"
                  aria-label={`Status for ${row.studentName}`}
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
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Input
                type="number"
                inputMode="decimal"
                step="0.25"
                min={0}
                max={maxMarks}
                value={row.marks}
                disabled={published || row.status !== "present"}
                onChange={(event) =>
                  update(row.studentId, { marks: event.target.value })
                }
                aria-label={`Marks for ${row.studentName}`}
              />
              <span className="whitespace-nowrap text-xs text-muted-foreground">
                / {maxMarks} marks
              </span>
            </div>
            <Input
              className="mt-2"
              value={row.comment}
              disabled={published}
              placeholder="Optional note"
              onChange={(event) =>
                update(row.studentId, { comment: event.target.value })
              }
              aria-label={`Comment for ${row.studentName}`}
            />
          </div>
        ))}
      </div>

      {/* md+: spreadsheet grid */}
      <div className="hidden overflow-x-auto rounded-lg border md:block">
        <Table className="min-w-[560px]">
          <TableHeader>
            <TableRow>
              <TableHead>Student</TableHead>
              <TableHead className="w-32">Marks</TableHead>
              <TableHead className="w-36">Status</TableHead>
              <TableHead className="hidden md:table-cell">Comment</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {drafts.map((row) => (
              <TableRow key={row.studentId}>
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-medium">{row.studentName}</span>
                    {row.studentCode && (
                      <span className="text-xs text-muted-foreground">
                        {row.studentCode}
                      </span>
                    )}
                  </div>
                </TableCell>
                <TableCell>
                  <Input
                    type="number"
                    step="0.25"
                    min={0}
                    max={maxMarks}
                    value={row.marks}
                    disabled={published || row.status !== "present"}
                    onChange={(event) =>
                      update(row.studentId, { marks: event.target.value })
                    }
                    aria-label={`Marks for ${row.studentName}`}
                  />
                </TableCell>
                <TableCell>
                  <Select
                    value={row.status}
                    onValueChange={(value) =>
                      update(row.studentId, {
                        status: value as MarkStatus,
                        marks: value === "present" ? row.marks : "",
                      })
                    }
                    disabled={published}
                  >
                    <SelectTrigger aria-label={`Status for ${row.studentName}`}>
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
                <TableCell className="hidden md:table-cell">
                  <Input
                    value={row.comment}
                    disabled={published}
                    placeholder="Optional note"
                    onChange={(event) =>
                      update(row.studentId, { comment: event.target.value })
                    }
                    aria-label={`Comment for ${row.studentName}`}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        <Label className="text-xs font-normal text-muted-foreground">
          Passing threshold: {grid.exam.passingMarks} marks. Publication
          requires every row ready for every paper.
        </Label>
      </p>
    </div>
  );
}
