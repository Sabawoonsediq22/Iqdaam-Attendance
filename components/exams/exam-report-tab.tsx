"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { Loader2 } from "lucide-react";
import type { ExportTable } from "@/lib/report-export";
import { humanizeError } from "@/lib/humanizeError";
import { readJson } from "@/lib/read-json";

/** The server's report payload (ExportTable minus the filename). */
interface ReportTable {
  title: string;
  subtitle?: string;
  columns: string[];
  rows: (string | number)[][];
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Props for the Examinations tab. The page owns the export controls in its
 * header and receives the current export table through `onExportTableChange`.
 */
interface ExamReportTabProps {
  /**
   * Lets the Reports page render the export controls in its page header,
   * exactly like the Attendance and Financial tabs. Called with the current
   * export table (or null while loading / on unmount).
   */
  onExportTableChange?: (table: ExportTable | null) => void;
}

/**
 * The Examinations tab of the reports page: pick an exam, preview its
 * published result sheet, and export it via the shared report-export helpers.
 */
export function ExamReportTab({
  onExportTableChange,
}: ExamReportTabProps = {}) {
  const { data: examList } = useQuery<{ data: { id: string; title: string }[] }>({
    queryKey: ["/api/exams"],
    queryFn: async () => {
      const res = await fetch("/api/exams?pageSize=100", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch exams");
      return res.json();
    },
  });
  const exams = examList?.data ?? [];

  const [examId, setExamId] = useState<string | null>(null);

  const { data: table, isLoading, isError, error } = useQuery<ReportTable>({
    queryKey: ["/api/exams", examId, "reports", "results"],
    enabled: Boolean(examId),
    queryFn: async () => {
      const res = await fetch(`/api/exams/${examId}/reports/results`, {
        cache: "no-store",
      });
      return readJson<ReportTable>(res);
    },
  });

  const examTitle = exams.find((exam) => exam.id === examId)?.title ?? "";

  // Build the smart export (summary + insights) once and hand it to the page
  // header, so Examinations has the same export controls as the other tabs.
  const exportable = useMemo<ExportTable | null>(() => {
    if (!table) return null;

    const { summary, notes } = buildResultSummary(table.rows, table.columns);

    return {
      ...table,
      filename: examTitle
        ? `exam-results-${slugify(examTitle)}`
        : "exam-results",
      summary,
      notes,
      footer: `Generated ${new Date().toLocaleString()}`,
    };
  }, [table, examTitle]);

  useEffect(() => {
    onExportTableChange?.(exportable);
  }, [exportable, onExportTableChange]);

  useEffect(
    () => () => {
      onExportTableChange?.(null);
    },
    [onExportTableChange]
  );

  if (exams.length === 0) {
    return (
      <Card className="pt-4">
        <CardContent className=" text-center text-sm text-muted-foreground">
          No exams yet — create one to generate its result sheet.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Examination Results</CardTitle>
        <CardDescription>
          Choose an exam to preview its published result sheet — scores, grades,
          and pass/fail — then export it from the page header.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="w-64 space-y-1.5">
          <label className="text-sm font-medium">Exam</label>
          <Select
            value={examId ?? undefined}
            onValueChange={(value) => setExamId(value)}
          >
            <SelectTrigger aria-label="Exam">
              <SelectValue placeholder="Select an exam" />
            </SelectTrigger>
            <SelectContent>
              {exams.map((exam) => (
                <SelectItem key={exam.id} value={exam.id}>
                  {exam.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {!examId ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Select an exam to generate its result sheet.
          </p>
        ) : isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : isError ? (
          <p className="py-6 text-center text-sm text-destructive">
            {humanizeError(error)}
          </p>
        ) : table ? (
          <div className="flex flex-col gap-3">
            <div>
              <p className="font-medium">{table.title}</p>
              {table.subtitle && (
                <p className="text-sm text-muted-foreground">{table.subtitle}</p>
              )}
            </div>
            <div className="max-h-[28rem] overflow-auto rounded-lg border">
              <Table>
                <TableHeader className="sticky top-0 bg-background">
                  <TableRow>
                    {table.columns.map((column) => (
                      <TableHead key={column}>{column}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {table.rows.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={table.columns.length}
                        className="py-6 text-center text-sm text-muted-foreground"
                      >
                        Nothing to report yet for this selection.
                      </TableCell>
                    </TableRow>
                  ) : (
                    table.rows.map((row, index) => (
                      <TableRow key={index}>
                        {row.map((cell, cellIndex) => (
                          <TableCell key={cellIndex}>{String(cell)}</TableCell>
                        ))}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            <p className="text-xs text-muted-foreground">
              {table.rows.length} row{table.rows.length === 1 ? "" : "s"}
            </p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * Summarises a published result sheet for exports: students, passed, failed,
 * and pass rate as headline figures, with withheld results as a supporting
 * note. The result column is located by name because the sheet's session and
 * grade columns vary per exam.
 */
function buildResultSummary(
  rows: (string | number)[][],
  columns: string[]
): {
  summary: { label: string; value: string | number }[];
  notes?: string[];
} {
  const resultIndex = columns.findIndex((column) => column === "Result");
  const resultOf = (row: (string | number)[]) =>
    resultIndex >= 0 ? String(row[resultIndex] ?? "") : "";

  const count = rows.length;
  const passed = rows.filter((row) => resultOf(row) === "Passed").length;
  const failed = rows.filter((row) => resultOf(row) === "Failed").length;
  const withheld = rows.filter((row) => resultOf(row) === "Withheld").length;

  const graded = passed + failed;
  const passRate =
    graded > 0 ? `${((passed / graded) * 100).toFixed(1)}%` : "0.0%";

  return {
    summary: [
      { label: "Students", value: count },
      { label: "Passed", value: passed },
      { label: "Failed", value: failed },
      { label: "Pass rate", value: passRate },
    ],
    notes:
      withheld > 0
        ? [
            `${withheld} result${withheld === 1 ? "" : "s"} withheld and excluded from the pass rate.`,
          ]
        : undefined,
  };
}
