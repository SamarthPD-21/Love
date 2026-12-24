import { useEffect } from "react";
import { useInfiniteQuery, useQuery, type InfiniteData } from "@tanstack/react-query";
import api from "@/lib/api";
import { newId } from "@/lib/hugs";
import { queryClient } from "@/lib/queryClient";
import { getSocket } from "@/lib/socket";
import { useChatStore } from "@/stores/useChatStore";

export type Message = {
  _id: string; senderId: string; text: string; createdAt: string; seenAt: string | null; clientId?: string;
};
export type ChatPage = { linked: boolean; data: Message[]; next: string | null };

export const MAX_MESSAGE = 1000;
export const QUICK_CHEERS = ["Proud of you", "You've got this", "Take a break", "Miss you"];

const listKey = ["chat", "messages"] as const;
const unreadKey = ["chat", "unread"] as const;

/** Messages that have just arrived or been written, the only ones that animate in. */
export const fresh = new Set<string>();
export const keyOf = (m: { _id?: string; clientId?: string }) => m.clientId ?? m._id!;

/** Whether `a` is at or before `b` in the order the server keeps. */
const notAfter = (a: { createdAt: string; _id: string }, b: { createdAt: string; _id: string }) =>
  a.createdAt < b.createdAt || (a.createdAt === b.createdAt && a._id <= b._id);

export function useMessages() {
  return useInfiniteQuery({
    queryKey: listKey,
    queryFn: async ({ pageParam, signal }) =>
      (await api.get<ChatPage>("/messages", { params: pageParam ? { before: pageParam } : undefined, signal })).data,
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    staleTime: 30_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

export function useUnreadMessages(): number {
  return useQuery({
    queryKey: unreadKey,
    queryFn: async () => (await api.get<{ count: number }>("/messages/unread")).data.count,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: "always",
  }).data ?? 0;
}

/** Changes the pages already held; a fetch under way is dropped so it cannot undo the change. */
async function edit(change: (messages: Message[], page: number) => Message[]) {
  await queryClient.cancelQueries({ queryKey: listKey });
  const held = queryClient.getQueryData<InfiniteData<ChatPage>>(listKey);
  if (!held) return void queryClient.invalidateQueries({ queryKey: listKey });
  queryClient.setQueryData<InfiniteData<ChatPage>>(listKey, {
    ...held,
    pages: held.pages.map((page, i) => ({ ...page, data: change(page.data, i) })),
  });
}

function add(message: Message) {
  // The server's copy takes the place of the one waiting here, whichever arrives first.
  const done = () =>
    useChatStore.setState((s) => ({ outbox: s.outbox.filter((o) => o.clientId !== message.clientId) }));
  const placed = edit((messages, page) => {
    const others = messages.filter((m) => m._id !== message._id);
    if (page !== 0) return others;
    return [message, ...others].sort((a, b) => (notAfter(a, b) ? 1 : -1));
  });
  void placed.then(done);
}

// One at a time, so messages arrive in the order they were written.
let queue: Promise<unknown> = Promise.resolve();

function deliver(clientId: string, text: string): Promise<boolean> {
  const mark = (failed: boolean) =>
    useChatStore.setState((s) => ({ outbox: s.outbox.map((o) => (o.clientId === clientId ? { ...o, failed } : o)) }));
  mark(false);
  const sent = queue.then(async () => {
    // Signed out, or thrown away, while waiting.
    if (!useChatStore.getState().outbox.some((o) => o.clientId === clientId)) return false;
    try {
      const res = await api.post<{ data: Message }>("/messages", { text, clientId }, { timeout: 20_000 });
      add(res.data.data);
      return true;
    } catch {
      mark(true);
      return false;
    }
  });
  queue = sent;
  return sent;
}

/** Shows the message at once and sends it. Resolves to whether it got through. */
export function sendMessage(text: string): Promise<boolean> {
  const clientId = newId();
  fresh.add(clientId);
  useChatStore.setState((s) => ({
    outbox: [...s.outbox, { clientId, text: text.trim(), createdAt: new Date().toISOString(), failed: false }],
  }));
  return deliver(clientId, text.trim());
}

export const retryMessage = (clientId: string, text: string) => void deliver(clientId, text);
export const discardMessage = (clientId: string) =>
  useChatStore.setState((s) => ({ outbox: s.outbox.filter((o) => o.clientId !== clientId) }));

const remove = (id: string) => edit((messages) => messages.filter((m) => m._id !== id));

export async function deleteMessage(id: string) {
  await api.delete(`/messages/${id}`);
  await remove(id);
}

export async function markSeen(upTo: string) {
  const res = await api.post<{ count: number }>("/messages/seen", { upTo });
  queryClient.setQueryData(unreadKey, res.data.count);
  void queryClient.invalidateQueries({ queryKey: ["notifications"] });
}

/** Keeps the chat and its unread count current from anywhere in the app. Mount once. */
export function useChatLive() {
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const recount = () => void queryClient.invalidateQueries({ queryKey: unreadKey });
    const onNew = (message: Message) => {
      // Only a chat on screen animates it; one opened later shows it already in place.
      if (document.querySelector("[data-chat]")) fresh.add(keyOf(message));
      add(message);
      recount();
    };
    const onSeen = (p: { by: string; upTo: { _id: string; createdAt: string }; seenAt: string }) => {
      void edit((messages) =>
        messages.map((m) => (m.senderId !== p.by && !m.seenAt && notAfter(m, p.upTo) ? { ...m, seenAt: p.seenAt } : m)),
      );
      recount();
    };
    const onDeleted = (p: { _id: string }) => {
      void remove(p._id);
      recount();
    };
    // Anything sent while the connection was down is fetched on the way back.
    const onReconnect = () => void queryClient.invalidateQueries({ queryKey: ["chat"] });
    socket.on("chat_new", onNew);
    socket.on("chat_seen", onSeen);
    socket.on("chat_deleted", onDeleted);
    socket.io.on("reconnect", onReconnect);
    if (!socket.active) socket.connect();
    return () => {
      socket.off("chat_new", onNew);
      socket.off("chat_seen", onSeen);
      socket.off("chat_deleted", onDeleted);
      socket.io.off("reconnect", onReconnect);
    };
  }, []);
}
