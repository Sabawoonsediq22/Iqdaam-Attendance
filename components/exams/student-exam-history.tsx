"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { useStudentExams } from "@/hooks/use-student-exams";
import type { StudentExamHistoryItem } from "@/lib/schema";
import { formatIsoDate } from "@/lib/dates";

/**
 * The exam-history section of the student profile page (plan §10.3): every
 * exam the student is rostered on, their roster status, and the published
 * result when one exists. Reads GET /api/students/[id]/exams, which is also
 * the data contract for the future Expo student app — keep page-specific
 * logic out of the endpoint.
 */
export function StudentExamHistory({ studentId }: { studentId: string }) {
  const { data: exams = [], isLoading } = useStudentExams(studentId);

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Examinations</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
        <CardTitle className="text-base">Examinations</CardTitle>
        {exams.length > 0 && (
          <Badge variant="outline">
            {exams.length} exam{exams.length === 1 ? "" : "s"}
          </Badge>
        )}
      </CardHeader>
      <CardContent>
        {exams.length === 0 ? (
          <p className="text-sm italic text-muted-foreground">
            No exam participation recorded yet.
          </p>
        ) : (
          <ul className="divide-y">
            {exams.map((item) => (
              <li
                key={`${item.examId}-${item.participantStatus}`}
                className="flex items-center justify-between gap-3 px-2 py-3"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/exams/${item.examId}`}
                    className="block truncate text-sm font-medium outline-none transition-colors hover:text-primary focus-visible:underline"
                  >
                    {item.title}
                  </Link>
                  <p className="truncate text-xs text-muted-foreground">
                    {item.examType}
                    {item.term ? ` · ${item.term}` : ""} ·{" "}
                    {formatIsoDate(item.startDate)} →{" "}
                    {formatIsoDate(item.endDate)}
                  </p>
                </div>
                <ExamHistoryBadges item={item} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function ExamHistoryBadges({ item }: { item: StudentExamHistoryItem }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
      {/* Participant status */}
      <Badge
        variant={
          item.participantStatus === "included"
            ? "secondary"
            : item.participantStatus === "exempt"
              ? "warning"
              : "danger"
        }
      >
        {item.participantStatus === "included"
          ? "Participant"
          : item.participantStatus === "exempt"
            ? "Exempt"
            : "Excluded"}
      </Badge>

      {/* Result, only when published; all-sessions-absent renders as
          "Withheld", never as a failing score (plan §11.2) */}
      {item.result && (
        <>
          {item.result.totalSessions > 0 &&
          item.result.absentSessions === item.result.totalSessions ? (
            <Badge variant="outline">Withheld</Badge>
          ) : (
            <Badge variant={item.result.passed ? "success" : "destructive"}>
              {item.result.percent}% ·{" "}
              {item.result.grade ?? (item.result.passed ? "Pass" : "Fail")}
            </Badge>
          )}
        </>
      )}

      {/* Upcoming / cancelled exam state */}
      {item.examStatus === "cancelled" && (
        <Badge variant="outline">Exam cancelled</Badge>
      )}
    </div>
  );
}
