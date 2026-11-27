import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomInt,
} from "node:crypto";
import { compare, hash } from "bcryptjs";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { generateOtp, hashOtp, verifyOtpHash } from "@/lib/auth-otp";
import {
  MAX_OTP_ATTEMPTS,
  OTP_EXPIRY_MINUTES,
  RESEND_COOLDOWN_SECONDS,
  STUDENT_SESSION_DURATION_DAYS,
} from "@/lib/constants";
import { db } from "@/lib/db";
import { studentOtpCodes, studentSessions, students } from "@/lib/schema";

type Student = typeof students.$inferSelect;

/** Hash tokens before storage so a database leak cannot replay sessions. */
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/* -------------------------------------------------------------------------- */
/* Student ID + password                                                      */
/* -------------------------------------------------------------------------- */

// AES key for the receipt copy. Derived lazily so builds without secrets still
// work, while writing a credential without AUTH_SECRET fails loudly.
function passwordEncryptionKey(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is required to store portal passwords");
  }
  return createHash("sha256").update(secret).digest();
}

// Omits lookalike characters (0/O, 1/l/I) so the password is easy to read on
// a printed 80mm receipt.
const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** Generates the portal password assigned when a student record is created. */
export function generatePortalPassword(length = 12): string {
  return Array.from(
    { length },
    () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]
  ).join("");
}

/** Portal passwords are stored as bcrypt hashes for verification. */
export async function hashStudentPassword(password: string): Promise<string> {
  return hash(password, 12);
}

/**
 * Encrypts a copy for staff receipts. The plaintext is never stored directly,
 * and the login path only ever uses the bcrypt hash.
 */
export function encryptPortalPassword(password: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", passwordEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(password, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted]
    .map((part) => part.toString("base64url"))
    .join(".");
}

/** Returns null when the value is absent or the key no longer matches. */
export function decryptPortalPassword(value: string | null): string | null {
  const secret = process.env.AUTH_SECRET;
  if (!value || !secret) return null;

  try {
    const [iv, tag, data] = value.split(".");
    if (!iv || !tag || !data) return null;

    const decipher = createDecipheriv(
      "aes-256-gcm",
      createHash("sha256").update(secret).digest(),
      Buffer.from(iv, "base64url")
    );
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(data, "base64url")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

/** Returns the student only when the ID exists and the password matches. */
export async function verifyStudentPassword(
  studentId: string,
  password: string
): Promise<Student | null> {
  const rows = await db
    .select()
    .from(students)
    .where(eq(students.studentId, studentId.trim()))
    .limit(1);

  const student = rows[0];
  if (!student?.portalPasswordHash) return null;

  const matches = await compare(password, student.portalPasswordHash);
  return matches ? student : null;
}

/* -------------------------------------------------------------------------- */
/* Bearer sessions                                                            */
/* -------------------------------------------------------------------------- */

export type StudentSessionToken = { token: string; expiresAt: Date };

/** Issues an opaque session token; the database keeps only its hash. */
export async function createStudentSession(
  studentId: string
): Promise<StudentSessionToken> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(
    Date.now() + STUDENT_SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000
  );

  await db.insert(studentSessions).values({
    studentId,
    tokenHash: hashToken(token),
    expiresAt,
  });

  return { token, expiresAt };
}

/** Resolves a valid bearer token to its student, never to a staff account. */
export async function getStudentSession(token: string) {
  const rows = await db
    .select({ student: students, expiresAt: studentSessions.expiresAt })
    .from(studentSessions)
    .innerJoin(students, eq(studentSessions.studentId, students.id))
    .where(
      and(
        eq(studentSessions.tokenHash, hashToken(token)),
        isNull(studentSessions.revokedAt),
        gt(studentSessions.expiresAt, new Date())
      )
    )
    .limit(1);

  return rows[0] ?? null;
}

export async function revokeStudentSession(token: string): Promise<void> {
  await db
    .update(studentSessions)
    .set({ revokedAt: new Date() })
    .where(eq(studentSessions.tokenHash, hashToken(token)));
}

/** A password reset invalidates every existing session for that student. */
export async function revokeAllStudentSessions(studentId: string): Promise<void> {
  await db
    .update(studentSessions)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(studentSessions.studentId, studentId),
        isNull(studentSessions.revokedAt)
      )
    );
}

