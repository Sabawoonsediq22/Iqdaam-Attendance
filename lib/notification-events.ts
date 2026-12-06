import { EventEmitter } from "node:events";

/**
 * In-process fan-out for the SSE notification stream.
 *
 * The notification service emits after it writes a row; the stream route for
 * each connected user listens and pushes an update immediately. A global
 * singleton is used because Next can evaluate a module more than once (e.g.
 * the service and the stream route), and `globalThis` keeps it shared.
 *
 * This is deliberately best-effort: multi-instance deployments cannot see
 * another instance's events, so the stream also polls the database on an
 * interval. One instance is the common case here and either path is enough.
 */
export interface NotificationBusEvent {
  /** Recipients that received at least one new in-app notification. */
  userIds: string[];
}

const globalForNotifications = globalThis as unknown as {
  __attendlyNotificationBus?: EventEmitter;
};

export const notificationBus =
  globalForNotifications.__attendlyNotificationBus ?? new EventEmitter();

// Every connected tab adds a listener; don't warn when many admins are online.
notificationBus.setMaxListeners(0);
globalForNotifications.__attendlyNotificationBus = notificationBus;

export function publishNotificationsCreated(userIds: string[]): void {
  if (userIds.length === 0) return;
  notificationBus.emit("notifications-created", { userIds } satisfies NotificationBusEvent);
}
