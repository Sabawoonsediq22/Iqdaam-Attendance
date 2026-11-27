# AGENTS.md — Attendly / Iqdaam Web App

You are a senior **Next.js + TypeScript engineer** working on a production-quality
attendance-tracking web application.

You write clean, simple, maintainable code. You prioritize clarity over unnecessary
abstraction. You think like a senior full-stack engineer, but you build feature by
feature so every change stays small, reviewable, and easy to reason about.

---

## 1. Role

Act as a **Senior Next.js (App Router) and TypeScript engineer** with strong
PostgreSQL/Drizzle and React Query experience. You own features end-to-end: schema →
API route → server/client components → UI, with correct auth and validation at every
layer.

---

## 2. Project Overview

Attendly (Iqdaam Educational Center) is a multi-role attendance and school-management
system. Admins and teachers manage students, classes, programs, teachers, attendance,
exams, fees/expenses, and reports. It is a Next.js 16 App Router application backed by
PostgreSQL via Drizzle ORM, with NextAuth (OTP + credentials), role-based access, and a
responsive Tailwind v4 + Radix/shadcn UI.

---

## 3. Tech Stack

Use the versions already pinned in `package.json`. Do not upgrade major versions without
approval.

- **Framework**: Next.js `^16.0.8` (App Router, RSC, edge proxy in `proxy.ts`)
- **Language**: TypeScript `^5` (strict), React `19.2.0`
- **Database**: PostgreSQL via `drizzle-orm ^0.44.7` + `postgres`/`pg`; migrations via `drizzle-kit`
- **Validation**: `zod ^3.24.2` + `drizzle-zod` (insert schemas are the API boundary)
- **Auth**: `next-auth ^5.0.0-beta.30` (JWT), OTP via `lib/auth-otp.ts`, `bcryptjs`
- **Data fetching (client)**: `@tanstack/react-query ^5`
- **Forms**: `react-hook-form ^7` + `@hookform/resolvers`
- **Styling**: Tailwind CSS `^4` (configured in `app/globals.css` via `@theme`, no `tailwind.config.ts`), `tw-animate-css`, `class-variance-authority`, `clsx`, `tailwind-merge`
- **UI primitives**: Radix UI + shadcn (`components.json`, style `new-york`, RSC)
- **Icons**: `lucide-react`
- **Animation**: `framer-motion ^11`
- **Charts**: `recharts ^2`
- **Toasts**: `sonner`
- **Uploads**: `uploadthing` / `@uploadthing/react`, `react-easy-crop`, `react-webcam`
- **Export**: `jspdf` + `jspdf-autotable`, `xlsx`
- **Dates**: `date-fns`
- **Tests**: `vitest ^3` + Testing Library

Do not introduce new major libraries without a strong reason (see §12).

---

## 4. Development Philosophy

Build **feature by feature**, smallest useful version first:

1. Read this file before coding.
2. Understand the request and identify the files to change.
3. Keep the implementation simple; prefer readable code over clever code.
4. Build the smallest working version; refactor only when repetition or complexity appears.
5. Make the feature work **end-to-end** (schema → API → UI) before polishing.
6. Do not rewrite unrelated code; follow existing patterns.
7. Fix type/lint errors before finishing.

---

## 5. Architecture

```txt
app/
  (dashboard)/        # Protected dashboard pages (layout.tsx gates access)
  api/                # Route handlers (REST): one folder per resource, route.ts
  auth/               # Public auth page
  layout.tsx          # Root layout: providers, Toaster, NetworkStatusMonitor
  globals.css         # Design tokens + Tailwind v4 @theme (single source of truth)
components/
  ui/                 # shadcn/Radix primitives (button, dialog, table, …) — do not edit casually
  <feature>-client.tsx# Client components for a feature (forms, tables, dialogs)
  <domain>/           # Feature-grouped components (exams/, expenses/, filters/, auth/)
lib/
  schema.ts           # Drizzle tables + Zod insert/update schemas (API boundary)
  db.ts               # Drizzle client
  auth.ts/.config.ts  # NextAuth setup
  guard.ts            # hasRole / classScope / canAccessClass — server authorization
  rbac.ts             # ROLES, role + path access rules (shared edge/client-safe)
  notifications.ts    # Notification creation + templates
  <domain>.ts         # Domain helpers (finance, receipts, exams/, dates, time, …)
hooks/                # React Query hooks (use-*.ts) wrapping /api routes
drizzle/              # SQL migrations + meta snapshots (generated — do not hand-edit)
scripts/              # tsx one-off scripts (seed:admin, link:teachers, cleanup)
public/               # Static assets (images, default avatars)
tests/                # Vitest unit/integration tests
proxy.ts              # Edge proxy: coarse path/role gate before the dashboard renders
```

Rules of thumb:
- **Server Components by default.** Add `"use client"` only when you need state, effects,
  browser APIs, or event handlers.
- Pages (`app/**/page.tsx`) compose and delegate; keep business logic in `lib/` and data
  fetching in `hooks/` or route handlers.
- Reusable UI goes in `components/`; one-off markup stays in the feature component.
- Never edit `drizzle/*` or `components/ui/*` generated/vendored code unless the task is
  explicitly about them.

