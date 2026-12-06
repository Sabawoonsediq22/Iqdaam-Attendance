/**
 * Notification categories and per-user category preferences.
 *
 * This module is intentionally dependency-free so it can be imported by the
 * Drizzle schema (for the JSONB column type/default), the server notification
 * service, the preferences API and the settings UI without pulling server-only
 * code into the client bundle.
 */

export const NOTIFICATION_CATEGORIES = [
  "attendance",
  "classes",
  "students",
  "fees",
  "expenses",
  "exams",
  "staff",
  "programs",
  "users",
  "reports",
  "system",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

/** A complete map: every category is explicitly on or off. */
export type NotificationCategoryPreferences = Record<
  NotificationCategory,
  boolean
>;

export const DEFAULT_NOTIFICATION_CATEGORIES: NotificationCategoryPreferences = {
  attendance: true,
  classes: true,
  students: true,
  fees: true,
  expenses: true,
  exams: true,
  staff: true,
  programs: true,
  users: true,
  reports: true,
  system: true,
};

export interface NotificationCategoryMeta {
  id: NotificationCategory;
  label: string;
  description: string;
}

/** Labels/copy for the preference center, in display order. */
export const NOTIFICATION_CATEGORY_META: NotificationCategoryMeta[] = [
  {
    id: "attendance",
    label: "Attendance",
    description: "Attendance recorded, updated or removed.",
  },
  {
    id: "classes",
    label: "Classes & enrollments",
    description: "Classes created, edited, deleted and student enrollments.",
  },
  {
    id: "students",
    label: "Students",
    description: "Student records, profile and enrollment changes.",
  },
  {
    id: "fees",
    label: "Fees & payments",
    description: "Fee records and recorded payments.",
  },
  {
    id: "expenses",
    label: "Expenses",
    description: "Expenses recorded, edited or cancelled.",
  },
  {
    id: "exams",
    label: "Examinations",
    description: "Exams, timetable sessions, status changes and results.",
  },
  {
    id: "staff",
    label: "Staff",
    description: "Teacher records and contract expiry.",
  },
  {
    id: "programs",
    label: "Programs",
    description: "Programs created, edited or deleted.",
  },
  {
    id: "users",
    label: "User accounts",
    description: "Sign-ups, approvals, role changes and account removal.",
  },
  {
    id: "reports",
    label: "Scheduled reports",
    description: "Report schedules created, paused, resumed or removed.",
  },
  {
    id: "system",
    label: "System",
    description: "Connection, sync and other system messages.",
  },
];

export function isNotificationCategory(
  value: unknown
): value is NotificationCategory {
  return (
    typeof value === "string" &&
    (NOTIFICATION_CATEGORIES as readonly string[]).includes(value)
  );
}

/**
 * Coerces whatever is stored in (or sent to) the JSONB column into a complete
 * map. Unknown keys are ignored and missing/disabled-by-default values are
 * treated as `true`, so a partial object can never silently mute a category.
 */
export function normalizeNotificationCategories(
  value: unknown
): NotificationCategoryPreferences {
  const source =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};

  const result = { ...DEFAULT_NOTIFICATION_CATEGORIES };
  for (const category of NOTIFICATION_CATEGORIES) {
    const stored = source[category];
    if (typeof stored === "boolean") result[category] = stored;
  }
  return result;
}

interface CategorySource {
  category?: NotificationCategory | null;
  type?: string | null;
  entityType?: string | null;
}

/**
 * The preference category for a notification event.
 *
 * `entityType` is the most precise signal, so it wins. `category` lets a
 * template override that (e.g. scheduled reports point at attendance records
 * for deep-linking but belong under "reports"). Plain status notifications
 * with no entity fall back to "system".
 */
export function notificationCategoryFor(
  event: CategorySource
): NotificationCategory {
  if (isNotificationCategory(event.category)) return event.category;

  switch (event.entityType) {
    case "attendance":
      return "attendance";
    case "class":
      return "classes";
    case "student":
      return "students";
    case "fee":
      return "fees";
    case "expense":
      return "expenses";
    case "exam":
      return "exams";
    case "teacher":
      return "staff";
    case "program":
      return "programs";
    case "user":
      return "users";
    default:
      break;
  }

  switch (event.type) {
    case "attendance":
      return "attendance";
    case "class":
      return "classes";
    case "student":
      return "students";
    case "fee":
      return "fees";
    case "expense":
      return "expenses";
    case "exam":
      return "exams";
    default:
      return "system";
  }
}
