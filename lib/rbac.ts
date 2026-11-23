/**
 * Central role model for the app. Every "who can do what" decision reads from
 * this module: API guards (lib/guard.ts), the edge proxy (proxy.ts) and the
 * sidebar menu. It is deliberately dependency-free (types only) so it can be
 * imported from the Edge runtime and from client components alike.
 *
 * The role itself is stored as free text on `users.role`; the allowed values
 * are pinned down in three places that must stay in sync:
 *   1. ROLES here (used by runtime guards and the proxy),
 *   2. `insertUserSchema` in lib/schema.ts (validation at the API boundary),
 *   3. the `users_role_check` CHECK constraint in Postgres.
 */

export const ROLES = ["admin", "teacher"] as const;
export type Role = (typeof ROLES)[number];

/** Runtime guard for role strings arriving from a JWT claim or a request body. */
export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Structural session shape so this module never depends on next-auth. */
type SessionLike = { user?: { role?: string } } | null | undefined;

/** The role carried by a session, or null when the claim is missing/invalid. */
export function sessionRole(session: SessionLike): Role | null {
  const role = session?.user?.role;
  return isRole(role) ? role : null;
}

// Paths reachable without a session: sign-in/sign-up/password reset, the
// approval-pending screen and the public landing page.
const PUBLIC_PATHS = ["/auth", "/pending-approval", "/"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) =>
    p === "/"
      ? pathname === "/"
      : pathname === p || pathname.startsWith(`${p}/`)
  );
}

// Teachers only ever need attendance and their own settings; everything else
// behind the dashboard is admin-only. Server-side source of truth — the
// sidebar menu mirrors it for navigation.
const TEACHER_PATHS = ["/attendance", "/settings"];

export function canAccessPath(role: Role, pathname: string): boolean {
  if (role === "admin") return true;
  return TEACHER_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}
