import { db } from "./db";
import { notifications, userPreferences, users } from "./schema";
import { and, eq, gte, inArray, isNull } from "drizzle-orm";
import { sendNotificationEmail } from "./email";
import {
  normalizeNotificationCategories,
  notificationCategoryFor,
  type NotificationCategory,
} from "./notification-preferences";
import { publishNotificationsCreated } from "./notification-events";

export interface NotificationData {
  title: string;
  message: string;
  type:
    | "success"
    | "error"
    | "warning"
    | "info"
    | "class"
    | "student"
    | "attendance"
    | "fee"
    | "expense"
    | "exam";
  entityType?: "class" | "student" | "attendance" | "user" | "fee" | "program" | "teacher" | "expense" | "exam";
  entityId?: string;
  actorName?: string;
  action?: string;
  /**
   * Optional preference category override. Defaults to the category implied
   * by `entityType`/`type` (see lib/notification-preferences.ts).
   */
  category?: NotificationCategory;
}

/** Suppress the same actor repeating the same action on the same record. */
const DEDUPE_WINDOW_MS = 30 * 1000;

async function resolveRecipientIds(userIds?: string[]): Promise<string[]> {
  if (userIds && userIds.length > 0) {
    return [...new Set(userIds)];
  }

  // No explicit recipients keeps the historical behaviour: everyone.
  const allUsers = await db.select({ id: users.id }).from(users);
  return allUsers.map((user) => user.id);
}

/**
 * A retry/double-submit writes the same event twice. Entity-scoped events can
 * be safely collapsed for a short window; events without an entity id are
 * never deduped (two different pending users must both be reported).
 */
async function isRecentDuplicate(
  userId: string,
  data: NotificationData
): Promise<boolean> {
  if (!data.entityId) return false;

  const since = new Date(Date.now() - DEDUPE_WINDOW_MS);
  const rows = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.title, data.title),
        eq(notifications.type, data.type),
        gte(notifications.createdAt, since),
        data.entityType
          ? eq(notifications.entityType, data.entityType)
          : isNull(notifications.entityType),
        eq(notifications.entityId, data.entityId),
        data.action
          ? eq(notifications.action, data.action)
          : isNull(notifications.action)
      )
    )
    .limit(1);

  return rows.length > 0;
}

/**
 * Central notification service.
 *
 * One event fans out to the alert channels each recipient has enabled:
 *   - in-app  → the notifications table (bell, page, dashboard activity)
 *   - email   → Resend, best-effort and never blocking the DB write
 *
 * Recipients and preferences are loaded in two queries, not per user. The
 * category map decides whether the recipient wants this kind of event at all;
 * the two channel flags then decide how it is delivered.
 */
export const createNotification = async (
  data: NotificationData,
  userIds?: string[],
) => {
  try {
    const recipientIds = await resolveRecipientIds(userIds);
    if (recipientIds.length === 0) return 0;

    const [recipients, preferences] = await Promise.all([
      db
        .select({ id: users.id, email: users.email, name: users.name })
        .from(users)
        .where(inArray(users.id, recipientIds)),
      db
        .select()
        .from(userPreferences)
        .where(inArray(userPreferences.userId, recipientIds)),
    ]);

    const preferencesByUser = new Map(
      preferences.map((preference) => [preference.userId, preference])
    );
    const category = notificationCategoryFor(data);
    const createdFor: string[] = [];

    await Promise.all(
      recipients.map(async (user) => {
        const preference = preferencesByUser.get(user.id);

        // No row means "use defaults": in-app on, email off, all categories on.
        const categoryPreferences = normalizeNotificationCategories(
          preference?.notificationCategories
        );
        if (!categoryPreferences[category]) return;

        if (await isRecentDuplicate(user.id, data)) return;

        const pushEnabled = preference ? preference.pushNotifications : true;
        if (pushEnabled) {
          // Build the row explicitly so the template-only `category` field is
          // never passed to Drizzle as an unknown column.
          await db.insert(notifications).values({
            title: data.title,
            message: data.message,
            type: data.type,
            entityType: data.entityType,
            entityId: data.entityId,
            actorName: data.actorName,
            action: data.action,
            userId: user.id,
          });
          createdFor.push(user.id);
        }

        const emailEnabled = preference ? preference.emailUpdates : false;
        if (emailEnabled) {
          try {
            await sendNotificationEmail({
              email: user.email,
              title: data.title,
              message: data.message,
              type: data.type,
            });
          } catch (emailError) {
            // A failed email must never lose the in-app record or block others.
            console.error("Failed to send notification email:", emailError);
          }
        }
      })
    );

    publishNotificationsCreated(createdFor);
    return createdFor.length;
  } catch (error) {
    console.error("Failed to create notification:", error);
    return 0;
  }
};

