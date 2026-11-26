import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";
import { eq } from "drizzle-orm";
import { createOtp, canResendOtp } from "@/lib/auth-otp";
import { sendLoginOtpEmail } from "@/lib/email";
import { OTP_EXPIRY_MINUTES } from "@/lib/constants";

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address" },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Check if user exists (but don't reveal this information publicly)
    const existingUser = await db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    // Always return success message to prevent email enumeration
    if (existingUser.length === 0) {
      return NextResponse.json({
        message: "If an account with this email exists, we've sent a login code.",
      });
    }

    const user = existingUser[0];

    // Check if account is disabled
    if (user.status === "disabled") {
      return NextResponse.json(
        { error: "Account is disabled" },
        { status: 403 }
      );
    }

    // Check resend cooldown
    const { canResend, waitSeconds } = await canResendOtp(normalizedEmail);
    if (!canResend) {
      return NextResponse.json(
        { error: `Please wait ${waitSeconds} seconds before requesting another code.` },
        { status: 429 }
      );
    }

    // Create and send OTP
    const otp = await createOtp(normalizedEmail);
    const emailResult = await sendLoginOtpEmail({
      email: normalizedEmail,
      code: otp,
      expiryMinutes: OTP_EXPIRY_MINUTES,
    });

    if (!emailResult.success) {
      console.error("Failed to send login OTP email:", emailResult.error);
      // Still return success to prevent enumeration
      return NextResponse.json({
        message: "If an account with this email exists, we've sent a login code.",
      });
    }

    return NextResponse.json({
      message: "If an account with this email exists, we've sent a login code.",
    });
  } catch (error) {
    console.error("Send OTP error:", error);
    return NextResponse.json(
      { error: "An error occurred. Please try again." },
      { status: 500 }
    );
  }
}