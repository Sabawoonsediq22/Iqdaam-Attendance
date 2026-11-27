import { NextRequest, NextResponse } from "next/server";
import { studentPasswordLoginSchema, toPublicStudent } from "@/lib/schema";
import { createStudentSession, verifyStudentPassword } from "@/lib/student-auth";

/** POST /api/student/auth/password — Student ID + password portal sign-in. */
export async function POST(request: NextRequest) {
  try {
    const parsed = studentPasswordLoginSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Student ID and password are required" },
        { status: 400 }
      );
    }

    const student = await verifyStudentPassword(
      parsed.data.studentId,
      parsed.data.password
    );
    // One generic error avoids revealing whether an ID or password was wrong.
    if (!student) {
      return NextResponse.json(
        { error: "Invalid student ID or password" },
        { status: 401 }
      );
    }

    const session = await createStudentSession(student.id);
    return NextResponse.json({
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      student: toPublicStudent(student),
    });
  } catch {
    return NextResponse.json({ error: "Failed to sign in" }, { status: 500 });
  }
}
