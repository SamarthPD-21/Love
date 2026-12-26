import { io, Socket } from "socket.io-client";
import { findServer, onServerChange, socketUrl } from "@/lib/backend";

/** Sent by the server when it could not check the session, as opposed to refusing it. */
const SERVER_BUSY = "Service temporarily unavailable";
const RETRY_MS = 5000;

let socket: Socket | null = null;

/**
 * Get (or lazily create) the singleton socket. Authenticated with the JWT
 * from localStorage — the same token used by the REST client.
 * Safe to call on every render; it memoizes.
 */
export function getSocket(): Socket | null {
  if (typeof window === "undefined") return null;

  if (!socket) {
    const token = localStorage.getItem("home-token");
    if (!token) return null;

    localStorage.setItem("home-socket-url", socketUrl());

    socket = io(socketUrl(), {
      auth: { token },
      transports: ["polling", "websocket"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      autoConnect: true,
    });

    // socket.io never retries a refused handshake by itself, so retry when the refusal was temporary.
    const current = socket;
    current.on("connect_error", (error) => {
      // An active socket could not reach the server and keeps retrying; a refused one is not active.
      if (current.active) void findServer();
      if (error.message !== SERVER_BUSY) return;
      setTimeout(() => {
        if (socket === current && !current.connected) current.connect();
      }, RETRY_MS);
    });
  }

  return socket;
}

// Move the same socket to the server that took over, keeping everyone's listeners.
onServerChange(() => {
  if (!socket) return;
  localStorage.setItem("home-socket-url", socketUrl());
  (socket.io as unknown as { uri: string }).uri = socketUrl();
  socket.disconnect().connect();
});

/**
 * Re-create the socket after a login/token change so the new JWT is used.
 */
export function reconnectSocket(): Socket | null {
  disconnectSocket();
  return getSocket();
}

/**
 * Reconnect the existing socket with a new token, keeping everyone's listeners.
 */
export function refreshSocketToken(token: string): void {
  if (!socket) return;
  socket.auth = { token };
  socket.disconnect().connect();
}

/**
 * Tear down the socket (e.g. on logout).
 */
export function disconnectSocket(): void {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

/**
 * Subscribe to a single socket event with automatic cleanup on disconnect.
 * Returns an unsubscribe function.
 */
export function onNotification(
  handler: (notification: unknown) => void
): () => void {
  const s = getSocket();
  if (!s) return () => {};

  const listener = (payload: unknown) => handler(payload);
  s.on("notification", listener);

  // Connect only if nothing is trying to: a second attempt mid-handshake drops the connection.
  if (!s.active) s.connect();

  return () => {
    s.off("notification", listener);
  };
}
