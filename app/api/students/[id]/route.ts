import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { storage } from "@/lib/storage";
import { classScope, hasRole, studentIdInScope } from "@/lib/guard";
import { createNotification, notificationTemplates } from "@/lib/notifications";
import { sendStudentPush } from "@/lib/push-notifications";
import { nextAvailableStudentId } from "@/lib/student-id";
import { deleteAvatarFromStorage } from "@/lib/avatar-storage";
import { db } from "@/lib/db";
import { publicStudentColumns, students, toPublicStudent } from "@/lib/schema";
import { decryptPortalPassword } from "@/lib/student-auth";
import { and, eq } from "drizzle-orm";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;
  try {
    const session = await auth();
    if (!session || session.user.status !== "active") {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const studentRows = await db
      .select({
        ...publicStudentColumns,
        portalPasswordEncrypted: students.portalPasswordEncrypted,
      })
      .from(students)
      .where(eq(students.id, id))
      .limit(1);
    const student = studentRows[0];
    if (!student) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }

    // A teacher may only open a student who is enrolled in one of their
    // classes; otherwise the profile (and its attendance history) would be
    // readable by id alone.
    const scope = await classScope(session);
    const scoped = studentIdInScope(students.id, scope);
    if (scoped) {
      const allowed = await db
        .select({ id: students.id })
        .from(students)
        .where(and(eq(students.id, id), scoped))
        .limit(1);
      if (allowed.length === 0) {
        return NextResponse.json(
          { error: "You do not have access to this student" },
          { status: 403 }
        );
      }
    }

    // Only the decrypted credential is exposed; never the stored ciphertext.
    const { portalPasswordEncrypted, ...publicStudent } = student;
    return NextResponse.json({
      ...publicStudent,
      portalPassword: decryptPortalPassword(portalPasswordEncrypted),
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch student" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;
  try {
    const session = await auth();

    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    const body = await request.json();
    const existingStudent = await storage.getStudent(id);
    if (!existingStudent) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }

    // The student ID is owned by the system: an edit can never change it.
    // Students created before IDs were auto-generated (blank value) get one
    // assigned on their next update instead of keeping an empty ID.
    const updates = { ...body };
    delete updates.studentId;
    // Portal credentials are generated at creation and immutable afterwards.
    delete updates.portalPasswordHash;
    delete updates.portalPasswordEncrypted;
    delete updates.portalPasswordUpdatedAt;
    if (!existingStudent.studentId?.trim()) {
      updates.studentId = await nextAvailableStudentId();
    }

    const updated = await storage.updateStudent(id, updates);
    if (!updated) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }

    // Create notification for student update
    try {
      await createNotification({
        title: "Student Updated",
        message: `**${session.user.name}** updated ${existingStudent.name}.`,
        type: "info",
        entityType: "student",
        entityId: id,
        actorName: session.user.name,
        action: "updated",
      });
    } catch (error) {
      console.error("Failed to create notification for student update:", error);
    }

    await sendStudentPush({
      studentId: id,
      title: "Profile updated",
      body: "Your student details were updated by the school. Open Attendly to review them.",
      target: "profile",
    });

    return NextResponse.json(toPublicStudent(updated));
  } catch {
    return NextResponse.json(
      { error: "Failed to update student" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { params } = context;
  const { id } = await params;

  try {
    // Get the currently logged-in user
    const session = await auth();
    if (!session || !(await hasRole(session, ["admin"]))) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
    }

    // Fetch the student from the database
    const student = await db
      .select()
      .from(students)
      .where(eq(students.id, id))
      .limit(1);
    if (student.length === 0) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 });
    }

    const studentData = student[0];

    // Delete the student record from the database first: a failed photo
    // cleanup must never leave a half-deleted record behind.
    await db.delete(students).where(eq(students.id, id));

    // Then drop their photo from UploadThing (best-effort; already logged).
    await deleteAvatarFromStorage(studentData.avatar);

    // Create notification
    try {
      await createNotification({
        ...notificationTemplates.studentDeleted(
          studentData.name,
          session.user.name
        ),
        entityId: id,
      });
    } catch (error) {
      console.error(
        "Failed to create notification for student deletion:",
        error
      );
    }

    // Return a proper success response
    return NextResponse.json({ message: "Student deleted successfully" });
  } catch (error) {
    console.error("Failed to delete student:", error);
    return NextResponse.json(
      { error: "Failed to delete student" },
      { status: 500 }
    );
  }
}