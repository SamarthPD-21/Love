"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Bubble } from "@/components/chat/Bubble";
import { Composer } from "@/components/chat/Composer";
import { useChatBox } from "@/components/chat/useChatBox";
import { card, linkButton, meta } from "@/components/study/styles";
import { AsyncButton, LoadError, Loading } from "@/components/ui/States";
import { deleteMessage, discardMessage, keyOf, markSeen, retryMessage, useMessages } from "@/lib/chat";
import { getSocket } from "@/lib/socket";
import { errorText } from "@/lib/study";
import { useAuthStore } from "@/stores/useAuthStore";
import { useChatStore } from "@/stores/useChatStore";
import { useToastStore } from "@/stores/useToastStore";

const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit" });
const dayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const dayOf = (iso: string) => new Date(iso).toDateString();
function dayLabel(iso: string) {
  const now = new Date();
  if (dayOf(iso) === now.toDateString()) return "Today";
  now.setDate(now.getDate() - 1);
  return dayOf(iso) === now.toDateString() ? "Yesterday" : dayFormat.format(new Date(iso));
}
/** Messages from one person this close together share a time. */
const GROUP_MS = 5 * 60_000;

/** Tells the server the chat is on screen, so it sends no notification for it. */
function useChatOnScreen() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const socket = getSocket();
    const tell = () => {
      const shown = document.visibilityState === "visible";
      setVisible(shown);
      socket?.emit("chat_open", { open: shown });
    };
    tell();
    document.addEventListener("visibilitychange", tell);
    socket?.on("connect", tell);
    return () => {
      document.removeEventListener("visibilitychange", tell);
      socket?.off("connect", tell);
      socket?.emit("chat_open", { open: false });
    };
  }, []);
  return visible;
}