/** Reads `Authorization: Bearer <token>` without throwing on bad input. */
export function getBearerToken(request: NextRequest): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;

  const [scheme, token] = header.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token?.trim()) return null;
  return token.trim();
}

/** Convenience guard for student-scoped read routes. */
export async function getRequestStudent(
  request: NextRequest
): Promise<Student | null> {
  const token = getBearerToken(request);
  if (!token) return null;

  const session = await getStudentSession(token);
  return session?.student ?? null;
}

/* -------------------------------------------------------------------------- */
/* Email OTP                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Portal sign-in requires a one-to-one email mapping. Students' emails are
 * optional and not unique, so ambiguous records are treated as unknown.
 */
export async function findStudentByEmail(email: string): Promise<Student | null> {
  const rows = await db
    .select()
    .from(students)
    .where(eq(students.email, email.trim().toLowerCase()))
    .limit(2);

  return rows.length === 1 ? rows[0] : null;
}

export async function createStudentOtp(email: string): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();

  // One active code per address; a resend replaces the previous one.
  await db
    .delete(studentOtpCodes)
    .where(
      and(
        eq(studentOtpCodes.email, normalizedEmail),
        eq(studentOtpCodes.isUsed, false)
      )
    );

  const otp = generateOtp();
  await db.insert(studentOtpCodes).values({
    email: normalizedEmail,
    codeHash: await hashOtp(otp),
    expiresAt: new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000),
  });

  return otp;
}

export async function verifyStudentOtp(
  email: string,
  code: string
): Promise<{ valid: true; student: Student } | { valid: false; error: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const rows = await db
    .select()
    .from(studentOtpCodes)
    .where(
      and(
        eq(studentOtpCodes.email, normalizedEmail),
        eq(studentOtpCodes.isUsed, false),
        gt(studentOtpCodes.expiresAt, new Date())
      )
    )
    .orderBy(studentOtpCodes.createdAt)
    .limit(1);

  const record = rows[0];
  if (!record) return { valid: false, error: "Invalid or expired code" };

  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    await db
      .update(studentOtpCodes)
      .set({ isUsed: true })
      .where(eq(studentOtpCodes.id, record.id));
    return { valid: false, error: "Too many attempts. Request a new code." };
  }

  if (!(await verifyOtpHash(code, record.codeHash))) {
    await db
      .update(studentOtpCodes)
      .set({ attempts: record.attempts + 1 })
      .where(eq(studentOtpCodes.id, record.id));
    return { valid: false, error: "Invalid code" };
  }

  // Single-use: consume the code before issuing any session.
  await db
    .update(studentOtpCodes)
    .set({ isUsed: true })
    .where(eq(studentOtpCodes.id, record.id));

  const student = await findStudentByEmail(normalizedEmail);
  if (!student) return { valid: false, error: "Student account not found" };

  return { valid: true, student };
}

export async function canResendStudentOtp(email: string): Promise<{
  canResend: boolean;
  waitSeconds?: number;
}> {
  const rows = await db
    .select()
    .from(studentOtpCodes)
    .where(
      and(
        eq(studentOtpCodes.email, email.trim().toLowerCase()),
        gt(
          studentOtpCodes.createdAt,
          new Date(Date.now() - RESEND_COOLDOWN_SECONDS * 1000)
        )
      )
    )
    .orderBy(studentOtpCodes.createdAt)
    .limit(1);

  const recent = rows[0];
  if (!recent) return { canResend: true };

  const elapsed = Date.now() - recent.createdAt.getTime();
  return {
    canResend: false,
    waitSeconds: Math.max(
      0,
      Math.ceil((RESEND_COOLDOWN_SECONDS * 1000 - elapsed) / 1000)
    ),
  };
}
