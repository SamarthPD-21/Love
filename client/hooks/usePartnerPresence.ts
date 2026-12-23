"use client";

import { useEffect, useState } from "react";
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

export function usePartnerPresence(): boolean {
  const [isOnline, setIsOnline] = useState(false);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const handlePresence = (payload: unknown) => {
      if (!isPartnerPresencePayload(payload)) return;
      setIsOnline(payload.online);
    };

    const handleConnect = () => {
      socket.emit("presence_check");
    };

    const handleDisconnect = () => {
      setIsOnline(false);
    };

    socket.on("partner_presence", handlePresence);
    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);

    if (socket.connected) {
      socket.emit("presence_check");
    }

    return () => {
      socket.off("partner_presence", handlePresence);
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
    };
  }, []);

  return isOnline;
}
