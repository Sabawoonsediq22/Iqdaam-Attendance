import Image from "next/image";
import { BarChart3, ShieldCheck, Users } from "lucide-react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

const highlights = [
  { icon: ShieldCheck, label: "Passwordless email sign in" },
  { icon: Users, label: "One portal for admins and teachers" },
  { icon: BarChart3, label: "Attendance insights at a glance" },
];

/**
 * Brand lockup used by the desktop panel and the compact mobile header.
 * The logo is decorative here — the visible name carries the meaning.
 */
function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <Image
        src="/iqdaam.jpg"
        alt=""
        width={compact ? 36 : 40}
        height={compact ? 36 : 40}
        className={cn(
          "shrink-0 rounded-lg object-cover ring-1 ring-border/60",
          compact ? "h-9 w-9" : "h-10 w-10"
        )}
      />
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold leading-tight">Iqdaam</p>
        <p className="truncate text-xs leading-tight text-muted-foreground">
          Attendance Portal
        </p>
      </div>
    </div>
  );
}

/**
 * Shared surface for every authentication step.
 *
 * Desktop: a two-panel card — brand story on the left, the active form on the
 * right. Tablet/mobile: a single, comfortably narrow card with the brand
 * lockup at the top. Every colour, radius and spacing value comes from the
 * existing design tokens.
 */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col bg-linear-to-br from-primary/10 via-background to-background">
      {/* Soft brand glow, matching the dashboard greeting hero */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-primary/10 blur-3xl" />
        <div className="absolute -bottom-32 -right-24 h-80 w-80 rounded-full bg-primary/10 blur-3xl" />
      </div>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-8 sm:px-6 sm:py-10">
        <Card className="grid w-full max-w-md overflow-hidden rounded-xl shadow-sm lg:max-w-5xl lg:grid-cols-[1.05fr_0.95fr]">
          {/* Brand panel — desktop only */}
          <aside className="relative hidden flex-col justify-between overflow-hidden border-r bg-linear-to-br from-primary/10 via-primary/5 to-transparent p-8 lg:flex xl:p-10">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-20 top-8 h-64 w-64 rounded-full bg-primary/10 blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-primary/5 blur-2xl"
            />

            <div className="relative z-10">
              <Brand />
            </div>

            <div className="relative z-10 mt-12 space-y-5">
              <h2 className="text-3xl font-bold leading-tight tracking-tight">
                Attendance,
                <br />
                simplified.
              </h2>
              <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
                A secure workspace for administrators and teachers to manage
                classes, track attendance, and stay in sync.
              </p>

              <ul className="space-y-3 pt-2">
                {highlights.map(({ icon: Icon, label }) => (
                  <li key={label} className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-card-border bg-card/70 text-primary">
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-sm font-medium text-foreground">
                      {label}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="relative z-10 mt-12 text-xs text-muted-foreground">
              Iqdaam Educational Center
            </p>
          </aside>

          {/* Active authentication step */}
          <section className="flex flex-col justify-center p-6 sm:p-8 lg:p-10">
            <div className="mb-8 lg:hidden">
              <Brand compact />
            </div>
            {children}
          </section>
        </Card>
      </main>

      <footer className="relative z-10 px-4 pb-6 text-center">
        <p className="text-xs text-muted-foreground">
          Student Attendance Tracking System
        </p>
      </footer>
    </div>
  );
}
