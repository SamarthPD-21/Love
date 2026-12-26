import { Server as SocketServer, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { Server as HttpServer } from "http";
import { User } from "./models/User";
import { Movie } from "./models/Movie";
import { corsOrigin } from "./config/env";
import { sessionUserId } from "./middleware/auth";
import { isMember, linkedPartner } from "./services/couple";
import { forgetFilm, savedFilm, saveFilm } from "./services/filmCopy";

let io: SocketServer | null = null;

/**
 * The room name a user's connected sockets join, so we can push to them
 * from anywhere in the server (e.g. the notify service).
 */
export function userRoom(userId: string): string {
  return `user:${userId}`;
}

/**
 * Initialize the socket.io server and attach it to the given HTTP server.
 * Reuses the same JWT secret / verification logic as middleware/auth.ts.
 */
export function initSockets(server: HttpServer): SocketServer {
  io = new SocketServer(server, {
    cors: {
      origin: corsOrigin,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
      credentials: true,
    },
  });

  // A password reset from outside this process can only be seen by looking.
  const recheck = setInterval(() => void revalidateSessions(), 60_000);
  recheck.unref();
  const copy = setInterval(() => {
    for (const [coupleId, session] of activeCinemaSessions) void saveFilm(coupleId, session);
  }, 5_000);
  copy.unref();
  server.on("close", () => {
    clearInterval(recheck);
    clearInterval(copy);
  });

  // Auth middleware — same session check as the REST API.
  io.use(async (socket: Socket, next) => {
    try {
      const token =
        (socket.handshake.auth?.token as string) ||
        (socket.handshake.headers.authorization as string)?.replace(
          "Bearer ",
          ""
        );

      const secret = process.env.JWT_SECRET;
      if (!secret) {
        return next(new Error("JWT secret not configured"));
      }

      if (!token) {
        return next(new Error("No token provided"));
      }

      const userId = await sessionUserId(token, secret);
      if (!userId) {
        return next(new Error("Invalid or expired token"));
      }
      (socket as any).userId = userId;
      socket.data.userId = userId;
      // Verified just above; kept to notice when the account moves past it.
      socket.data.tokenVersion = (jwt.decode(token) as { tokenVersion?: number }).tokenVersion ?? 0;
      next();
    } catch (err) {
      console.error("Socket session check error:", err);
      next(new Error("Service temporarily unavailable"));
    }
  });

interface CinemaSession {
  movieId: string;
  movieTitle: string;
  movieType: string;
  watchLink?: string;
  status: "playing" | "paused";
  currentTime: number;
  participants: string[]; // array of userIds
  showStarted: boolean;
  readyUsers: string[]; // array of userIds
  updatedAt: number;
  activeServer?: string;
  /** The episode chosen by name, for a player that loads later. */
  episode?: string;
  /** When a player last moved on to the next episode by itself. */
  autoAt?: number;
  /** Where the embedded film is, for a player that loads later. Cleared when the source changes. */
  film?: { status: "playing" | "paused"; currentTime: number; at: number; length?: number } | null;
  /** Whether a video the app plays itself has been touched in this showing. */
  played?: boolean;
  /** When the showing was last started over, so that positions remembered from before are dropped. */
  resetAt?: number;
}

/** A new source, film or episode: both playback records start over. Room and readiness stay. */
const startOver = (session: CinemaSession, episode?: string) => {
  session.episode = episode;
  session.status = "paused";
  session.currentTime = 0;
  session.film = null;
  session.played = false;
  session.resetAt = session.updatedAt = Date.now();
};

const activeCinemaSessions = new Map<string, CinemaSession>(); // key: relationshipId

const updateCinemaRoomParticipants = (relationshipId: string) => {
  if (!io) return;
  const session = activeCinemaSessions.get(relationshipId);
  if (!session) return;

  const roomName = `cinema:${relationshipId}`;
  const clients = io.sockets.adapter.rooms.get(roomName);
  const activeUserIds = new Set<string>();

  if (clients) {
    for (const clientId of clients) {
      const clientSocket = io.sockets.sockets.get(clientId);
      if (clientSocket && (clientSocket as any).userId) {
        activeUserIds.add((clientSocket as any).userId.toString());
      }
    }
  }

  session.participants = Array.from(activeUserIds);
  session.readyUsers = (session.readyUsers || []).filter((uid) => activeUserIds.has(uid.toString()));

  if (session.participants.length === 0) {
    activeCinemaSessions.delete(relationshipId);
  } else {
    io.to(roomName).emit("cinema_session_state", session);
  }
};

const getRelId = (rel: any): string => {
  if (!rel) return "";
  return typeof rel === "object"
    ? (rel._id?.toString() || rel.id?.toString() || "")
    : rel.toString();
};

const isOnline = (userId: string): boolean =>
  !!io?.sockets.adapter.rooms.get(userRoom(userId))?.size;

const partnerOf = async (userId: string): Promise<string> => {
  const user = await User.findById(userId).select("partnerId relationshipId").lean();
  const partner = user && (await linkedPartner(user));
  return partner?._id.toString() ?? "";
};

/** Sends an event to the person's partner, if they have one. */
const tellPartner = async (userId: string, event: string, payload: unknown): Promise<void> => {
  const partnerId = await partnerOf(userId);
  if (partnerId) emitToUser(partnerId, event, payload);
};

const nameOf = async (userId: string): Promise<string> => {
  const user = await User.findById(userId).select("name").lean();
  return user?.name ?? "";
};

/** Tells a user's partner whether they are online. */
const announcePresence = async (userId: string): Promise<void> => {
  try {
    const partnerId = await partnerOf(userId);
    // Read after the lookup, so a quick reconnect can't be reported as offline.
    if (partnerId) emitToUser(partnerId, "partner_presence", { online: isOnline(userId) });
  } catch (err) {
    console.error("presence error:", err);
  }
};

  io.on("connection", (socket: Socket) => {
    const userId = (socket as any).userId as string;
    if (!userId) {
      socket.disconnect();
      return;
    }

    socket.join(userRoom(userId));
    if (io?.sockets.adapter.rooms.get(userRoom(userId))?.size === 1) {
      void announcePresence(userId);
    }

    // The couple's room id always comes from the account, never from a payload.
    let coupleId = "";
    // Set once this socket has entered the cinema room.
    let joinedId = "";

    const loadCoupleId = async (): Promise<string> => {
      const user = await User.findById(userId).select("partnerId relationshipId").lean();
      coupleId = user && (await isMember(user)) ? getRelId(user.relationshipId) : "";
      return coupleId;
    };
    const myCoupleId = async (): Promise<string> => coupleId || (await loadCoupleId());

    /** Whether any of this person's connections is still in the room. */
    const stillIn = (room: string): boolean =>
      [...(io?.sockets.adapter.rooms.get(room) ?? [])].some(
        (id) => (io?.sockets.sockets.get(id) as any)?.userId === userId
      );

    /** A fresh lookup, granted only when the client names its own couple. */
    const claimedCoupleId = async (claimed: unknown): Promise<string> => {
      const mine = await loadCoupleId();
      return mine && getRelId(claimed) === mine ? mine : "";
    };

    // Handlers run one at a time, in the order the events arrived.
    let queue: Promise<unknown> = Promise.resolve();
    const on = <T>(event: string, handler: (payload: T) => unknown) => {
      socket.on(event, (payload: T) => {
        queue = queue
          .then(() => handler(payload))
          .catch((err) => console.error(`${event} error:`, err));
      });
    };

    socket.on("presence_check", async () => {
      try {
        const partnerId = await partnerOf(userId);
        socket.emit("partner_presence", { online: !!partnerId && isOnline(partnerId) });
      } catch (err) {
        console.error("presence_check error:", err);
      }
    });

    // Whether this connection has the chat on screen, so a message being read raises no notification.
    socket.on("chat_open", (payload: { open?: boolean }) => {
      socket.data.chatOpen = payload?.open === true;
    });

    on("join_cinema", async (payload: { relationshipId: any }) => {
      try {
        const relationshipId = await claimedCoupleId(payload?.relationshipId);
        if (!relationshipId || socket.disconnected) return;

        joinedId = relationshipId;
        await socket.join(`cinema:${relationshipId}`);

        if (!activeCinemaSessions.has(relationshipId)) {
          const saved = await savedFilm<CinemaSession>(relationshipId);
          // The partner may have opened the room meanwhile.
          if (saved && !activeCinemaSessions.has(relationshipId)) activeCinemaSessions.set(relationshipId, saved);
        }
        let session = activeCinemaSessions.get(relationshipId);
        if (!session) {
          session = {
            movieId: "",
            movieTitle: "",
            movieType: "",
            watchLink: "",
            status: "paused",
            currentTime: 0,
            participants: [],
            showStarted: false,
            readyUsers: [],
            updatedAt: Date.now(),
          };
          activeCinemaSessions.set(relationshipId, session);
        }

        updateCinemaRoomParticipants(relationshipId);

        await tellPartner(userId, "partner_joined_cinema", { userId });
      } catch (err) {
        console.error("join_cinema error:", err);
      }
    });

    // A tab taking over the film again asks where the couple is now.
    on("cinema_session_request", async () => {
      const session = activeCinemaSessions.get(await myCoupleId());
      if (session) socket.emit("cinema_session_state", session);
    });

    on("start_cinema", async (payload: { relationshipId: any; movieId: string; movieTitle: string; movieType: string; watchLink?: string }) => {
      try {
        const relationshipId = await claimedCoupleId(payload?.relationshipId);
        if (!relationshipId) return;
        const { movieId, movieTitle, movieType, watchLink } = payload;
        if (!movieId) return;

        const session: CinemaSession = {
          movieId,
          movieTitle,
          movieType,
          watchLink,
          status: "paused",
          currentTime: 0,
          participants: [userId],
          showStarted: false,
          readyUsers: [],
          updatedAt: Date.now(),
          resetAt: Date.now(),
        };

        activeCinemaSessions.set(relationshipId, session);
        io?.to(`cinema:${relationshipId}`).emit("cinema_session_state", session);

        await tellPartner(userId, "cinema_started_alert", { movieId, movieTitle });
      } catch (err) {
        console.error("start_cinema error:", err);
      }
    });

    on("cinema_state_change", async (payload: { relationshipId: any; status: "playing" | "paused"; currentTime: number }) => {
      const relationshipId = await myCoupleId();
      const { status, currentTime } = payload;
      // A missing or broken time would wipe the stored position.
      if (!relationshipId || !Number.isFinite(currentTime)) return;

      const session = activeCinemaSessions.get(relationshipId);
      if (session) {
        session.status = status;
        session.currentTime = currentTime;
        session.updatedAt = Date.now();
        session.played = true;
        
        socket.to(`cinema:${relationshipId}`).emit("cinema_state_changed", {
          status,
          currentTime,
          userId,
        });
      }
    });

    on("cinema_countdown", async (payload: { relationshipId: any }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;

      io?.to(`cinema:${relationshipId}`).emit("cinema_countdown", { relationshipId, userId });
      io?.to(`cinema:${relationshipId}`).emit("cinema_countdown_trigger", { userId });
    });

    on("cinema_focus_change", async (payload: { relationshipId: any; isFocused?: boolean; hasFocus?: boolean }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;

      const isFocused = payload.isFocused !== undefined ? payload.isFocused : (payload.hasFocus ?? true);

      io?.to(`cinema:${relationshipId}`).emit("cinema_focus_change", {
        relationshipId,
        userId,
        isFocused,
      });
      socket.to(`cinema:${relationshipId}`).emit("partner_focus_changed", {
        userId,
        hasFocus: isFocused,
      });
    });

    socket.on("cinema_heartbeat_ping", (payload: { timestamp?: number }) => {
      const timestamp = payload?.timestamp ?? Date.now();
      socket.emit("cinema_heartbeat_pong", { timestamp, serverTime: Date.now() });
    });

    on("cinema_chat", async (payload: { relationshipId: any; text: string; type?: string }) => {
      const relationshipId = await myCoupleId();
      const { text } = payload;
      if (!relationshipId) return;
      // The first name, as the chat shows it.
      const senderName = (await nameOf(userId)).split(" ")[0];

      socket.to(`cinema:${relationshipId}`).emit("cinema_chat_received", {
        text,
        senderName,
        userId,
        createdAt: new Date().toISOString(),
        type: payload.type || "text",
      });
    });

    on("cinema_typing", async (payload: { relationshipId: any; isTyping: boolean }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;
      socket.to(`cinema:${relationshipId}`).emit("cinema_typing_status", {
        isTyping: payload.isTyping,
        userId,
      });
    });

    on("cinema_reaction", async (payload: { relationshipId: any; emoji: string }) => {
      const relationshipId = await myCoupleId();
      const { emoji } = payload;
      if (!relationshipId) return;

      socket.to(`cinema:${relationshipId}`).emit("cinema_reaction_received", {
        emoji,
        userId,
      });
    });

    on("cinema_start_show", async (payload: { relationshipId: any }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;

      const session = activeCinemaSessions.get(relationshipId);
      if (session) {
        session.showStarted = true;
        io?.to(`cinema:${relationshipId}`).emit("cinema_show_started");
      }
    });

    on("cinema_select_movie", async (payload: { relationshipId: any; movieId: string; movieTitle: string; movieType: string; watchLink?: string }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;

      const session = activeCinemaSessions.get(relationshipId);
      if (session) {
        session.movieId = payload.movieId;
        session.movieTitle = payload.movieTitle;
        session.movieType = payload.movieType;
        session.watchLink = payload.watchLink;
        session.showStarted = false;
        session.readyUsers = [];
        startOver(session);
        io?.to(`cinema:${relationshipId}`).emit("cinema_session_state", session);
      }
    });

    // Source change mid-show — only updates watchLink, preserves show state
    on("cinema_change_source", async (payload: { relationshipId: any; watchLink: string; sourceKey: string }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;

      const session = activeCinemaSessions.get(relationshipId);
      if (session) {
        if (session.watchLink !== payload.watchLink) startOver(session);
        session.watchLink = payload.watchLink;
        // Broadcast to ALL clients in the room (including sender) so everyone syncs
        io?.to(`cinema:${relationshipId}`).emit("cinema_source_changed", { sourceKey: payload.sourceKey, watchLink: payload.watchLink });
        // And where the new one starts, for both.
        io?.to(`cinema:${relationshipId}`).emit("cinema_session_state", session);
      }
    });

    on("cinema_change_server", async (payload: { relationshipId: any; server: string }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;

      const session = activeCinemaSessions.get(relationshipId);
      if (session) {
        session.activeServer = payload.server;
        io?.to(`cinema:${relationshipId}`).emit("cinema_session_state", session);
        io?.to(`cinema:${relationshipId}`).emit("cinema_server_changed", { server: payload.server });
      }
    });

    on("cinema_ready_toggle", async (payload: { relationshipId: any; ready: boolean }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;

      const session = activeCinemaSessions.get(relationshipId);
      if (session) {
        if (!session.readyUsers) {
          session.readyUsers = [];
        }
        if (payload.ready) {
          if (!session.readyUsers.includes(userId)) {
            session.readyUsers.push(userId);
          }
        } else {
          session.readyUsers = session.readyUsers.filter((id) => id !== userId);
        }

        // 2/2 watch check: start show if both are ready
        if (session.readyUsers.length >= 2) {
          session.showStarted = true;
          io?.to(`cinema:${relationshipId}`).emit("cinema_show_started");
        }
        io?.to(`cinema:${relationshipId}`).emit("cinema_session_state", session);
      }
    });

    on("cinema_dim_lights", async (payload: { relationshipId: any; dimmed: boolean }) => {
      const relationshipId = await myCoupleId();
      const { dimmed } = payload;
      if (!relationshipId) return;
      socket.to(`cinema:${relationshipId}`).emit("cinema_dim_lights_changed", { dimmed, userId });
    });

    on("cinema_throw_popcorn", async (payload: { relationshipId: any }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;
      socket.to(`cinema:${relationshipId}`).emit("cinema_popcorn_thrown", { userId });
    });

    on("cinema_send_cuddle", async () => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;
      const senderName = await nameOf(userId);
      socket.to(`cinema:${relationshipId}`).emit("cinema_cuddle_received", { senderName, userId });
    });

    on("cinema_sync_snacks", async (payload: { relationshipId: any; snacks: Record<string, boolean> }) => {
      const relationshipId = await myCoupleId();
      const { snacks } = payload;
      if (!relationshipId) return;
      socket.to(`cinema:${relationshipId}`).emit("cinema_snacks_synced", { snacks, userId });
    });

    on("cinema_sync_language", async (payload: { relationshipId: any; subtitleLang: string; audioLang: string }) => {
      const relationshipId = await myCoupleId();
      const { subtitleLang, audioLang } = payload;
      if (!relationshipId) return;
      socket.to(`cinema:${relationshipId}`).emit("cinema_language_synced", { subtitleLang, audioLang, userId });
    });

    let automaticStart: CinemaSession["film"];
    on("extension_video_control", async (payload: { action: string; time: number; language?: string; episode?: string; length?: number; playing?: boolean; retainOnly?: boolean }) => {
      try {
        console.log("Server: Received extension_video_control:", payload, "from userId:", userId);
        if (!payload) return;
        const { action, time, episode, length, playing, retainOnly } = payload;
        if (length !== undefined && (!Number.isFinite(length) || length <= 0)) return;
        if (retainOnly !== undefined && (retainOnly !== true || action !== "play")) return;
        if (playing !== undefined && (typeof playing !== "boolean" || action !== "switch_episode" || episode !== "auto")) return;
        if (action !== "switch_episode" && episode !== undefined) return;
        if (action !== "switch_language" && payload.language !== undefined) return;
        if (action === "switch_episode") {
          if (typeof episode !== "string" || !/^(Ep [0-9]{1,4}|Next ▸|◂ Prev|auto)$/.test(episode)) return;
          const relationshipId = await myCoupleId();
          const session = activeCinemaSessions.get(relationshipId);
          // A player that moved on by itself ("auto") cannot be repeated by name on the other side. It goes as an
          // event of its own, ahead of the new state, which an older extension ignores instead of seeking to 0.
          const auto = payload.episode === "auto";
          if (auto) socket.to(`cinema:${relationshipId}`).emit("extension_new_showing", { userId, length });
          if (session) {
            const number = Number(session.episode?.slice(3)) + (episode === "◂ Prev" ? -1 : 1);
            // Both players moving on at about the same time is one step, not two.
            const same = auto && Date.now() - (session.autoAt ?? 0) < 60000;
            const digits = session.episode?.slice(3);
            const next = same ? session.episode : number > 0 && number <= 9999
              ? `Ep ${String(number).padStart(digits?.startsWith("0") ? digits.length : 1, "0")}` : undefined;
            session.autoAt = auto ? Date.now() : 0;
            startOver(session, episode.startsWith("Ep ") ? episode : next);
            if (auto) {
              session.film = { status: playing === true ? "playing" : "paused", currentTime: 0, at: Date.now(), length };
              automaticStart = session.film;
            }
            io?.to(`cinema:${relationshipId}`).emit("cinema_session_state", session);
          }
          if (auto) return;
        } else if (action === "switch_language") {
          // An older extension sends the button's own word, such as "english".
          if (typeof payload.language !== "string" || payload.language.length > 20) return;
        } else {
          if (!["play", "pause", "seek"].includes(action) || !Number.isFinite(time) || time < 0) return;
          const relationshipId = await myCoupleId();
          const session = activeCinemaSessions.get(relationshipId);
          if (retainOnly) {
            // Only the declaring socket can finish this automatic start, before any newer position.
            if (!session || !automaticStart || session.film !== automaticStart || time >= 15) return;
            session.film = { ...automaticStart, status: "playing", currentTime: time, at: Date.now() };
            socket.to(`cinema:${relationshipId}`).emit("extension_showing_started", { userId, time, at: session.film.at });
            io?.to(`cinema:${relationshipId}`).emit("cinema_session_state", session);
            return;
          }
          if (session) {
            const status = action === "seek" ? (session.film?.status ?? "paused") : action === "play" ? "playing" : "paused";
            session.film = { status, currentTime: time, at: Date.now(), length: length ?? session.film?.length };
          }
        }
        await tellPartner(userId, "extension_video_controlled", {
          action: payload.action,
          time: payload.time,
          language: payload.language,
          episode: payload.episode,
        });
      } catch (err) {
        console.error("extension_video_control error:", err);
      }
    });

    on("cinema_resolve_link_response", async (payload: { movieId: string; watchLink: string }) => {
      try {
        console.log("Server: Received resolved watchLink from extension:", payload);
        const user = await User.findById(userId);
        if (!user) return;
        const movie = await Movie.findOne({
          _id: payload.movieId,
          $or: [{ relationshipId: user.relationshipId || user._id }, { userId: user._id }],
        });
        if (movie) {
          movie.watchLink = payload.watchLink;
          await movie.save();
          console.log(`Server: Saved watchLink for movie "${movie.title}": ${payload.watchLink}`);

          const relationshipId = getRelId(user.relationshipId);
          const session = activeCinemaSessions.get(relationshipId);
          if (session && session.movieId === payload.movieId) {
            if (session.watchLink !== payload.watchLink) startOver(session);
            session.watchLink = payload.watchLink;
            io?.to(`cinema:${relationshipId}`).emit("cinema_session_state", session);
          }
          
          // Also emit general movie_updated to reload watchlist
          emitToUser(movie.userId.toString(), "movie_updated", movie);
          const u = await User.findById(movie.userId);
          if (u && u.partnerId) {
            emitToUser(u.partnerId.toString(), "movie_updated", movie);
          }
        }
      } catch (err) {
        console.error("cinema_resolve_link_response error:", err);
      }
    });

    on("leave_cinema", async (payload: { relationshipId: any }) => {
      const relationshipId = await myCoupleId();
      if (!relationshipId) return;

      const room = `cinema:${relationshipId}`;
      const wasIn = socket.rooms.has(room);
      joinedId = "";
      await socket.leave(room);
      updateCinemaRoomParticipants(relationshipId);
      // Leaving on purpose ends the film; only a lost connection keeps the copy.
      if (!activeCinemaSessions.has(relationshipId)) await forgetFilm(relationshipId);
      if (wasIn && !stillIn(room)) socket.to(room).emit("partner_left_cinema", { userId });
    });

    socket.on("disconnect", () => {
      if (joinedId) {
        const session = activeCinemaSessions.get(joinedId);
        updateCinemaRoomParticipants(joinedId);
        if (session && !activeCinemaSessions.has(joinedId)) void saveFilm(joinedId, session);
        if (!stillIn(`cinema:${joinedId}`)) {
          socket.to(`cinema:${joinedId}`).emit("partner_left_cinema", { userId });
        }
      }
      if (!isOnline(userId)) {
        void announcePresence(userId);
      }
    });
  });

  return io;
}

