import { hash, compare } from "bcryptjs";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/lib/db";
import { loginOtpCodes, users } from "@/lib/schema";
import {
  OTP_EXPIRY_MINUTES,
  MAX_OTP_ATTEMPTS,
  RESEND_COOLDOWN_SECONDS,
} from "@/lib/constants";

/**
 * Generate a 6-digit numeric OTP
 */
export function generateOtp(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

/**
 * Hash an OTP using bcrypt
 */
export async function hashOtp(otp: string): Promise<string> {
  return hash(otp, 12);
}

/**
 * Verify an OTP against its hash
 */
export async function verifyOtpHash(otp: string, hash: string): Promise<boolean> {
  return compare(otp, hash);
}

/**
 * Create and store a new OTP for the given email
 * Deletes any existing unused OTPs for this email first
 * Returns the plain OTP (to be sent via email)
 */
export async function createOtp(email: string): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();

  // Delete any existing unused OTPs for this email
  await db
    .delete(loginOtpCodes)
    .where(and(eq(loginOtpCodes.email, normalizedEmail), eq(loginOtpCodes.isUsed, false)));

  const otp = generateOtp();
  const codeHash = await hashOtp(otp);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  await db.insert(loginOtpCodes).values({
    email: normalizedEmail,
    codeHash,
    expiresAt,
    isUsed: false,
    attempts: 0,
  });

  return otp;
}

/**
 * Verify an OTP for the given email
 * Returns { valid: true, user } on success
 * Returns { valid: false, error } on failure
 */
export async function verifyOtp(
  email: string,
  otp: string
): Promise<{ valid: true; user: typeof users.$inferSelect } | { valid: false; error: string }> {
  const normalizedEmail = email.trim().toLowerCase();

  if (!/^\d{6}$/.test(otp)) {
    return { valid: false, error: "Invalid OTP format" };
  }

  // Find the latest unused OTP for this email
  const otpRecord = await db
    .select()
    .from(loginOtpCodes)
    .where(
      and(
        eq(loginOtpCodes.email, normalizedEmail),
        eq(loginOtpCodes.isUsed, false),
        gt(loginOtpCodes.expiresAt, new Date())
      )
    )
    .orderBy(loginOtpCodes.createdAt)
    .limit(1);

  if (otpRecord.length === 0) {
    return { valid: false, error: "Invalid or expired OTP" };
  }

  const record = otpRecord[0];

  // Check attempt limit
  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    await db
      .update(loginOtpCodes)
      .set({ isUsed: true })
      .where(eq(loginOtpCodes.id, record.id));
    return { valid: false, error: "Too many attempts. Please request a new OTP." };
  }

  // Verify the OTP
  const isValid = await verifyOtpHash(otp, record.codeHash);

  if (!isValid) {
    // Increment attempts
    await db
      .update(loginOtpCodes)
      .set({ attempts: record.attempts + 1 })
      .where(eq(loginOtpCodes.id, record.id));
    return { valid: false, error: "Invalid OTP" };
  }

  // Mark OTP as used
  await db
    .update(loginOtpCodes)
    .set({ isUsed: true })
    .where(eq(loginOtpCodes.id, record.id));

  // Get the user
  const user = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (user.length === 0) {
    return { valid: false, error: "Account not found" };
  }

  const foundUser = user[0];

  // Check if account is active
  if (foundUser.status === "disabled") {
    return { valid: false, error: "Account is disabled" };
  }

  // Update last login time
  await db
    .update(users)
    .set({ lastLoginAt: new Date() })
    .where(eq(users.id, foundUser.id));

  // If user was pending_verification, activate them
  if (foundUser.status === "pending_verification") {
    await db
      .update(users)
      .set({ status: "active" })
      .where(eq(users.id, foundUser.id));
    foundUser.status = "active";
  }

  return { valid: true, user: foundUser };
}

/**
 * Check if we can resend OTP (cooldown check)
 */
export async function canResendOtp(email: string): Promise<{ canResend: boolean; waitSeconds?: number }> {
  const normalizedEmail = email.trim().toLowerCase();

  const recentOtp = await db
    .select()
    .from(loginOtpCodes)
    .where(
      and(
        eq(loginOtpCodes.email, normalizedEmail),
        gt(loginOtpCodes.createdAt, new Date(Date.now() - RESEND_COOLDOWN_SECONDS * 1000))
      )
    )
    .orderBy(loginOtpCodes.createdAt)
    .limit(1);

  if (recentOtp.length > 0) {
    const elapsed = Date.now() - recentOtp[0].createdAt.getTime();
    const waitSeconds = Math.ceil((RESEND_COOLDOWN_SECONDS * 1000 - elapsed) / 1000);
    return { canResend: false, waitSeconds: Math.max(0, waitSeconds) };
  }

  return { canResend: true };
}

/**
 * Clean up expired OTPs (can be run periodically)
 */
export async function cleanupExpiredOtps(): Promise<number> {
  const result = await db
    .delete(loginOtpCodes)
    .where(gt(loginOtpCodes.expiresAt, new Date()));

  return result.rowCount ?? 0;
}