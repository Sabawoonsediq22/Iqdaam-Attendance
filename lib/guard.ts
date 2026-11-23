import type { Session } from "next-auth";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/lib/schema";
import { isRole, type Role } from "@/lib/rbac";

/**
 * Authoritative role check for server code (API routes, server actions).
 *
 * By default the role is re-read from the database, so a demoted or deleted
 * account loses access immediately instead of when its JWT happens to expire.
 * That costs one indexed primary-key lookup — negligible next to the query the
 * route is about to run. Pass `{ fresh: false }` only on hot read paths that
 * must not touch the database.
 *
 * Usage (keeps TypeScript's null-narrowing on `session`):
 *
 *   if (!session || !(await hasRole(session, ["admin"]))) {
 *     return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
 *   }
 *
 * @returns true when the session exists, is approved and holds one of `roles`.
 */
export async function hasRole(
  session: Session | null | undefined,
  roles: readonly Role[],
  opts: { fresh?: boolean } = {}
): Promise<boolean> {
  if (!session?.user?.id) return false;

  // An unapproved account must never pass, even with a stale admin token.
  if (session.user.isApproved === false) return false;

  const claimRole = isRole(session.user.role) ? session.user.role : null;
  if (claimRole === null) return false;

  if (opts.fresh === false) {
    return roles.includes(claimRole);
  }

  const rows = await db
    .select({ role: users.role, isApproved: users.isApproved })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  // Deleted account: the JWT outlived the user — deny.
  if (rows.length === 0) return false;
  if (rows[0].isApproved === false) return false;
  if (!isRole(rows[0].role)) return false;

  return roles.includes(rows[0].role);
}
