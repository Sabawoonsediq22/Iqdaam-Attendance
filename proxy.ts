import NextAuth from "next-auth";
import type { Session } from "next-auth";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth.config";
import { canAccessPath, isPublicPath, sessionRole } from "@/lib/rbac";

// The request handed to the proxy handler: Next's request plus the session
// NextAuth attaches (mirrors next-auth's own NextAuthRequest type, which this
// project's type resolution can't re-export).
type ProxyRequest = NextRequest & { auth: Session | null };

// Edge-safe: authConfig contains no database/bcrypt imports, so this bundles
// for the edge runtime. (The cast mirrors lib/auth.ts — next-auth's beta
// typings reject the shared config object as written there.)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { auth } = (NextAuth as any)(authConfig);

/**
 * Server-side route protection for page requests — the counterpart to the
 * API guards in lib/guard.ts.
 *
 * This proxy runs before the layout on every page request and enforces rules:
 *   1. public paths (auth, pending-approval, landing) always pass;
 *   2. no session            -> /auth;
 *   3. pending verification  -> /auth (user needs to verify OTP);
 *   4. disabled account      -> /auth;
 *   5. unknown/invalid role  -> /auth;
 *   6. teacher outside /attendance or /settings -> /attendance.
 *
 * API routes are intentionally not matched: they authorize themselves
 * through lib/guard.ts (fresh database-backed role checks) and must return
 * JSON errors rather than HTML redirects.
 */
export default auth((req: ProxyRequest) => {
  const { nextUrl } = req;
  const pathname = nextUrl.pathname;

  if (isPublicPath(pathname)) return;

  const session = req.auth;
  if (!session) {
    const url = nextUrl.clone();
    url.pathname = "/auth";
    url.search = "";
    return NextResponse.redirect(url);
  }

  const userStatus = (session.user as { status?: string }).status ?? "active";
  
  // Redirect to auth if pending verification or disabled
  if (userStatus === "pending_verification" || userStatus === "disabled") {
    const url = nextUrl.clone();
    url.pathname = "/auth";
    url.search = "";
    return NextResponse.redirect(url);
  }

  const role = sessionRole(session);
  if (!role) {
    // Signed in but the token carries no usable role (corrupt/legacy claim):
    // fail closed rather than guessing.
    const url = nextUrl.clone();
    url.pathname = "/auth";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (!canAccessPath(role, pathname)) {
    const url = nextUrl.clone();
    url.pathname = "/attendance";
    url.search = "";
    return NextResponse.redirect(url);
  }
});

export const config = {
  // Page requests only — exclude API routes, Next internals and files.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};