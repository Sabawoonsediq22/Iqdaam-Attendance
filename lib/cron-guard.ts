import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { hasRole } from "@/lib/guard";

/**
 * Authentication for every /api/cron/* endpoint.
 *
 * These routes mutate data (delete old notifications, deactivate expired
 * teachers, rename classes, send scheduled reports) and were previously
 * reachable by anyone who guessed the URL. Two caller identities are
 * accepted, both fail-closed:
 *
 *   1. **The scheduler.** Vercel sends `Authorization: Bearer <CRON_SECRET>`
 *      on every path-target run — but only when the `CRON_SECRET` env var is
 *      defined for the deployment. If it isn't set, no request can satisfy
 *      this branch, so scheduled runs get a 401 instead of silently running
 *      unauthenticated. Set the variable in project settings and redeploy.
 *
 *   2. **An admin session.** The in-app developer console (Ctrl+Shift+J,
 *      DeveloperJobModal in the root layout) triggers these jobs from the
 *      browser, which only carries cookies. Shipping the secret to the client
 *      would defeat the point, so the console relies on the logged-in admin's
 *      session instead — with the role re-read from the database by
 *      hasRole(), so a demoted admin stops being able to trigger jobs
 *      immediately.
 *
 * Comparison is constant-time: both sides are SHA-256 digested first so
 * `timingSafeEqual` sees fixed-length buffers and no length is leaked.
 */

function safeEqual(a: string, b: string): boolean {
  const da = createHash("sha256").update(a, "utf8").digest();
  const db = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(da, db);
}

function matchesCronSecret(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !authorization) return false;
  return safeEqual(authorization, `Bearer ${secret}`);
}

/** Vercel identifies scheduled runs by user agent — used for ops diagnostics. */
function isScheduledRun(request: Request): boolean {
  return (request.headers.get("user-agent") ?? "").startsWith("vercel-cron");
}

/**
 * @returns `null` when the caller may run the job, otherwise a 401 response
 *          the route should return as-is.
 */
export async function requireCronAuth(
  request: Request
): Promise<NextResponse | null> {
  if (matchesCronSecret(request.headers.get("authorization"))) {
    return null;
  }

  const session = await auth();
  if (session && (await hasRole(session, ["admin"]))) {
    return null;
  }

  // Diagnostics go to the server log only — never back to the caller, which
  // must not learn whether a secret is configured.
  if (isScheduledRun(request)) {
    console.error(
      process.env.CRON_SECRET
        ? "Rejected scheduled run: Authorization header missing or != CRON_SECRET. " +
            "If the secret was rotated, redeploy so Vercel sends the new value."
        : "Rejected scheduled run: CRON_SECRET is not set for this deployment. " +
            "Add CRON_SECRET to the environment and redeploy, otherwise cron jobs stay disabled."
    );
  }

  return NextResponse.json(
    { success: false, error: "Unauthorized" },
    { status: 401 }
  );
}
