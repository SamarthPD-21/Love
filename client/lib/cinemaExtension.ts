import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Socket } from "socket.io-client";

/**
 * The page's side of the Love Cinema Sync extension. The extension has no account of its own:
 * the page relays between it and the signed-in socket with window messages. Version 1.x, which
 * has its own socket, is still recognised by the attribute it puts on <body>; nothing is relayed for it.
 */

export interface DetectedControlItem {
  label: string;
  active: boolean;
  index: number;
}

export interface DetectedControls {
  servers: DetectedControlItem[];
  languages: DetectedControlItem[];
  episodes: DetectedControlItem[];
  quality: DetectedControlItem[];
}

/** What the extension needs from the Cinema session. Times are on the server's clock. */
interface Snapshot {
  watchLink?: string;
  activeServer?: string;
  episode?: string;
  /** When the showing was last started over: a new source, film or episode. */
  resetAt?: number;
  /** Where the embedded film was last heard to be. */
  film?: { status: "playing" | "paused"; currentTime: number; at: number; length?: number } | null;
}

type Command =
  | { type: "click"; category: keyof DetectedControls; index: number }
  | { type: "aspect"; mode: "contain" | "cover" | "fill" }
  | { type: "rescan" }
  // Space and tab switching, for an embedded player (2.x only).
  | { type: "toggle" }
  | { type: "pause" };

const CATEGORIES = ["servers", "languages", "episodes", "quality"] as const;
const ACTIONS = ["play", "pause", "seek", "switch_language", "switch_episode"];

function isControls(value: unknown): value is DetectedControls {
  const controls = value as Record<string, unknown> | null;
  return CATEGORIES.every((category) => {
    const list = controls?.[category];
    return (
      Array.isArray(list) &&
      list.every((c) => typeof c?.label === "string" && typeof c.active === "boolean" && Number.isInteger(c.index))
    );
  });
}

const toExtension = (message: Record<string, unknown>) =>
  window.postMessage({ ...message, love: 2, from: "page" }, window.location.origin);

