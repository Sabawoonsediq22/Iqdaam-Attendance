"use client";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { History } from "lucide-react";
import { Loader2 } from "lucide-react";
import { useExamAudits, type ExamAuditRow, type ExamDetail } from "@/hooks/use-exams";
import { formatIsoDate } from "@/lib/dates";

/** Audit actions that read as positive changes vs. warnings. */
const ACTION_VARIANTS: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  created: "default",
  updated: "secondary",
  cancelled: "destructive",
  scheduled: "default",
  rescheduled: "secondary",
  published_timetable: "default",
  regenerated: "secondary",
  marks_entered: "secondary",
  results_published: "default",
  result_corrected: "outline",
};

/** Formats a changed-field pair into "label: before → after" text. */
function diffSummary(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null
): string[] {
  if (!after) return [];
  const lines: string[] = [];
  for (const [key, value] of Object.entries(after)) {
    const previous = before ? before[key] : undefined;
    if (previous === value) continue;
    lines.push(`${key}: ${String(previous ?? "—")} → ${String(value)}`);
  }
  return lines;
}

/**
 * The History tab (Phase 6): the exam's append-only audit trail — every
 * create/edit/cancel/schedule/publish/marks/correction event with actor,
 * note, and the changed-field snapshots.
 */
export function ExamAuditTab({ exam }: { exam: ExamDetail }) {
  const { data: audits = [], isLoading } = useExamAudits(exam.id);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="h-4 w-4" />
          Audit History
        </CardTitle>
        <CardDescription>
          Every change to this exam and its sessions, newest first. Records
          are append-only — even cancellations keep their trail.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : audits.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            No recorded changes yet.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-40">When</TableHead>
                  <TableHead className="w-40">Action</TableHead>
                  <TableHead>Changed</TableHead>
                  <TableHead className="hidden lg:table-cell">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {audits.map((audit: ExamAuditRow) => {
                  const diffs = diffSummary(audit.before, audit.after);
                  return (
                    <TableRow key={audit.id}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span>{formatIsoDate(audit.changedAt.slice(0, 10))}</span>
                          <span className="text-xs text-muted-foreground">
                            {new Date(audit.changedAt).toLocaleTimeString([], {
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1">
                          <Badge
                            variant={ACTION_VARIANTS[audit.action] ?? "outline"}
                          >
                            {audit.action.replace(/_/g, " ")}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            {audit.changedByName}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        {audit.sessionTitle ? (
                          <span className="text-sm font-medium">
                            {audit.sessionTitle}
                          </span>
                        ) : (
                          <span className="text-sm text-muted-foreground">
                            Exam
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                          {audit.note && <p>{audit.note}</p>}
                          {diffs.slice(0, 4).map((line) => (
                            <p key={line} className="font-mono">
                              {line}
                            </p>
                          ))}
                          {diffs.length > 4 && (
                            <p>+ {diffs.length - 4} more field changes</p>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
