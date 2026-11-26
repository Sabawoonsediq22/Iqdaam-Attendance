import type { Session } from "next-auth";
import { and, eq, exists, inArray, sql, type Column, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { classes, studentClasses, users } from "@/lib/schema";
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
 * @returns true when the session exists, is active and holds one of `roles`.
 */
export async function hasRole(
  session: Session | null | undefined,
  roles: readonly Role[],
  opts: { fresh?: boolean } = {}
): Promise<boolean> {
  if (!session?.user?.id) return false;

  // An inactive account must never pass, even with a stale admin token.
  const sessionStatus = (session.user as { status?: string }).status ?? "active";
  if (sessionStatus !== "active") return false;

  const claimRole = isRole(session.user.role) ? session.user.role : null;
  if (claimRole === null) return false;

  if (opts.fresh === false) {
    return roles.includes(claimRole);
  }

  const rows = await db
    .select({ role: users.role, status: users.status })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  // Deleted account: the JWT outlived the user — deny.
  if (rows.length === 0) return false;
  if (rows[0].status !== "active") return false;
  if (!isRole(rows[0].role)) return false;

  return roles.includes(rows[0].role);
}

// ---------------------------------------------------------------------------
// Class scoping — which classes (and therefore which attendance and students)
// a session may read or write.
//
// `classes.teacherId` is the single source of truth for "who teaches this
// class". An account joins it through `users.teacherId`; admins have no link
// and see everything. Every list/detail route that serves class-owned data
// applies one of the conditions below, so a teacher can never reach another
// teacher's class by guessing an id — the check is a server-side join, not a
// client-side filter.
// ---------------------------------------------------------------------------

/**
 * What a session is allowed to reach.
 *
 * - `all`    — an active admin: no filter.
 * - `teacher` — an active teacher account linked to a roster record.
 * - `none`   — deny everything: no session, inactive, unknown role, a
 *              deleted account, or a teacher account whose `users.teacherId`
 *              is NULL. Fail closed: an unlinked teacher sees an empty app
 *              rather than all classes.
 */
export type ClassScope =
  | { kind: "all" }
  | { kind: "teacher"; teacherId: string }
  | { kind: "none" };

/**
 * Resolve the caller's class scope with one indexed read of `users`.
 *
 * Same freshness contract as {@link hasRole}: the role and the teacher link
 * are re-read from the database so a demotion, an unlink or a deleted account
 * takes effect immediately instead of when the JWT expires.
 */
export async function classScope(
  session: Session | null | undefined
): Promise<ClassScope> {
  if (!session?.user?.id) return { kind: "none" };
  
  const sessionStatus = (session.user as { status?: string }).status ?? "active";
  if (sessionStatus !== "active") return { kind: "none" };

  const rows = await db
    .select({ role: users.role, status: users.status, teacherId: users.teacherId })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  if (rows.length === 0) return { kind: "none" };
  const row = rows[0];
  if (row.status !== "active") return { kind: "none" };
  if (!isRole(row.role)) return { kind: "none" };

  if (row.role === "admin") return { kind: "all" };

  // Teacher account with no linked roster record: deny rather than guess.
  return row.teacherId ? { kind: "teacher", teacherId: row.teacherId } : { kind: "none" };
}

/**
 * May this session touch one specific class?
 *
 * Use it for detail routes and for any write that carries a `classId`
 * (creating attendance, enrolling a student). List routes should use the
 * `*InScope` conditions instead so the filter happens in SQL.
 */
export async function canAccessClass(
  session: Session | null | undefined,
  classId: string
): Promise<boolean> {
  const scope = await classScope(session);
  if (scope.kind === "all") return true;
  if (scope.kind === "none") return false;

  const rows = await db
    .select({ id: classes.id })
    .from(classes)
    .where(and(eq(classes.id, classId), eq(classes.teacherId, scope.teacherId)))
    .limit(1);

  return rows.length > 0;
}

/** SQL that matches nothing — the fail-closed filter for a `none` scope. */
const DENY_ALL = sql`false`;

/**
 * Condition limiting a query over `classes` to the scope.
 * Returns `undefined` for admins so callers can skip the `.where()` entirely.
 */
export function classScopeCondition(scope: ClassScope): SQL | undefined {
  if (scope.kind === "all") return undefined;
  if (scope.kind === "none") return DENY_ALL;
  return eq(classes.teacherId, scope.teacherId);
}

/**
 * Condition limiting any `classId` foreign key (attendance, enrollments) to
 * classes inside the scope. Pass the FK column of the table being queried,
 * e.g. `attendance.classId`. `undefined` means "no restriction" (admins).
 */
export function classIdInScope(column: Column, scope: ClassScope): SQL | undefined {
  if (scope.kind === "all") return undefined;
  if (scope.kind === "none") return DENY_ALL;

  const myClassIds = db
    .select({ id: classes.id })
    .from(classes)
    .where(eq(classes.teacherId, scope.teacherId));

  return inArray(column, myClassIds);
}

/**
 * Condition limiting any `studentId` foreign key to students enrolled in at
 * least one class inside the scope. Pass the FK column of the table being
 * queried, e.g. `attendance.studentId` or `students.id`.
 */
export function studentIdInScope(
  column: Column,
  scope: ClassScope
): SQL | undefined {
  if (scope.kind === "all") return undefined;
  if (scope.kind === "none") return DENY_ALL;

  return exists(
    db
      .select({ one: sql`1` })
      .from(studentClasses)
      .innerJoin(classes, eq(studentClasses.classId, classes.id))
      .where(
        and(
          eq(studentClasses.studentId, column),
          eq(classes.teacherId, scope.teacherId)
        )
      )
  );
}