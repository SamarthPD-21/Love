"use client";

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import api from "@/lib/api";
import { onNotification } from "@/lib/socket";
import { useSoundEffects } from "@/hooks/useSoundEffects";
import { useToastStore } from "@/stores/useToastStore";
import { useCelebrationStore } from "@/stores/useCelebrationStore";
import type { Query } from "@tanstack/react-query";
import type { AppNotification } from "@/types";

// ── Queries & Mutations ────────────────────────────────────

function isNotificationListQuery(query: Query): boolean {
  const key = query.queryKey;
  return (
    Array.isArray(key) &&
    key.length === 2 &&
    key[0] === "notifications" &&
    typeof key[1] === "number"
  );
}

function collectUnreadIds(
  notifications: AppNotification[] | undefined,
  ids: string[],
  unreadIds: Set<string>
): void {
  if (!notifications) return;
  const idSet = new Set(ids);
  for (const notification of notifications) {
    if (idSet.has(notification._id) && !notification.isRead) {
      unreadIds.add(notification._id);
    }
  }
}

export function useUnreadCount() {
  return useQuery({
    queryKey: ["notifications", "unread"],
    queryFn: async () => {
      const res = await api.get("/notifications/unread-count");
      return (res.data as { success: boolean; count: number }).count;
    },
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function useNotifications(limit = 30, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["notifications", limit],
    queryFn: async () => {
      const res = await api.get(`/notifications?limit=${limit}`);
      return (res.data as { success: boolean; data: AppNotification[] }).data;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function useMarkAllRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      await api.patch("/notifications/read");
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["notifications"] });
      const previousQueries = queryClient.getQueriesData({ queryKey: ["notifications"] });

      queryClient.setQueryData<number>(["notifications", "unread"], (old) =>
        old === undefined ? undefined : 0
      );
      queryClient.setQueriesData<AppNotification[]>(
        { predicate: isNotificationListQuery },
        (old) => old?.map((notification) => ({ ...notification, isRead: true }))
      );

      return { previousQueries };
    },
    onError: (_err, _variables, context) => {
      if (context?.previousQueries) {
        context.previousQueries.forEach(([queryKey, queryData]) => {
          queryClient.setQueryData(queryKey, queryData);
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useMarkOneRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.patch(`/notifications/${id}/read`);
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["notifications"] });
      const previousQueries = queryClient.getQueriesData({ queryKey: ["notifications"] });
      const ids = id.split(",").filter(Boolean);

      const cachedLists = queryClient.getQueriesData<AppNotification[]>({
        predicate: isNotificationListQuery,
      });
      const unreadIds = new Set<string>();
      for (const [, notifications] of cachedLists) {
        collectUnreadIds(notifications, ids, unreadIds);
      }

      queryClient.setQueryData<number | undefined>(["notifications", "unread"], (old) => {
        if (old === undefined) return undefined;
        return Math.max(0, old - unreadIds.size);
      });
      queryClient.setQueriesData<AppNotification[]>(
        { predicate: isNotificationListQuery },
        (old) => {
          if (!old) return old;
          const idSet = new Set(ids);
          return old.map((notification) =>
            idSet.has(notification._id) ? { ...notification, isRead: true } : notification
          );
        }
      );

      return { previousQueries };
    },
    onError: (_err, _variables, context) => {
      if (context?.previousQueries) {
        context.previousQueries.forEach(([queryKey, queryData]) => {
          queryClient.setQueryData(queryKey, queryData);
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useDismissNotification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/notifications/${id}`);
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["notifications"] });
      const previousQueries = queryClient.getQueriesData({ queryKey: ["notifications"] });

      const cachedLists = queryClient.getQueriesData<AppNotification[]>({
        predicate: isNotificationListQuery,
      });
      const wasUnread = cachedLists.some(([, notifications]) => {
        const found = notifications?.find((notification) => notification._id === id);
        return Boolean(found && !found.isRead);
      });

      queryClient.setQueriesData<AppNotification[]>(
        { predicate: isNotificationListQuery },
        (old) => old?.filter((notification) => notification._id !== id)
      );

      if (wasUnread) {
        queryClient.setQueryData<number | undefined>(["notifications", "unread"], (old) => {
          if (old === undefined) return undefined;
          return Math.max(0, old - 1);
        });
      }

      return { previousQueries };
    },
    onError: (_err, _variables, context) => {
      if (context?.previousQueries) {
        context.previousQueries.forEach(([queryKey, queryData]) => {
          queryClient.setQueryData(queryKey, queryData);
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

// ── Live Socket Listener ────────────────────────────────────

/**
 * Hook that subscribes to real-time notification pushes via socket.io.
 * Mount this ONCE at the AppShell level so it lives for the whole session.
 *
 * On each incoming notification it:
 *  1. Invalidates unread-count + list queries.
 *  2. Plays the "notification" sound effect.
 *  3. Shows a celebratory toast with the notification title & emoji.
 *  4. Triggers confetti for "big" notification types (hug, milestone, etc).
 */
export function useLiveNotifications() {
  const queryClient = useQueryClient();
  const { playSound } = useSoundEffects();
  const showToast = useToastStore((s) => s.showToast);
  const celebrate = useCelebrationStore((s) => s.celebrate);
  const lastCountRef = useRef<number | null>(null);

  // Watch unread count and trigger a celebratory burst when it increases.
  const { data: count } = useUnreadCount();
  useEffect(() => {
    if (count === undefined) return;
    if (lastCountRef.current !== null && count > lastCountRef.current) {
      // Count went up — a new unread notification arrived.
      playSound("notification");
    }
    lastCountRef.current = count;
  }, [count, playSound]);

  // Subscribe to socket pushes.
  useEffect(() => {
    const unsubscribe = onNotification((payload: unknown) => {
      const notif = payload as AppNotification & { isCelebration?: boolean };

      // Refresh queries
      queryClient.invalidateQueries({ queryKey: ["notifications"] });

      // Sound
      playSound("notification");

      // Hugs and messages get a quiet toast, never a burst over what you are doing.
      if (notif.type === "hug_sent" || notif.type === "cheer_received") {
        showToast(notif.title, "hug");
        return;
      }

      // Toast
      showToast(notif.title, "celebration", notif.emoji);

      // Confetti for big events
      if (notif.isCelebration) {
        celebrate("big", notif.emoji);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [queryClient, playSound, showToast, celebrate]);
}
