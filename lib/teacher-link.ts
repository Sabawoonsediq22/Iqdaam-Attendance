import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { teachers, users } from "@/lib/schema";
import { isUniqueViolation } from "@/lib/pg-errors";

/**
 * Link a staff account to its teacher roster record by matching their email
 * addresses (case-insensitive).
 *
 * `teachers` is the roster that classes are assigned to; `users` is who can
 * sign in. The two stay separate records on purpose (a teacher can exist
 * without an account, an admin has no roster record), and `users.teacherId`
 * is the bridge that lets server-side class scoping work. This helper is the
 * only place that bridge is written automatically — server-side, from data
 * both rows already own, never from a client-supplied id.
 *
 * It only ever fills a gap: an account that is already linked keeps its
 * record, so a choice made explicitly from the Staff page is never silently
 * overwritten by a later approval or re-registration.
 *
 * @param userId  The account to link.
 * @param email   The account's email address.
 * @returns true when this call created a new link; false when there was no
 *          roster match, the account was already linked, or the roster
 *          record is already held by another account.
 */
export async function linkUserToTeacherByEmail(
  userId: string,
  email: string
): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;

  // lower(email) carries a unique index (teachers_email_lower_idx), and a
  // NULL roster email never compares equal, so this is one index lookup.
  const match = await db
    .select({ id: teachers.id })
    .from(teachers)
    .where(sql`lower(${teachers.email}) = ${normalized}`)
    .limit(1);

  if (match.length === 0) return false;

  try {
    const updated = await db
      .update(users)
      .set({ teacherId: match[0].id })
      .where(and(eq(users.id, userId), isNull(users.teacherId)))
      .returning({ id: users.id });

    return updated.length > 0;
  } catch (error) {
    // users_teacher_id_unique_idx: another account already holds this roster
    // record. Leave this account unlinked — an admin resolves the conflict
    // from the Staff page — rather than failing the request that triggered
    // the link.
    if (isUniqueViolation(error)) return false;
    throw error;
  }
}
