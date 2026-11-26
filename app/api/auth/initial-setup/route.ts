import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";
import { eq, sql } from "drizzle-orm";
import { createOtp } from "@/lib/auth-otp";
import { sendLoginOtpEmail } from "@/lib/email";
import { OTP_EXPIRY_MINUTES } from "@/lib/constants";

export async function GET() {
  try {
    // Check if any admin exists
    const adminUsers = await db
      .select({ count: sql<number>`count(*)` })
      .from(users)
      .where(eq(users.role, "admin"));

    const adminCount = Number(adminUsers[0].count);
    
    return NextResponse.json({
      needsSetup: adminCount === 0,
    });
  } catch (error) {
    console.error("Initial setup check error:", error);
    return NextResponse.json(
      { error: "An error occurred" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { name, email } = await request.json();

    // Validate input
    if (!name || !name.trim()) {
      return NextResponse.json(
        { error: "Name is required" },
        { status: 400 }
      );
    }

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address" },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = name.trim();

    // Check if any admin already exists (atomic check)
    const adminUsers = await db
      .select({ count: sql<number>`count(*)` })
      .from(users)
      .where(eq(users.role, "admin"));

    const adminCount = Number(adminUsers[0].count);
    if (adminCount > 0) {
      return NextResponse.json(
        { error: "Initial setup already completed" },
        { status: 409 }
      );
    }

    // Check if email already exists
    const existingUser = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existingUser.length > 0) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 }
      );
    }

    // Create the first admin user with pending_verification status
    const newUser = await db
      .insert(users)
      .values({
        name: normalizedName,
        email: normalizedEmail,
        role: "admin",
        status: "pending_verification",
      })
      .returning();

    // Send OTP for verification
    const otp = await createOtp(normalizedEmail);
    const emailResult = await sendLoginOtpEmail({
      email: normalizedEmail,
      code: otp,
      expiryMinutes: OTP_EXPIRY_MINUTES,
    });

    if (!emailResult.success) {
      console.error("Failed to send OTP email:", emailResult.error);
      return NextResponse.json(
        { error: "Failed to send verification email. Please check your email configuration." },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        message: "Initial admin created. Please check your email for the verification code.",
        user: {
          id: newUser[0].id,
          email: newUser[0].email,
          name: newUser[0].name,
          role: newUser[0].role,
          status: newUser[0].status,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Initial setup error:", error);
    return NextResponse.json(
      { error: "An error occurred. Please try again." },
      { status: 500 }
    );
  }
}