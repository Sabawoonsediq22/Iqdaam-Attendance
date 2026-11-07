import type { ComponentType, ReactNode } from "react";

/**
 * One labelled fact in a profile's info card: icon tile + label + value.
 * Shared by the teacher and student profile pages so both read identically.
 */
export function DetailRow({
  icon: Icon,
  label,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <div className="truncate text-sm">{children}</div>
      </div>
    </div>
  );
}

export default DetailRow;
