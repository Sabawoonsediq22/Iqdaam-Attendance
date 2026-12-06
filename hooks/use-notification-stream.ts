"use client";

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Keeps the notification badge and feed live via the SSE endpoint.
 *
 * The stream sends an `unread` event whenever the count changes and a
 * `notification` event when a new row arrives for this user. On any event we
 * update the cached unread count and/or invalidate the feed, so every surface
 * (sidebar badge, top-bar bell, dashboard activity, notifications page) refreshes.
 *
 * If EventSource is unavailable or the connection keeps failing, we back off
 * and let the existing React Query polling refetch handle it.
 */
export function useNotificationStream(enabled: boolean) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (
      !enabled ||
      typeof window === "undefined" ||
      !("EventSource" in window)
    ) {
      return;
    }

    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let attempts = 0;

    const connect = () => {
      if (stopped) return;

      source = new EventSource("/api/notifications/stream");

      source.addEventListener("ready", () => {
        attempts = 0;
      });

      source.addEventListener("unread", (event) => {
        try {
          const data = JSON.parse((event as MessageEvent<string>).data) as {
            count?: unknown;
          };
          if (typeof data.count === "number") {
            queryClient.setQueryData(["/api/notifications/unread"], {
              count: data.count,
            });
          }
        } catch {
          // Ignore malformed frames; the polling fallback still runs.
        }
      });

      source.addEventListener("notification", () => {
        queryClient.invalidateQueries({ queryKey: ["/api/notifications"] });
        queryClient.invalidateQueries({
          queryKey: ["/api/notifications/unread"],
        });
      });

      source.onerror = () => {
        source?.close();
        source = null;
        if (stopped) return;

        attempts += 1;
        // 1s, 2s, 4s … capped at 30s. Polling covers the gap either way.
        const delay = Math.min(30_000, 1_000 * 2 ** Math.min(attempts, 5));
        retryTimer = setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      stopped = true;
      source?.close();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [enabled, queryClient]);
}
