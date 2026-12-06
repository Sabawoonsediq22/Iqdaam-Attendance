import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { storage } from "@/lib/storage";
import {
  notificationBus,
  type NotificationBusEvent,
} from "@/lib/notification-events";

// SSE needs a long-lived Node connection, not a cached/edge response.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const POLL_INTERVAL_MS = 15_000;
const HEARTBEAT_INTERVAL_MS = 25_000;

/**
 * GET /api/notifications/stream
 *
 * Server-sent events for the signed-in user's unread count. The notification
 * service emits on the in-process bus for instant delivery; the interval is a
 * fallback for events written by another instance (or another process). The
 * client also keeps React Query's window-focus refetch, so a dropped stream
 * degrades to normal polling rather than stale data.
 */
export async function GET(request: NextRequest) {
  const session = await auth();

  if (!session?.user?.id) {
    return new Response("Unauthorized", { status: 401 });
  }

  const userId = session.user.id;
  const encoder = new TextEncoder();

  let closed = false;
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      let lastCount = -1;
      const pushCount = async () => {
        if (closed) return;
        try {
          const count = await storage.getUnreadNotificationsCountForUser(
            userId
          );
          if (count === lastCount) return;
          lastCount = count;
          send("unread", { count });
        } catch (error) {
          console.error("Notification stream count error:", error);
        }
      };

      const onNotification = (event: NotificationBusEvent) => {
        if (!event.userIds.includes(userId)) return;
        // Let the client refetch the list immediately; the count follows.
        send("notification", { at: Date.now() });
        void pushCount();
      };

      const poll = setInterval(() => {
        void pushCount();
      }, POLL_INTERVAL_MS);

      const heartbeat = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(": ping\n\n"));
      }, HEARTBEAT_INTERVAL_MS);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(poll);
        clearInterval(heartbeat);
        notificationBus.off("notifications-created", onNotification);
        request.signal.removeEventListener("abort", cleanup);
        try {
          controller.close();
        } catch {
          // The connection may already be gone; nothing to clean up.
        }
      };

      notificationBus.on("notifications-created", onNotification);
      request.signal.addEventListener("abort", cleanup);

      send("ready", { ok: true });
      await pushCount();
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
