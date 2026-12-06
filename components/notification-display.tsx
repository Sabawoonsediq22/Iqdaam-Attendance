import type { ReactNode } from "react";
import { format, formatDistanceToNow, isToday } from "date-fns";
import {
  AlertTriangle,
  Banknote,
  Bell,
  BookOpen,
  CheckCircle,
  ClipboardCheck,
  GraduationCap,
  Info,
  LibraryBig,
  UserCheck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Notification } from "@/lib/schema";
import { cn } from "@/lib/utils";

/**
 * Where a notification should take the user. Every entity with a detail page
 * keeps its id; list-only entities fall back to their list.
 */
export function notificationHref(notification: Notification): string {
  const { entityType, entityId } = notification;

  switch (entityType) {
    case "student":
      return entityId ? `/students/${entityId}` : "/students";
    case "class":
      return "/classes";
    case "attendance":
      return "/attendance";
    case "fee":
      return "/fees";
    case "expense":
      return "/expenses";
    case "exam":
      return entityId ? `/exams/${entityId}` : "/exams";
    case "user":
      return "/users";
    case "program":
      return "/programs";
    case "teacher":
      return entityId ? `/teachers/${entityId}` : "/staff";
    default:
      return "/notifications";
  }
}

const ICON_STYLES: Record<string, { Icon: LucideIcon; tone: string }> = {
  class: { Icon: BookOpen, tone: "text-primary" },
  student: { Icon: Users, tone: "text-info" },
  attendance: { Icon: UserCheck, tone: "text-info" },
  fee: { Icon: Banknote, tone: "text-success" },
  expense: { Icon: Wallet, tone: "text-warning" },
  exam: { Icon: ClipboardCheck, tone: "text-info" },
  user: { Icon: UserCheck, tone: "text-primary" },
  program: { Icon: LibraryBig, tone: "text-primary" },
  teacher: { Icon: GraduationCap, tone: "text-primary" },
  success: { Icon: CheckCircle, tone: "text-success" },
  warning: { Icon: AlertTriangle, tone: "text-warning" },
  error: { Icon: AlertTriangle, tone: "text-destructive" },
  info: { Icon: Info, tone: "text-muted-foreground" },
  bell: { Icon: Bell, tone: "text-muted-foreground" },
};

/** A consistent icon for every notification type. */
export function NotificationIcon({
  type,
  className,
}: {
  type: string;
  className?: string;
}) {
  const { Icon, tone } = ICON_STYLES[type] ?? ICON_STYLES.bell;
  return (
    <Icon className={cn("h-4 w-4 shrink-0", tone, className)} aria-hidden />
  );
}

/** Renders the `**bold**` markers used in notification templates. */
export function renderNotificationMessage(message: string): ReactNode {
  return message
    .split("**")
    .map((part, index) =>
      index % 2 === 1 ? <strong key={index}>{part}</strong> : part
    );
}

/** Compact timestamp: relative for today, short date for older rows. */
export function notificationTimeLabel(createdAt: string | Date): string {
  const date = createdAt instanceof Date ? createdAt : new Date(createdAt);
  return isToday(date)
    ? formatDistanceToNow(date, { addSuffix: true })
    : format(date, "MMM d");
}