// Predefined notification templates
export const notificationTemplates = {
  classAdded: (className: string, actorName: string) => ({
    title: "Class Added",
    message: `**${actorName}** created the class "${className}".`,
    type: "success" as const,
    entityType: "class" as const,
    actorName,
    action: "created",
  }),

  classUpdated: (className: string, actorName: string) => ({
    title: "Class Updated",
    message: `**${actorName}** updated the class "${className}".`,
    type: "info" as const,
    entityType: "class" as const,
    actorName,
    action: "updated",
  }),

  classDeleted: (className: string, actorName: string) => ({
    title: "Class Deleted",
    message: `**${actorName}** deleted the class "${className}".`,
    type: "warning" as const,
    entityType: "class" as const,
    actorName,
    action: "deleted",
  }),

  // Batch counterpart of `classDeleted`: a bulk delete is one activity row,
  // not one row per class, so the feed stays readable.
  classesDeleted: (count: number, actorName: string) => ({
    title: "Classes Deleted",
    message: `**${actorName}** deleted ${count} class${count === 1 ? "" : "es"}.`,
    type: "warning" as const,
    entityType: "class" as const,
    actorName,
    action: "deleted",
  }),

  classUpgraded: (
    fromClassName: string,
    toClassName: string,
    actorName: string,
  ) => ({
    title: "Class Upgraded",
    message: `**${actorName}** promoted students from "${fromClassName}" to "${toClassName}".`,
    type: "success" as const,
    entityType: "class" as const,
    actorName,
    action: "upgraded",
  }),

  programAdded: (programName: string, actorName: string) => ({
    title: "Program Added",
    message: `**${actorName}** created the program "${programName}".`,
    type: "success" as const,
    entityType: "program" as const,
    actorName,
    action: "created",
  }),

  programUpdated: (programName: string, actorName: string) => ({
    title: "Program Updated",
    message: `**${actorName}** updated the program "${programName}".`,
    type: "info" as const,
    entityType: "program" as const,
    actorName,
    action: "updated",
  }),

  programDeleted: (programName: string, actorName: string) => ({
    title: "Program Deleted",
    message: `**${actorName}** deleted the program "${programName}".`,
    type: "warning" as const,
    entityType: "program" as const,
    actorName,
    action: "deleted",
  }),

  teacherAdded: (teacherName: string, actorName: string) => ({
    title: "Teacher Added",
    message: `**${actorName}** registered the teacher "${teacherName}".`,
    type: "success" as const,
    entityType: "teacher" as const,
    actorName,
    action: "created",
  }),

  teacherUpdated: (teacherName: string, actorName: string) => ({
    title: "Teacher Updated",
    message: `**${actorName}** updated the teacher "${teacherName}".`,
    type: "info" as const,
    entityType: "teacher" as const,
    actorName,
    action: "updated",
  }),

  teacherDeleted: (teacherName: string, actorName: string) => ({
    title: "Teacher Deleted",
    message: `**${actorName}** deleted the teacher "${teacherName}".`,
    type: "warning" as const,
    entityType: "teacher" as const,
    actorName,
    action: "deleted",
  }),

  // Fired by the contract-expiry sweep (no actor — the system did it).
  teacherContractExpired: (teacherName: string) => ({
    title: "Teacher Deactivated",
    message: `Contract for **${teacherName}** has expired — the teacher was deactivated automatically.`,
    type: "warning" as const,
    entityType: "teacher" as const,
    action: "deactivated",
  }),

  studentAdded: (
    studentName: string,
    className: string,
    actorName: string,
  ) => ({
    title: "Student Added",
    message: `**${actorName}** added ${studentName} to class "${className}".`,
    type: "success" as const,
    entityType: "student" as const,
    actorName,
    action: "added",
  }),

  studentDeleted: (studentName: string, actorName: string) => ({
    title: "Student Deleted",
    message: `**${actorName}** deleted ${studentName} from the attendance.`,
    type: "warning" as const,
    entityType: "student" as const,
    actorName,
    action: "deleted",
  }),

  attendanceTaken: (className: string, date: string, actorName: string) => ({
    title: "Attendance Taken",
    message: `**${actorName}** recorded attendance for class "${className}" on ${date}.`,
    type: "success" as const,
    entityType: "attendance" as const,
    actorName,
    action: "recorded",
  }),

  attendanceUpdated: (className: string, date: string, actorName: string) => ({
    title: "Attendance Updated",
    message: `**${actorName}** updated attendance records for class "${className}" on ${date}.`,
    type: "info" as const,
    entityType: "attendance" as const,
    actorName,
    action: "updated",
  }),

  userPendingApproval: (userName: string, userEmail: string) => ({
    title: "User Approval",
    message: `${userName} (${userEmail}) has registered and is waiting for approval.`,
    type: "warning" as const,
    entityType: "user" as const,
    action: "pending",
  }),

  userApproved: (userName: string, actorName: string) => ({
    title: "User Approved",
    message: `**${actorName}** approved ${userName} as a new user.`,
    type: "success" as const,
    entityType: "user" as const,
    actorName,
    action: "approved",
  }),

  userRejected: (userName: string, actorName: string) => ({
    title: "User Rejected",
    message: `**${actorName}** rejected ${userName}'s registration.`,
    type: "warning" as const,
    entityType: "user" as const,
    actorName,
    action: "rejected",
  }),

  userDeleted: (userName: string, actorName: string) => ({
    title: "User Deleted",
    message:
      userName === actorName
        ? `**${actorName}** deleted his/her account.`
        : `**${actorName}** deleted ${userName} from the system.`,
    type: "warning" as const,
    entityType: "user" as const,
    actorName,
    action: "deleted",
  }),

  userCreated: (userName: string, userEmail: string, role: string, actorName: string) => ({
    title: "User Created",
    message: `**${actorName}** created a new ${role} account for ${userName} (${userEmail}).`,
    type: "success" as const,
    entityType: "user" as const,
    actorName,
    action: "created",
  }),

  // Both directions of a role change (promotion and demotion) — written
  // server-side by PATCH /api/users/[id] next to the role_audit_logs row.
  roleChanged: (
    userName: string,
    fromRole: string,
    toRole: string,
    actorName: string,
  ) => ({
    title: "User Role Changed",
    message: `**${actorName}** changed ${userName}'s role from ${fromRole} to ${toRole}.`,
    type: "info" as const,
    entityType: "user" as const,
    actorName,
    action: "updated",
  }),

  studentEnrolled: (
    studentName: string,
    className: string,
    actorName: string,
  ) => ({
    title: "Student Enrolled",
    message: `**${actorName}** enrolled ${studentName} in "${className}".`,
    type: "success" as const,
    entityType: "student" as const,
    actorName,
    action: "enrolled",
  }),

  // Batch counterpart of `studentEnrolled`: one notification for a whole
  // enrollment run instead of one row per student, so enrolling a cohort
  // never floods the feed. Points at the class, which is what changed.
  studentsEnrolled: (
    count: number,
    className: string,
    actorName: string,
  ) => ({
    title: "Students Enrolled",
    message: `**${actorName}** enrolled ${count} student${count === 1 ? "" : "s"} in "${className}".`,
    type: "success" as const,
    entityType: "class" as const,
    actorName,
    action: "enrolled",
  }),

  studentUnenrolled: (
    studentName: string,
    className: string,
    actorName: string,
  ) => ({
    title: "Student Unenrolled",
    message: `**${actorName}** removed ${studentName} from "${className}".`,
    type: "warning" as const,
    entityType: "student" as const,
    actorName,
    action: "unenrolled",
  }),

  userUpgradedToAdmin: (userName: string, actorName: string) => ({
    title: "User Upgraded to Admin",
    message: `**${actorName}** upgraded ${userName} to admin.`,
    type: "success" as const,
    entityType: "user" as const,
    actorName,
    action: "upgraded",
  }),

  syncCompleted: (itemsSynced: number) => ({
    title: "Sync Completed",
    message: `Successfully synced ${itemsSynced} items when connection was restored.`,
    type: "success" as const,
    category: "system" as const,
  }),

  offlineMode: () => ({
    title: "Offline Mode",
    message:
      "You are currently working offline. Changes will be synced when connection is restored.",
    type: "warning" as const,
    category: "system" as const,
  }),

  onlineRestored: () => ({
    title: "Connection Restored",
    message:
      "Internet connection has been restored. Syncing pending changes...",
    type: "success" as const,
    category: "system" as const,
  }),

  scheduledReportCreated: (email: string, type: string, actorName: string) => ({
    title: "Scheduled Report Created",
    message: `**${actorName}** scheduled a ${type} report to be sent to ${email}.`,
    type: "success" as const,
    entityType: "attendance" as const,
    category: "reports" as const,
    actorName,
    action: "scheduled",
  }),

  scheduledReportStopped: (email: string, type: string, actorName: string) => ({
    title: "Scheduled Report Stopped",
    message: `**${actorName}** stopped the ${type} report scheduled for ${email}.`,
    type: "warning" as const,
    entityType: "attendance" as const,
    category: "reports" as const,
    actorName,
    action: "stopped",
  }),

  scheduledReportResumed: (email: string, type: string, actorName: string) => ({
    title: "Scheduled Report Resumed",
    message: `**${actorName}** resumed the ${type} report scheduled for ${email}.`,
    type: "success" as const,
    entityType: "attendance" as const,
    category: "reports" as const,
    actorName,
    action: "resumed",
  }),

  scheduledReportRemoved: (email: string, type: string, actorName: string) => ({
    title: "Scheduled Report Removed",
    message: `**${actorName}** removed the ${type} report scheduled for ${email}.`,
    type: "warning" as const,
    entityType: "attendance" as const,
    category: "reports" as const,
    actorName,
    action: "removed",
  }),

  scheduledReportFailed: (email: string, type: string, error: string) => ({
    title: "Scheduled Report Failed",
    message: `Failed to send ${type} report to ${email}. Error: ${error}`,
    type: "error" as const,
    entityType: "attendance" as const,
    category: "reports" as const,
    action: "failed",
  }),

  feeAdded: (studentName: string, className: string, amount: string, actorName: string) => ({
    title: "Fee Added",
    message: `**${actorName}** added a fee of ${amount}؋ for student **${studentName}** in class **${className}**.`,
    type: "fee" as const,
    entityType: "fee" as const,
    actorName,
    action: "added",
  }),

  feeUpdated: (studentName: string, className: string, actorName: string) => ({
    title: "Fee Updated",
    message: `**${actorName}** updated fee information for student **${studentName}** in class **${className}**.`,
    type: "fee" as const,
    entityType: "fee" as const,
    actorName,
    action: "updated",
  }),

  feePaid: (studentName: string, className: string, amount: string, actorName: string) => ({
    title: "Fee Payment",
    message: `**${actorName}** recorded a payment of ${amount}؋ for student **${studentName}** in class **${className}**.`,
    type: "success" as const,
    entityType: "fee" as const,
    actorName,
    action: "paid",
  }),

  expenseRecorded: (title: string, amount: string, actorName: string) => ({
    title: "Expense Recorded",
    message: `**${actorName}** recorded an expense of ${amount}؋ — ${title}.`,
    type: "expense" as const,
    entityType: "expense" as const,
    actorName,
    action: "recorded",
  }),

  expenseUpdated: (title: string, actorName: string) => ({
    title: "Expense Updated",
    message: `**${actorName}** updated the expense record "${title}".`,
    type: "expense" as const,
    entityType: "expense" as const,
    actorName,
    action: "updated",
  }),

  expenseCancelled: (title: string, reason: string, actorName: string) => ({
    title: "Expense Cancelled",
    message: `**${actorName}** cancelled the expense "${title}". Reason: ${reason}.`,
    type: "warning" as const,
    entityType: "expense" as const,
    actorName,
    action: "cancelled",
  }),

  // ── Examination management ───────────────────────────────────────────────
  // entityType/entityId point at the exam so the future Expo student app can
  // deep-link a push notification straight to an exam screen (plan §14.1).
  examCreated: (examTitle: string, actorName: string) => ({
    title: "Exam Created",
    message: `**${actorName}** created the exam "${examTitle}".`,
    type: "exam" as const,
    entityType: "exam" as const,
    actorName,
    action: "created",
  }),

  examUpdated: (examTitle: string, actorName: string) => ({
    title: "Exam Updated",
    message: `**${actorName}** updated the exam "${examTitle}".`,
    type: "info" as const,
    entityType: "exam" as const,
    actorName,
    action: "updated",
  }),

  examCancelled: (examTitle: string, reason: string, actorName: string) => ({
    title: "Exam Cancelled",
    message: `**${actorName}** cancelled the exam "${examTitle}". Reason: ${reason}.`,
    type: "warning" as const,
    entityType: "exam" as const,
    actorName,
    action: "cancelled",
  }),

  examScheduled: (examTitle: string, sessionCount: number, actorName: string) => ({
    title: "Exam Scheduled",
    message: `**${actorName}** scheduled "${examTitle}" — ${sessionCount} session${sessionCount === 1 ? "" : "s"} placed on the timetable.`,
    type: "info" as const,
    entityType: "exam" as const,
    actorName,
    action: "scheduled",
  }),

  examStatusChanged: (
    examTitle: string,
    nextStatus: string,
    actorName: string
  ) => ({
    title: "Exam Status Changed",
    message: `**${actorName}** moved "${examTitle}" to ${
      nextStatus.charAt(0).toUpperCase() + nextStatus.slice(1)
    }.`,
    type: "info" as const,
    entityType: "exam" as const,
    actorName,
    action: "updated",
  }),

  examResultsPublished: (examTitle: string, actorName: string) => ({
    title: "Exam Results Published",
    message: `Results for "${examTitle}" have been published by **${actorName}**.`,
    type: "info" as const,
    entityType: "exam" as const,
    actorName,
    action: "published",
  }),
};
