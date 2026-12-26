"use client";

import { useSyncExternalStore } from "react";
import { getSocket } from "@/lib/socket";

type PartnerPresencePayload = {
  online: boolean;
};

function isPartnerPresencePayload(payload: unknown): payload is PartnerPresencePayload {
  return (
    typeof payload === "object" &&
    payload !== null &&
    "online" in payload &&
    typeof (payload as { online?: unknown }).online === "boolean"
  );
}

// One listener and one question to the server, however many places show the dot.
let online = false;
let stop: (() => void) | null = null;
const watchers = new Set<() => void>();

function show(next: boolean) {
  online = next;
  watchers.forEach((watcher) => watcher());
}

function listen() {
  const socket = getSocket();
  if (!socket) return null;

  const handlePresence = (payload: unknown) => {
    if (isPartnerPresencePayload(payload)) show(payload.online);
  };
  const handleConnect = () => {
    socket.emit("presence_check");
  };
  const handleDisconnect = () => show(false);

  socket.on("partner_presence", handlePresence);
  socket.on("connect", handleConnect);
  socket.on("disconnect", handleDisconnect);
  if (socket.connected) socket.emit("presence_check");

  return () => {
    socket.off("partner_presence", handlePresence);
    socket.off("connect", handleConnect);
    socket.off("disconnect", handleDisconnect);
  };
}

function subscribe(watcher: () => void) {
  watchers.add(watcher);
  stop ??= listen();
  return () => {
    watchers.delete(watcher);
    if (watchers.size) return;
    stop?.();
    stop = null;
    online = false;
  };
}

export function usePartnerPresence(): boolean {
  return useSyncExternalStore(subscribe, () => online, () => false);
}
