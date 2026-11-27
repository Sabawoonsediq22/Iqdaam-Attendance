import { NextRequest, NextResponse } from "next/server";
import { studentVerifyCodeSchema, toPublicStudent } from "@/lib/schema";
import { createStudentSession, verifyStudentOtp } from "@/lib/student-auth";

/** POST /api/student/auth/verify-code — exchange a valid OTP for a session. */
export async function POST(request: NextRequest) {
  try {
    const parsed = studentVerifyCodeSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter the 6-digit code" },
        { status: 400 }
      );
    }

    const result = await verifyStudentOtp(parsed.data.email, parsed.data.code);
    if (!result.valid) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    const session = await createStudentSession(result.student.id);
    return NextResponse.json({
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      student: toPublicStudent(result.student),
    });
  } catch {
    return NextResponse.json({ error: "Failed to verify code" }, { status: 500 });
  }
}