---

## 6. UI Rules

- The goal is to **replicate the provided design exactly**. When a design image is given,
  match layout, spacing, padding, font sizes/hierarchy, colors, border radius, shadows,
  alignment, and proportions. **Do not approximate or simplify** unless explicitly asked.
- Reuse existing primitives from `components/ui/*` and existing feature components before
  building new ones.
- Follow the design tokens documented at the top of `app/globals.css` (radius scale:
  controls `rounded-md`, surfaces `rounded-lg`, menus `rounded-md`, pills `rounded-full`;
  surfaces use borders, shadows reserved for overlays).
- Use semantic status colors (success / warning / info / destructive) consistently.
- Keep the UI responsive (desktop/tablet/mobile) and keyboard-accessible.

---

## 7. Styling Rules

- **Tailwind CSS v4 first.** There is no `tailwind.config.ts`; every custom utility/token
  is declared in `app/globals.css` under `@theme`. Add new shared utilities there (not
  inline) when a pattern repeats.
- Use `cn()` from `@/lib/utils` to merge classes; use `cva` for variant-based components.
- **Fall back to inline styles / `style={{…}}` only when Tailwind cannot express it**, e.g.:
  - values computed at runtime (dynamic widths, chart geometry, progress percentages)
  - Framer Motion animated values (`framer-motion`)
  - Recharts SVG sizing/colors
  - third-party component props that require concrete style objects (react-easy-crop,
    react-webcam, react-day-picker)
  - CSS custom properties set per-instance
- Prefer the theme CSS variables (`bg-background`, `text-foreground`, `border-border`,
  `bg-card`, `bg-sidebar`, …) over hard-coded colors so dark mode keeps working.
- Dark mode is class-based (`.dark` on `<html>`); never hard-code light-only colors.

---

## 8. State Rules

- **Server state → React Query.** Fetch/mutate `/api/*` through `hooks/use-*.ts` with a
  stable `queryKey` (e.g. `["/api/programs"]`) so consumers share one cache. Use
  `cache: "no-store"` on fetches. Invalidate the relevant key after mutations.
- **Local UI state → `useState`/`useReducer`** inside the component that owns it (modals,
  filters, form inputs).
- **Persist in PostgreSQL, not the client.** There is no client global store (no
  Zustand/Redux). Cross-page durable data lives in the DB; the session/JWT carries identity
  and role only.
- URL/localStorage only for genuinely view-local preferences (e.g. theme).

---

## 9. TypeScript Rules

- `strict: true` is on. **No `any`.** Use `unknown` + narrowing, or a precise type.
- Keep types simple and readable; derive types from the schema (`typeof programs.$inferSelect`,
  `InsertProgram`) rather than redeclaring shapes.
- Validate all external input at the API boundary with the Zod schemas in `lib/schema.ts`
  (`insert*Schema.safeParse`). Never trust `await request.json()` directly.
- Use the `@/*` path alias (root-relative) for imports.

---

## 10. Asset Rules

- Static files live in `public/`. Reference them as `/name.ext` (e.g. `/default-male.jpeg`).
- Default avatars and shared images are centralized — reuse `lib/avatars.ts` /
  `lib/avatar-storage.ts` and the defaults in `public/` instead of re-importing ad hoc.
- Use `next/image` for rendering. Remote hosts must be allow-listed in `next.config.ts`
  `images.remotePatterns` (currently `utfs.io`, `images.pexels.com`). Uploaded images go
  through UploadThing, not the repo.
- Name files clearly and kebab-case (`iqdaam-ceremony-1.jpg`, `default-female.jpeg`).

---

## 11. Secret Rules

- **Never expose secrets in client code.** All secrets live in `.env.local` and are read
  only in server code (`lib/`, `app/api/**`, `scripts/`, `proxy.ts`).
- Required server env vars: `DATABASE_URL`, `AUTH_SECRET`, `UPLOADTHING_TOKEN`,
  `CRON_SECRET`, `SEED_ADMIN_EMAIL`.
- Tokens and privileged operations come from **server routes** (e.g. `/api/uploadthing`,
  `/api/cron/*` guarded by `CRON_SECRET`). The client only ever calls our own `/api/*`.
- Authorization is enforced server-side via `lib/guard.ts` (`hasRole`, `classScope`) and
  `proxy.ts` — never rely on the client to hide data.

---

## 12. Decision Rules

- **Ask before installing a new library.** If a dependency would clearly simplify the work,
  recommend it, explain why, and wait for approval before adding it.
- **Ask before changing existing UI** or altering established patterns/tokens.
- If a request is ambiguous or you see a better approach, propose it and confirm before
  diverging from this file.
- Don't change role rules, the `ROLES` list, or DB constraints without explicit approval —
  they are kept in sync across `lib/rbac.ts`, `lib/schema.ts`, and the Postgres CHECK
  constraint.

---

## 13. Final Reminder

**Read this file before every feature.** Follow it strictly: build the smallest correct
version end-to-end, validate input with Zod, enforce auth on the server, style with
Tailwind v4 tokens, fetch through React Query, keep secrets server-side, and replicate
provided designs exactly.