import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { storage } from "@/lib/storage";
import { canAccessClass } from "@/lib/guard";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPush } from "@/lib/push-notifications";

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { params } = context;
  const { id } = await params;
  try {
    const session = await auth();
    if (!session || session.user.status !== "active") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const attendance = await storage.getAttendance(id);
    if (!attendance) {
      return NextResponse.json(
        { error: "Attendance record not found" },
        { status: 404 }
      );
    }
    if (!(await canAccessClass(session, attendance.classId))) {
      return NextResponse.json(
        { error: "You do not have access to this class" },
        { status: 403 }
      );
    }
    return NextResponse.json(attendance);
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch attendance" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { params } = context;
  const { id } = await params;
  try {
    const session = await auth();
    if (!session || session.user.status !== "active") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const existingAttendance = await storage.getAttendance(id);
    if (!existingAttendance) {
      return NextResponse.json(
        { error: "Attendance record not found" },
        { status: 404 }
      );
    }
    if (!(await canAccessClass(session, existingAttendance.classId))) {
      return NextResponse.json(
        { error: "You do not have access to this class" },
        { status: 403 }
      );
    }
    const updated = await storage.updateAttendance(id, body);
    if (!updated) {
      return NextResponse.json(
        { error: "Attendance record not found" },
        { status: 404 }
      );
    }

    // Get class name for notification
    const studentClass = await storage.getClass(updated.classId);
    const className = studentClass ? studentClass.name : "Unknown Class";
    const date = new Date(updated.date).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });

    // Create notification for attendance update
    try {
      await createNotification({
        ...notificationTemplates.attendanceUpdated(className, date, session.user.name),
        entityId: id,
      });
    } catch (error) {
      console.error("Failed to create notification for attendance update:", error);
    }

    await sendStudentPush({
      studentId: updated.studentId,
      title: "Attendance updated",
      body: `Your attendance for ${date} in ${className} is now ${updated.status}.`,
      target: "attendance",
    });

    return NextResponse.json(updated);
  } catch{
    return NextResponse.json(
      { error: "Failed to update attendance" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { params } = context;
  const { id } = await params;
  try {
    const session = await auth();
    if (!session || session.user.status !== "active") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const existingAttendance = await storage.getAttendance(id);
    if (!existingAttendance) {
      return NextResponse.json(
        { error: "Attendance record not found" },
        { status: 404 }
      );
    }
    if (!(await canAccessClass(session, existingAttendance.classId))) {
      return NextResponse.json(
        { error: "You do not have access to this class" },
        { status: 403 }
      );
    }
    const success = await storage.deleteAttendance(id);
    if (!success) {
      return NextResponse.json(
        { error: "Attendance record not found" },
        { status: 404 }
      );
    }

    // Get class name for notification
    const studentClass = await storage.getClass(existingAttendance.classId);
    const className = studentClass ? studentClass.name : "Unknown Class";
    const date = new Date(existingAttendance.date).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });

    // Create notification for attendance deletion
    try {
      await createNotification({
        title: "Attendance Deleted",
        message: `**${session.user.name}** deleted attendance record for class "${className}" on ${date}.`,
        type: "warning",
        entityType: "attendance",
        entityId: id,
        actorName: session.user.name,
        action: "deleted",
      });
    } catch (error) {
      console.error("Failed to create notification for attendance deletion:", error);
    }

    await sendStudentPush({
      studentId: existingAttendance.studentId,
      title: "Attendance removed",
      body: `Your attendance record for ${date} in ${className} was removed.`,
      target: "attendance",
    });

    return NextResponse.json(null, { status: 204 });
  } catch{
    return NextResponse.json(
      { error: "Failed to delete attendance" },
      { status: 500 }
    );
  }
}