import { NextRequest, NextResponse } from "next/server";
import { OTP_EXPIRY_MINUTES } from "@/lib/constants";
import { sendLoginOtpEmail } from "@/lib/email";
import { studentEmailLoginSchema } from "@/lib/schema";
import {
  canResendStudentOtp,
  createStudentOtp,
  findStudentByEmail,
} from "@/lib/student-auth";

// Same response whether or not the address belongs to a student.
const GENERIC_MESSAGE = "If a student account exists, a code has been sent.";

/** POST /api/student/auth/send-code — email the student a one-time code. */
export async function POST(request: NextRequest) {
  try {
    const parsed = studentEmailLoginSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a valid email address" },
        { status: 400 }
      );
    }

    const { email } = parsed.data;
    const student = await findStudentByEmail(email);
    if (!student) return NextResponse.json({ message: GENERIC_MESSAGE });

    const resend = await canResendStudentOtp(email);
    if (!resend.canResend) {
      return NextResponse.json(
        { error: `Please wait ${resend.waitSeconds}s before requesting another code.` },
        { status: 429 }
      );
    }

    const code = await createStudentOtp(email);
    const sent = await sendLoginOtpEmail({
      email,
      code,
      expiryMinutes: OTP_EXPIRY_MINUTES,
    });
    if (!sent.success) {
      return NextResponse.json(
        { error: "Couldn't send the code. Try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({ message: GENERIC_MESSAGE });
  } catch {
    return NextResponse.json({ error: "Failed to send code" }, { status: 500 });
  }
}
