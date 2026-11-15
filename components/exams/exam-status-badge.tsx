import { Badge } from "@/components/ui/badge";
import type { ExamStatus } from "@/lib/schema";
import { cn } from "@/lib/utils";

/**
 * The one approved way to render an exam status: a tonal Badge per state
 * (badge variant semantics, components/ui/badge.tsx).
 */
const STATUS_CONFIG: Record<
  ExamStatus,
  { label: string; variant: "secondary" | "info" | "warning" | "success" | "danger" }
> = {
  draft: { label: "Draft", variant: "secondary" },
  scheduled: { label: "Scheduled", variant: "info" },
  ongoing: { label: "Ongoing", variant: "warning" },
  completed: { label: "Completed", variant: "success" },
  cancelled: { label: "Cancelled", variant: "danger" },
};

export function ExamStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const config = STATUS_CONFIG[status as ExamStatus] ?? {
    label: status,
    variant: "secondary" as const,
  };

  return (
    <Badge variant={config.variant} className={cn(className)}>
      {config.label}
    </Badge>
  );
}
