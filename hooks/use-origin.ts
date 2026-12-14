"use client";

import { usePathname } from "next/navigation";

/**
 * "Where did I come from?" support for profile pages.
 *
 * Every link that opens a profile page appends `?from=<current location>`, so
 * the profile's back button can return to the page that actually opened it
 * (dashboard, attendance with its `?classId=`, a class card, …) instead of
 * always falling back to its list page. The value lives in the URL, so it
 * survives a refresh and works for a shared link.
 */

/** Human labels for the app's routes, used by the profile back buttons. */
const ORIGIN_LABELS: Record<string, string> = {
  "/": "Dashboard",
  "/dashboard": "Dashboard",
  "/students": "Students",
  "/staff": "Staff",
  "/teachers": "Teachers",
  "/classes": "Classes",
  "/attendance": "Attendance",
  "/exams": "Examinations",
  "/fees": "Fees",
  "/programs": "Programs",
  "/reports": "Reports",
  "/notifications": "Notifications",
  "/settings": "Settings",
  "/users": "Users",
};

/**
 * Query suffix (`?from=…`) to append to a profile link.
 *
 * @param search The current page's query string, when it matters — the
 * attendance page passes its `?classId=…` so returning restores the class.
 * Statically prerendered pages (the dashboard) must not call
 * `useSearchParams`, so they simply omit it.
 */
export function useOriginParam(search = ""): string {
  const pathname = usePathname();
  const origin = search ? `${pathname}?${search}` : pathname;
  return `?from=${encodeURIComponent(origin)}`;
}

/**
 * The recorded origin, but only when it is a plain internal path — a
 * hand-edited `?from=//evil.com` (or `https://…`, `/\evil.com`) never becomes
 * a back target, so the button can't be turned into an off-site link.
 */
function recordedOrigin(
  searchParams: { get(name: string): string | null }
): string | null {
  const from = searchParams.get("from");
  if (!from) return null;
  const isInternalPath =
    from.startsWith("/") && !from.startsWith("//") && !from.startsWith("/\\");
  return isInternalPath ? from : null;
}

/** Resolves the profile back target: the recorded origin, or `fallback`. */
export function resolveBackHref(
  searchParams: { get(name: string): string | null },
  fallback: string
): string {
  return recordedOrigin(searchParams) ?? fallback;
}

/**
 * Back-button caption for that target: "Back to Dashboard" when the user came
 * from the dashboard, the plain fallback caption for a direct visit (or a
 * rejected origin, so the caption always matches the target), and a generic
 * "Back" for an origin with no known label.
 */
export function backLabelFor(
  searchParams: { get(name: string): string | null },
  fallback: string
): string {
  const from = recordedOrigin(searchParams);
  if (!from) return fallback;
  const label = ORIGIN_LABELS[from.split("?")[0]];
  return label ? `Back to ${label}` : "Back";
}