export function useCinemaExtension(
  socket: Socket | null,
  playerFrame: RefObject<HTMLIFrameElement | null>,
  watchLink: string | undefined,
  clockOffsetRef: RefObject<number>
) {
  const [status, setStatus] = useState<{ active: boolean; videoSync: boolean } | null>(null);
  const [legacy, setLegacy] = useState(false);
  const [connected, setConnected] = useState(false);
  // `frame` is set for 2.0; 1.x talks to the player frame directly.
  const [found, setFound] = useState<{
    controls: DetectedControls;
    link: string | undefined;
    frame?: number;
  } | null>(null);
  const linkRef = useRef(watchLink);
  const sessionRef = useRef<Snapshot | null>(null);
  // Set while the next word from the server decides where the film is: after a lost connection, or on taking over.
  const catchUpRef = useRef(false);
  const inControlRef = useRef(false);

  const tell = useCallback(
    (session: Snapshot, reconcile: boolean) => {
      const { film, resetAt, activeServer } = session;
      const offset = clockOffsetRef.current;
      toExtension({
        type: "film",
        reset: resetAt ? resetAt - offset : 0,
        server: activeServer,
        episode: session.episode,
        reconcile,
        ...(film && { status: film.status, time: film.currentTime, at: film.at - offset, length: film.length }),
      });
    },
    [clockOffsetRef]
  );

  useEffect(() => {
    linkRef.current = watchLink;
    toExtension({ type: "source" }); // a new player: the old frames and their controls are gone
  }, [watchLink]);

  useEffect(() => {
    let heardAt = 0;

    const fromExtension = (data: Record<string, unknown>) => {
      if (data.type === "status") {
        heardAt = Date.now();
        const next = { active: data.active === true, videoSync: data.videoSync === true };
        setStatus((prev) =>
          prev && prev.active === next.active && prev.videoSync === next.videoSync ? prev : next
        );
      } else if (data.type === "video") {
        const { action, time, language, episode, length, playing, retainOnly } = data;
        if (typeof action !== "string" || !ACTIONS.includes(action) || !Number.isFinite(time)) return;
        if (language !== undefined && typeof language !== "string") return;
        if (episode !== undefined && typeof episode !== "string") return;
        // Dropped while offline: queued, it would pull the partner back later.
        if (socket?.connected) socket.emit("extension_video_control", { action, time, language, episode, length, playing, retainOnly });
      } else if (data.type === "controls") {
        if (isControls(data.controls) && Number.isInteger(data.frame)) {
          setFound({ controls: data.controls, frame: data.frame as number, link: linkRef.current });
        }
      } else if (data.type === "resolved") {
        const { movieId, watchLink: link } = data;
        if (typeof movieId === "string" && typeof link === "string" && link.startsWith("https://")) {
          socket?.emit("cinema_resolve_link_response", { movieId, watchLink: link });
        }
      }
    };

    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (event.source === window && event.origin === window.location.origin) {
        if (data.love === 2 && data.from === "extension") fromExtension(data);
      } else if (
        data.type === "LOVE_SYNC_CONTROLS_DATA" &&
        // Only when 1.x is installed and 2.0 is not.
        !heardAt &&
        document.body.hasAttribute("data-love-sync-extension-active") &&
        event.source === playerFrame.current?.contentWindow &&
        isControls(data.controls)
      ) {
        setFound({ controls: data.controls, link: linkRef.current });
      }
    };

    const hello = () => {
      const online = !!socket?.connected;
      setConnected(online);
      setLegacy(document.body.hasAttribute("data-love-sync-extension-active"));
      // Silence means the extension was removed or reloaded.
      if (Date.now() - heardAt > 9000) {
        heardAt = 0;
        setStatus(null);
      }
      toExtension({ type: "hello", connected: online });
    };

    const onVideo = (d: { action: string; time: number; language?: string; episode?: string }) =>
      toExtension({ type: "video", action: d.action, time: d.time, language: d.language, episode: d.episode });
    // The partner's player moved on to something new by itself.
    const onNewShowing = (d: { length?: number }) =>
      toExtension({ type: "video", action: "switch_episode", episode: "auto", time: 0, length: d.length });
    const onShowingStarted = (d: { time: number; at: number }) =>
      toExtension({ type: "showing_started", time: d.time, at: d.at - clockOffsetRef.current });
    const onSession = (session: Snapshot | null) => {
      if (!session) return;
      sessionRef.current = session;
      const back = catchUpRef.current && session.watchLink === linkRef.current;
      if (back) catchUpRef.current = false;
      tell(session, back);
    };
    const onDisconnect = () => {
      catchUpRef.current = true;
      hello();
    };
    const onCountdown = () => toExtension({ type: "countdown" });
    const onServer = (d: { server: string }) => toExtension({ type: "server", server: d.server });
    const onResolve = (d: { movieId: string; title: string; type: string }) =>
      toExtension({ type: "resolve", movieId: d.movieId, title: d.title, mediaType: d.type });
    const listeners = [
      ["connect", hello],
      ["disconnect", onDisconnect],
      ["cinema_session_state", onSession],
      ["extension_video_controlled", onVideo],
      ["extension_new_showing", onNewShowing],
      ["extension_showing_started", onShowingStarted],
      ["cinema_countdown_trigger", onCountdown],
      ["cinema_server_changed", onServer],
      ["cinema_resolve_link_request", onResolve],
    ] as const;

    window.addEventListener("message", onMessage);
    for (const [event, handler] of listeners) socket?.on(event, handler);
    hello();
    const timer = setInterval(hello, 3000);

    return () => {
      clearInterval(timer);
      window.removeEventListener("message", onMessage);
      for (const [event, handler] of listeners) socket?.off(event, handler);
      toExtension({ type: "bye" });
    };
  }, [socket, playerFrame, tell, clockOffsetRef]);

  // Told again after a new player has made the extension forget. A tab that takes control asks first:
  // what it last heard may be from before the other tab played on.
  const inControl = !!status?.active;
  useEffect(() => {
    const tookOver = inControl && !inControlRef.current;
    inControlRef.current = inControl;
    if (tookOver) {
      catchUpRef.current = true;
      socket?.emit("cinema_session_request");
      return;
    }
    const session = sessionRef.current;
    if (inControl && session && session.watchLink === watchLink) tell(session, false);
  }, [inControl, watchLink, tell, socket]);

  const active = status ? status.active : legacy;
  const current = found && found.link === watchLink ? found : null;

  const send = (command: Command) => {
    if (status) {
      if (command.type === "click") toExtension({ ...command, frame: current?.frame });
      else toExtension(command);
      return;
    }
    const frame = playerFrame.current;
    if (!frame?.contentWindow || command.type === "toggle" || command.type === "pause") return;
    const type = {
      click: "LOVE_SYNC_CLICK_CONTROL",
      aspect: "LOVE_SYNC_SET_ASPECT_RATIO",
      rescan: "LOVE_SYNC_RESCAN_CONTROLS",
    }[command.type];
    // "*": players redirect, and these three carry nothing private.
    frame.contentWindow.postMessage({ ...command, type }, "*");
  };

  return {
    /** 2.x can act on the embedded player itself. */
    drivesPlayer: !!status?.active,
    active,
    syncing: active && (!status || (status.videoSync && connected)),
    label: !active ? "Sync Offline" : status && !status.videoSync ? "Sync Off" : status && !connected ? "Sync Offline" : "Active",
    controls: current?.controls ?? null,
    send,
  };
}
