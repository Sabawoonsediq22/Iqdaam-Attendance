"use client";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CalendarDays, Clock, Inbox, MapPin, UserRound } from "lucide-react";
import type { ExamSessionRow } from "@/hooks/use-exams";
import { formatIsoDate } from "@/lib/dates";
import { formatTime, parseTime, timeToMinutes } from "@/lib/time";

/**
 * The day-grid timetable view (plan §9.1): one card per exam day, sessions
 * sorted by start time, plus an unscheduled bin. Built from existing
 * primitives — no calendar library (the window is a handful of sessions
 * over a few weeks, so a full calendar engine would be disproportionate).
 */
export function ExamTimetableGrid({ sessions }: { sessions: ExamSessionRow[] }) {
  const active = sessions.filter((session) => session.status !== "cancelled");
  const scheduled = active.filter(
    (session) => session.date && session.startTime
  );

  const days = new Map<string, ExamSessionRow[]>();
  for (const session of scheduled) {
    const list = days.get(session.date!) ?? [];
    list.push(session);
    days.set(session.date!, list);
  }
  const sortedDays = Array.from(days.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  for (const [, list] of sortedDays) {
    list.sort(
      (a, b) =>
        timeToMinutes(parseTime(a.startTime!)!) -
        timeToMinutes(parseTime(b.startTime!)!)
    );
  }

  const unscheduled = active.filter(
    (session) => !session.date || !session.startTime
  );

  if (active.length === 0) return null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarDays className="h-4 w-4" />
          Applied Timetable
        </CardTitle>
        <CardDescription>
          {scheduled.length} session{scheduled.length === 1 ? "" : "s"} placed
          across {sortedDays.length} day{sortedDays.length === 1 ? "" : "s"}.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {sortedDays.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing scheduled yet — generate a timetable above.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {sortedDays.map(([date, daySessions]) => (
              <div key={date} className="rounded-lg border">
                <div className="border-b bg-muted/50 px-3 py-2 text-sm font-medium">
                  {formatIsoDate(date)}
                </div>
                <div className="flex flex-col gap-2 p-2">
                  {daySessions.map((session) => (
                    <div
                      key={session.id}
                      className="rounded-md border bg-background p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">
                          {session.title}
                        </span>
                        <Badge
                          variant="outline"
                          className="shrink-0 gap-1 text-xs"
                        >
                          <Clock className="h-3 w-3" />
                          {formatTime(parseTime(session.startTime!)!)} –{" "}
                          {formatTime(parseTime(session.endTime!)!)}
                        </Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {session.room ?? "No room"}
                        </span>
                        <span className="flex items-center gap-1">
                          <UserRound className="h-3 w-3" />
                          {session.invigilator ?? "No invigilator"}
                        </span>
                        <span>{session.durationMinutes} min</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {unscheduled.length > 0 && (
          <div className="rounded-lg border border-dashed p-3">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <Inbox className="h-4 w-4 text-muted-foreground" />
              Unscheduled
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {unscheduled.map((session) => (
                <Badge key={session.id} variant="outline">
                  {session.title}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
