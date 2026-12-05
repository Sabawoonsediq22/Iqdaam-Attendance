import { hash, compare } from "bcryptjs";
import { and, eq, gt, lt } from "drizzle-orm";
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

type OtpLookup =
  | {
      ok: true;
      record: typeof loginOtpCodes.$inferSelect;
      user: typeof users.$inferSelect;
    }
  | { ok: false; error: string };

/**
 * Shared OTP validation. Counts a failed attempt but never marks the code
 * used — the caller decides whether this is a pre-flight check or the real
 * sign-in (see {@link checkOtp} and {@link verifyOtp}).
 */
async function lookupOtp(email: string, otp: string): Promise<OtpLookup> {
  const normalizedEmail = email.trim().toLowerCase();

  if (!/^\d{6}$/.test(otp)) {
    return { ok: false, error: "Invalid OTP format" };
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
    return { ok: false, error: "Invalid or expired OTP" };
  }

  const record = otpRecord[0];

  // Check attempt limit
  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    await db
      .update(loginOtpCodes)
      .set({ isUsed: true })
      .where(eq(loginOtpCodes.id, record.id));
    return { ok: false, error: "Too many attempts. Please request a new OTP." };
  }

  // Verify the OTP
  const isValid = await verifyOtpHash(otp, record.codeHash);

  if (!isValid) {
    // Increment attempts
    await db
      .update(loginOtpCodes)
      .set({ attempts: record.attempts + 1 })
      .where(eq(loginOtpCodes.id, record.id));
    return { ok: false, error: "Invalid OTP" };
  }

  // Get the user
  const user = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (user.length === 0) {
    return { ok: false, error: "Account not found" };
  }

  const foundUser = user[0];

  // Check if account is active
  if (foundUser.status === "disabled") {
    return { ok: false, error: "Account is disabled" };
  }

  return { ok: true, record, user: foundUser };
}

/**
 * Non-consuming validation used by the sign-in page's pre-flight request.
 * It confirms the code so the UI can show a friendly error, but leaves the
 * code usable for the authoritative NextAuth `authorize` call that follows.
 */
export async function checkOtp(
  email: string,
  otp: string
): Promise<{ valid: true; user: typeof users.$inferSelect } | { valid: false; error: string }> {
  const result = await lookupOtp(email, otp);
  return result.ok
    ? { valid: true, user: result.user }
    : { valid: false, error: result.error };
}

/**
 * Verify and consume an OTP. This is the authoritative check — NextAuth's
 * `authorize` calls it, so a code is required even when the credentials
 * endpoint is hit directly instead of through the sign-in page.
 */
export async function verifyOtp(
  email: string,
  otp: string
): Promise<{ valid: true; user: typeof users.$inferSelect } | { valid: false; error: string }> {
  const result = await lookupOtp(email, otp);

  if (!result.ok) {
    return { valid: false, error: result.error };
  }

  // Mark OTP as used only after every check passed.
  await db
    .update(loginOtpCodes)
    .set({ isUsed: true })
    .where(eq(loginOtpCodes.id, result.record.id));

  const foundUser = result.user;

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
 * Clean up expired OTPs (can be run periodically).
 * Only rows that can no longer be verified are removed; valid codes must
 * survive so a user can still finish signing in.
 */
export async function cleanupExpiredOtps(): Promise<number> {
  const result = await db
    .delete(loginOtpCodes)
    .where(lt(loginOtpCodes.expiresAt, new Date()));

  return result.rowCount ?? 0;
}