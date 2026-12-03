import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { storage } from "@/lib/storage";
import {
  canAccessClass,
  classIdInScope,
  classScope,
  studentIdInScope,
} from "@/lib/guard";
import {
  attendance as attendanceTable,
  insertAttendanceSchema,
  type InsertAttendance,
} from "@/lib/schema";
import { eq } from "drizzle-orm";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPush } from "@/lib/push-notifications";

export async function GET(request: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user.status !== "active") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const classId = searchParams.get("classId");
    const date = searchParams.get("date");
    const studentId = searchParams.get("studentId");

    // Teachers only ever read attendance from their own classes; admins read
    // everything. Resolved once and applied as SQL so the restriction can't
    // be bypassed by omitting parameters.
    const scope = await classScope(session);

    let attendance;
    if (classId && date) {
      // Reading one class's sheet is a targeted lookup: verify ownership of
      // that class rather than filtering afterwards.
      if (!(await canAccessClass(session, classId))) {
        return NextResponse.json(
          { error: "You do not have access to this class" },
          { status: 403 }
        );
      }
      attendance = await storage.getAttendanceByClassAndDate(classId, date);
    } else if (studentId) {
      const conditions = [eq(attendanceTable.studentId, studentId)];
      const scoped = studentIdInScope(attendanceTable.studentId, scope);
      if (scoped) conditions.push(scoped);
      attendance = await storage.getFilteredAttendance(conditions);
    } else {
      const scoped = classIdInScope(attendanceTable.classId, scope);
      attendance = await storage.getFilteredAttendance(scoped ? [scoped] : []);
    }

    return NextResponse.json(attendance);
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch attendance" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user.status !== "active") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const result = insertAttendanceSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error.message },
        { status: 400 }
      );
    }

    // Writing attendance is class-scoped: a teacher may only record marks for
    // a class they actually teach.
    if (!(await canAccessClass(session, result.data.classId))) {
      return NextResponse.json(
        { error: "You do not have access to this class" },
        { status: 403 }
      );
    }

    const newAttendance = await storage.createAttendance(result.data);

    // Get class name for notification
    const studentClass = await storage.getClass(newAttendance.classId);
    const className = studentClass ? studentClass.name : "Unknown Class";
    const date = new Date(newAttendance.date).toLocaleDateString("en-US", {
      month: "2-digit",
      day: "2-digit",
      year: "numeric",
    });

    // Create notification
    try {
      await createNotification({
        ...notificationTemplates.attendanceTaken(
          className,
          date,
          session.user.name
        ),
        entityId: newAttendance.id,
      });
    } catch (error) {
      console.error(
        "Failed to create notification for attendance taken:",
        error
      );
    }

    await sendStudentPush({
      studentId: newAttendance.studentId,
      title: "Attendance recorded",
      body: `Your attendance for ${date} was recorded in ${className}.`,
      target: "attendance",
    });

    return NextResponse.json(newAttendance, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Failed to create attendance" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await auth();
    if (!session || session.user.status !== "active") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    if (!Array.isArray(body)) {
      return NextResponse.json(
        { error: "Expected an array of attendance records" },
        { status: 400 }
      );
    }

    const validatedRecords: InsertAttendance[] = [];
    for (const record of body) {
      const result = insertAttendanceSchema.safeParse(record);
      if (!result.success) {
        return NextResponse.json(
          { error: `Invalid record: ${result.error.message}` },
          { status: 400 }
        );
      }
      validatedRecords.push(result.data as InsertAttendance);
    }

    // Every class in the batch must be one the caller teaches. Checked
    // before any write so a mixed batch can't partially apply.
    const classIds = [
      ...new Set(validatedRecords.map((record) => record.classId)),
    ];
    for (const scopedClassId of classIds) {
      if (!(await canAccessClass(session, scopedClassId))) {
        return NextResponse.json(
          { error: "You do not have access to this class" },
          { status: 403 }
        );
      }
    }

    // Check if attendance already exists for this class and date
    const firstRecord = validatedRecords[0];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existingAttendance = await storage.getAttendanceByClassAndDate((firstRecord as any).classId, (firstRecord as any).date);
    const isFirstTime = existingAttendance.length === 0;

    const created = await storage.bulkUpsertAttendance(validatedRecords);

    // Get class name and date for notification
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const studentClass = await storage.getClass((firstRecord as any).classId);
    const className = studentClass ? studentClass.name : "Unknown Class";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const date = new Date((firstRecord as any).date).toLocaleDateString(
      "en-US",
      {
        month: "2-digit",
        day: "2-digit",
        year: "numeric",
      }
    );

    // Create notification for bulk attendance
    try {
      await createNotification({
        ...(isFirstTime
          ? notificationTemplates.attendanceTaken(className, date, session.user.name)
          : notificationTemplates.attendanceUpdated(className, date, session.user.name)
        ),
        entityId: created[0]?.id, // Assuming created has ids
      });
    } catch (error) {
      console.error(
        `Failed to create notification for attendance ${isFirstTime ? 'taken' : 'update'}:`,
        error
      );
    }

    return NextResponse.json(created, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: "Failed to create attendance records" },
      { status: 500 }
    );
  }
}