export default function ChatView() {
  const me = useAuthStore((s) => s.user?._id);
  const {
    data, error, isError, refetch, hasNextPage, fetchNextPage, isFetchingNextPage, isFetchNextPageError,
  } = useMessages();
  const outbox = useChatStore((s) => s.outbox);
  const showToast = useToastStore((s) => s.showToast);
  const visible = useChatOnScreen();
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  /** The bubble on screen that must stay put while older ones load above it. */
  const anchor = useRef<{ id: string; offset: number } | null>(null);
  const newestSeen = useRef<string | null>(null);
  /** When the newest message held was sent; null until they have loaded. */
  const newestAt = useRef<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  // Oldest first, as read.
  const messages = useMemo(() => (data?.pages.flatMap((p) => p.data) ?? []).slice().reverse(), [data]);
  const pending = outbox.filter((o) => !messages.some((m) => m.clientId === o.clientId));
  const linked = data?.pages[0]?.linked;
  const box = useChatBox(linked === true);
  useEffect(() => {
    window.dispatchEvent(new Event("chat-open"));
  }, []);

  const toBottom = () => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
    pinned.current = true;
    setAtBottom(true);
    setWaiting(null);
  };

  const newest = messages[messages.length - 1];
  const newestKey = pending.length ? pending[pending.length - 1].clientId : newest && keyOf(newest);
  useLayoutEffect(() => {
    const el = log.current;
    if (!el) return;
    const held = anchor.current;
    const bubble = held && el.querySelector<HTMLElement>(`[data-bubble="${held.id}"]`);
    if (held && bubble && !isFetchingNextPage) {
      el.scrollTop = bubble.offsetTop - held.offset;
      anchor.current = null;
    }
  }, [messages, isFetchingNextPage]);

  useLayoutEffect(() => {
    const before = newestSeen.current;
    newestSeen.current = newestKey ?? null;
    if (!newestKey || newestKey === before) return;
    const own = pending.length > 0 || newest?.senderId === me;
    // A delete also changes the newest one; only something later than before counts as new.
    const older = messages.slice(0, -1).some((m) => keyOf(m) === before);
    if (pinned.current || (own && older) || !before) toBottom();
  });

  // Watched apart from the above: a message of mine still waiting to be sent stays last.
  useLayoutEffect(() => {
    if (!data) return;
    const before = newestAt.current;
    newestAt.current = newest?.createdAt ?? "";
    if (before === null || pinned.current) return;
    const arrived = [...messages].reverse().find((m) => m.senderId !== me);
    if (arrived && arrived.createdAt > before) queueMicrotask(() => setWaiting(keyOf(arrived)));
  });

  // The box changes height as the composer grows or the keyboard opens.
  useEffect(() => {
    const el = log.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [linked]);

  const older = () => {
    const el = log.current;
    if (!el || !hasNextPage || isFetchingNextPage || el.scrollTop > 120) return;
    const first = el.querySelector<HTMLElement>("[data-bubble]");
    if (first) anchor.current = { id: first.dataset.bubble!, offset: first.offsetTop - el.scrollTop };
    void fetchNextPage();
  };
  // A live update drops a page that is on its way: ask again while the reader is still at the top.
  useEffect(() => {
    if (!isFetchNextPageError && !pinned.current) older();
  });

  const unseen = [...messages].reverse().find((m) => m.senderId !== me && !m.seenAt)?._id;
  useEffect(() => {
    if (unseen && visible && atBottom) void markSeen(unseen).catch(() => {});
  }, [unseen, visible, atBottom]);

  if (!data) {
    return isError ? (
      <LoadError message={errorText(error, "Couldn't load your messages.")} onRetry={() => void refetch()} />
    ) : (
      <Loading label="Loading your messages" shape="chat" count={5} className="flex min-h-[55dvh] flex-col justify-end gap-3 p-4" />
    );
  }
  if (!linked) {
    return (
      <div className={card}>
        <p className="text-base text-muted-foreground">Once your partner joins your home, you can chat here.</p>
      </div>
    );
  }

  const lastSeen = [...messages].reverse().find((m) => m.senderId === me && m.seenAt)?._id;
  const remove = async (id: string) => {
    if (!window.confirm("Delete this message for both of you?")) return;
    await deleteMessage(id).catch((e) => showToast(errorText(e, "Couldn't delete that message."), "error"));
  };
  const separator = (iso: string) => <p className={`${meta} py-2 text-center`}>{dayLabel(iso)}</p>;

  return (
    <div
      ref={box}
      data-chat
      className="-mb-4 flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card lg:mb-0"
    >
      <div className="relative min-h-0 flex-1">
        <div
          ref={log}
          role="log"
          aria-live="polite"
          aria-label="Messages"
          aria-busy={isFetchingNextPage}
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            pinned.current = bottom;
            setAtBottom(bottom);
            if (bottom) setWaiting(null);
            older();
          }}
          className="relative h-full overflow-y-auto overscroll-contain p-3 [overflow-anchor:none]"
        >
          {isFetchingNextPage && <Loading label="Loading earlier messages" shape="block" itemClassName="mx-auto h-5 w-32 rounded-full" />}
          {!messages.length && !pending.length && (
            <p className={`${meta} py-6 text-center`}>No messages yet. Say something kind.</p>
          )}
          {messages.map((m, i) => {
            const mine = m.senderId === me;
            const previous = messages[i - 1];
            const next = messages[i + 1];
            const lastOfGroup =
              !next ||
              next.senderId !== m.senderId ||
              dayOf(next.createdAt) !== dayOf(m.createdAt) ||
              Date.parse(next.createdAt) - Date.parse(m.createdAt) > GROUP_MS;
            return (
              <div key={keyOf(m)}>
                {(!previous || dayOf(previous.createdAt) !== dayOf(m.createdAt)) && separator(m.createdAt)}
                <div className={`flex flex-col ${mine ? "items-end" : "items-start"} ${lastOfGroup ? "mb-3" : "mb-1"}`}>
                  <Bubble
                    id={keyOf(m)}
                    mine={mine}
                    text={m.text}
                    onSelect={mine ? () => setSelected((s) => (s === m._id ? null : m._id)) : undefined}
                    open={selected === m._id}
                  />
                  {selected === m._id && (
                    <AsyncButton busyLabel="Deleting message" type="button" className={linkButton} onClick={() => remove(m._id)}>
                      Delete
                    </AsyncButton>
                  )}
                  {(lastOfGroup || m._id === lastSeen) && (
                    <p className={`${meta} mt-0.5 px-1`}>
                      {timeFormat.format(new Date(m.createdAt))}
                      {m._id === lastSeen && " · Seen"}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
          {pending.map((o) => (
            <div key={o.clientId} className="mb-1 flex flex-col items-end">
              <Bubble id={o.clientId} mine text={o.text} failed={o.failed} />
              {o.failed ? (
                <div className="flex items-center gap-1">
                  <span className="text-sm font-semibold text-foreground">Not sent</span>
                  <button type="button" className={linkButton} onClick={() => retryMessage(o.clientId, o.text)}>
                    Retry
                  </button>
                  <button type="button" className={linkButton} onClick={() => discardMessage(o.clientId)}>
                    Discard
                  </button>
                </div>
              ) : (
                <p className={`${meta} mt-0.5 px-1`}>Sending</p>
              )}
            </div>
          ))}
        </div>
        {waiting && !atBottom && (
          <button
            type="button"
            onClick={toBottom}
            className="absolute bottom-2 left-1/2 h-[44px] -translate-x-1/2 whitespace-nowrap rounded-full border border-border bg-card px-4 text-sm font-semibold text-primary shadow-md"
          >
            New message
          </button>
        )}
      </div>
      <Composer />
    </div>
  );
}