/**
 * Emit an event to a specific user (delivered to all of their connected
 * devices/tabs). Silently no-ops if the socket server isn't initialized
 * or the user isn't currently connected.
 */
export function emitToUser(userId: string, event: string, payload: unknown): void {
  if (!io) return;
  try {
    io.to(userRoom(userId)).emit(event, payload);
  } catch (err) {
    console.warn("emitToUser failed:", err);
  }
}

/** Whether any of this person's connections has the chat on screen. */
export function chatIsOpen(userId: string): boolean {
  const ids = io?.sockets.adapter.rooms.get(userRoom(userId)) ?? [];
  return [...ids].some((id) => io?.sockets.sockets.get(id)?.data.chatOpen);
}

/** Disconnects sockets whose account is gone or whose token predates a password change. */
export async function revalidateSessions(): Promise<void> {
  const sockets = [...(io?.sockets.sockets.values() ?? [])];
  if (!sockets.length) return;
  try {
    const users = await User.find({ _id: { $in: sockets.map((socket) => socket.data.userId) } })
      .select("tokenVersion")
      .lean();
    const versions = new Map(users.map((user) => [String(user._id), user.tokenVersion ?? 0]));
    for (const socket of sockets) {
      if (versions.get(socket.data.userId) !== socket.data.tokenVersion) socket.disconnect(true);
    }
  } catch (error) {
    console.error("Socket session recheck error:", error);
  }
}

/** Drop every live connection a user has, e.g. after a password change. */
export function disconnectUser(userId: string): void {
  io?.in(userRoom(userId)).disconnectSockets(true);
}

export function getIO(): SocketServer | null {
  return io;
}
