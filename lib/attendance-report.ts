import {
  endOfDay,
  endOfMonth,
  endOfWeek,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { eq, gte, lte, type SQL } from "drizzle-orm";
import { attendance, type Class, type PublicStudent } from "./schema";
import { isIsoDate, toIsoDate } from "./dates";
import { storage } from "./storage";

/** One status bucket used by every chart series. */
export interface StatusBucket {
  present: number;
  absent: number;
  late: number;
  total: number;
}

export interface AttendanceReportRecord {
  id: string;
  studentId: string;
  classId: string;
  date: string;
  status: string;
  student: PublicStudent | undefined;
  class: (Pick<Class, "id" | "name"> & Partial<Class>) | undefined;
}

export interface AttendanceReportData {
  type: string;
  startDate: string;
  endDate: string;
  summary: {
    totalRecords: number;
    presentCount: number;
    absentCount: number;
    lateCount: number;
    attendanceRate: number;
  };
  attendance: AttendanceReportRecord[];
  charts: {
    byDate: Array<{ date: string } & StatusBucket>;
    byClass: Array<{ class: string } & StatusBucket>;
    byStudent: Array<{ student: string } & StatusBucket>;
  };
}

interface ResolveRangeInput {
  type?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}

/**
 * Resolve the report window. Explicit ISO dates win (the Reports page always
 * sends them); otherwise fall back to the named daily/weekly/monthly preset.
 */
export function resolveReportRange({
  type,
  startDate,
  endDate,
}: ResolveRangeInput): { startDate: Date; endDate: Date } {
  if (startDate && endDate && isIsoDate(startDate) && isIsoDate(endDate)) {
    return { startDate: parseISO(startDate), endDate: parseISO(endDate) };
  }

  const now = new Date();
  switch (type) {
    case "weekly":
      return { startDate: startOfWeek(now), endDate: endOfWeek(now) };
    case "monthly":
      return { startDate: startOfMonth(now), endDate: endOfMonth(now) };
    case "daily":
    default:
      return { startDate: startOfDay(now), endDate: endOfDay(now) };
  }
}

function emptyBucket(): StatusBucket {
  return { present: 0, absent: 0, late: 0, total: 0 };
}

function addStatus(bucket: StatusBucket, status: string) {
  if (status === "present" || status === "absent" || status === "late") {
    bucket[status] += 1;
  }
  bucket.total += 1;
}

interface BuildReportInput {
  type: string;
  startDate: Date;
  endDate: Date;
  classId?: string | null;
  studentId?: string | null;
}

/**
 * Build the attendance report payload for a resolved date window. Shared by
 * GET /api/reports (interactive page) and the scheduled-report cron so both
 * paths always compute the same numbers.
 */
export async function buildAttendanceReport({
  type,
  startDate,
  endDate,
  classId,
  studentId,
}: BuildReportInput): Promise<AttendanceReportData> {
  const from = toIsoDate(startDate);
  const to = toIsoDate(endDate);

  const conditions: SQL[] = [
    gte(attendance.date, from),
    lte(attendance.date, to),
  ];
  if (classId) conditions.push(eq(attendance.classId, classId));
  if (studentId) conditions.push(eq(attendance.studentId, studentId));

  const [filteredAttendance, allStudents, allClasses] = await Promise.all([
    storage.getFilteredAttendance(conditions),
    storage.getAllStudents(),
    storage.getAllClasses(),
  ]);

  const studentsById = new Map(allStudents.map((student) => [student.id, student]));
  const classesById = new Map(allClasses.map((klass) => [klass.id, klass]));

  const summary = {
    totalRecords: filteredAttendance.length,
    presentCount: 0,
    absentCount: 0,
    lateCount: 0,
    attendanceRate: 0,
  };

  const byDate = new Map<string, StatusBucket>();
  const byClass = new Map<string, StatusBucket>();
  const byStudent = new Map<string, StatusBucket>();

  for (const record of filteredAttendance) {
    if (record.status === "present") summary.presentCount += 1;
    else if (record.status === "absent") summary.absentCount += 1;
    else if (record.status === "late") summary.lateCount += 1;

    const dateBucket = byDate.get(record.date) ?? emptyBucket();
    addStatus(dateBucket, record.status);
    byDate.set(record.date, dateBucket);

    const className = classesById.get(record.classId)?.name ?? "Unknown";
    const classBucket = byClass.get(className) ?? emptyBucket();
    addStatus(classBucket, record.status);
    byClass.set(className, classBucket);

    const studentName = studentsById.get(record.studentId)?.name ?? "Unknown";
    const studentBucket = byStudent.get(studentName) ?? emptyBucket();
    addStatus(studentBucket, record.status);
    byStudent.set(studentName, studentBucket);
  }

  summary.attendanceRate =
    summary.totalRecords > 0
      ? Number(
          (
            ((summary.presentCount + summary.lateCount) /
              summary.totalRecords) *
            100
          ).toFixed(1)
        )
      : 0;

  return {
    type,
    startDate: from,
    endDate: to,
    summary,
    attendance: filteredAttendance.map((record) => ({
      ...record,
      student: studentsById.get(record.studentId),
      class: classesById.get(record.classId),
    })),
    charts: {
      byDate: Array.from(byDate.entries())
        .map(([date, bucket]) => ({ date, ...bucket }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      byClass: Array.from(byClass.entries()).map(([className, bucket]) => ({
        class: className,
        ...bucket,
      })),
      byStudent: Array.from(byStudent.entries()).map(
        ([studentName, bucket]) => ({
          student: studentName,
          ...bucket,
        })
      ),
    },
  };
}
