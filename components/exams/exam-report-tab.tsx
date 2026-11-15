"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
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
import {
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
} from "lucide-react";
import {
  exportToCSV,
  exportToExcel,
  exportToPDF,
  type ExportTable,
} from "@/lib/report-export";
import { humanizeError } from "@/lib/humanizeError";
import { toast } from "sonner";

/** The server's report payload (ExportTable minus the filename). */
interface ReportTable {
  title: string;
  subtitle?: string;
  columns: string[];
  rows: (string | number)[][];
}

const REPORT_KINDS: { value: string; label: string; needsClass?: boolean }[] = [
  { value: "timetable", label: "Examination timetable" },
  { value: "class-schedule", label: "Class-wise schedule", needsClass: true },
  { value: "student-schedule", label: "Student schedules" },
  { value: "invigilator-duty", label: "Invigilator duty schedule" },
  { value: "room-allocation", label: "Room allocation" },
  { value: "exam-attendance", label: "Exam attendance" },
  { value: "results", label: "Result sheets" },
  { value: "class-performance", label: "Class performance summary" },
  { value: "pass-fail-stats", label: "Pass/fail statistics" },
];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * The Examinations tab of the reports page (plan §15.1): pick an exam and a
 * report kind, preview the table, export to CSV/Excel/PDF via the shared
 * report-export helpers.
 */
export function ExamReportTab() {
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
  const [kind, setKind] = useState("timetable");
  const [classId, setClassId] = useState<string>("all");

  const needsClass = kind === "class-schedule";

  const query = needsClass && classId === "all" ? null : { examId, kind, classId };

  const { data: table, isLoading, isError, error } = useQuery<ReportTable>({
    queryKey: ["/api/exams", examId, "reports", kind, classId],
    enabled: Boolean(examId) && Boolean(query),
    queryFn: async () => {
      const params = new URLSearchParams();
      if (kind === "class-schedule" && classId !== "all") {
        params.set("classId", classId);
      }
      const res = await fetch(
        `/api/exams/${examId}/reports/${kind}${params.size > 0 ? `?${params}` : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const result = await res.json();
        throw new Error(result.error || "Failed to generate the report");
      }
      return res.json();
    },
  });

  const exportTable = (format: "csv" | "excel" | "pdf") => {
    if (!table || !examId) return;
    const exportable: ExportTable = {
      ...table,
      filename: `${slugify(table.title)}-${slugify(
        REPORT_KINDS.find((entry) => entry.value === kind)?.label ?? kind
      )}`,
    };
    if (format === "csv") exportToCSV(exportable);
    else if (format === "excel") exportToExcel(exportable);
    else exportToPDF(exportable);
    toast.success(`Exported ${format.toUpperCase()}`);
  };

  if (exams.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-muted-foreground">
          No exams yet — create one to generate examination reports.
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Examination Reports</CardTitle>
        <CardDescription>
          Nine report views over the exam module&apos;s data — timetable, duty
          rosters, attendance, result sheets, and performance summaries.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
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
          <div className="w-64 space-y-1.5">
            <label className="text-sm font-medium">Report</label>
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger aria-label="Report kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REPORT_KINDS.map((entry) => (
                  <SelectItem key={entry.value} value={entry.value}>
                    {entry.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {needsClass && (
            <div className="w-56 space-y-1.5">
              <label className="text-sm font-medium">Class</label>
              <ExamClassSelect value={classId} onChange={setClassId} />
            </div>
          )}
          {table && (
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => exportTable("csv")}
              >
                <Download className="h-4 w-4" />
                CSV
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => exportTable("excel")}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Excel
              </Button>
              <Button size="sm" onClick={() => exportTable("pdf")}>
                <FileText className="h-4 w-4" />
                PDF
              </Button>
            </div>
          )}
        </div>

        {!examId || (needsClass && classId === "all") ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {needsClass
              ? "Select a class to generate its schedule."
              : "Select an exam to generate a report."}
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
 * Loads the exam's participating classes for the class-schedule filter —
 * derived from the exam's student schedules endpoint (students → classes).
 */
function ExamClassSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { data: classes = [] } = useQuery<
    { id: string; name: string }[]
  >({
    queryKey: ["/api/classes"],
    queryFn: async () => {
      const res = await fetch("/api/classes", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch classes");
      return res.json();
    },
  });

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label="Class">
        <SelectValue placeholder="Select a class" />
      </SelectTrigger>
      <SelectContent>
        {classes.map((klass) => (
          <SelectItem key={klass.id} value={klass.id}>
            {klass.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
