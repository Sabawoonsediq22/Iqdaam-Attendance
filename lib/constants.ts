/**
 * Shared constants that can be used in both server and client code
 * without importing server-only modules.
 */

export const OTP_LENGTH = 6;
export const OTP_EXPIRY_MINUTES = 5;
export const MAX_OTP_ATTEMPTS = 5;
export const RESEND_COOLDOWN_SECONDS = 60;

/** How long a student portal bearer session stays valid. */
export const STUDENT_SESSION_DURATION_DAYS = 7;