"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { BusySpinner, LoadError, Loading, useLoadStatus } from "@/components/ui/States";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Send,
  Users,
  Film,
  Heart,
  Smile,
  Sparkles,
  Check,
  Search,
  RefreshCw,
  Star,
  ExternalLink,
  MessageSquare,
  X,
  Volume2,
  VolumeX,
  ArrowLeft,
  Tv,
  Settings,
  Coffee,
  Info,
  Link2,
  Play,
  Sticker,
  SmilePlus,
  Clock,
  BellOff,
  Bell,
  ScanSearch,
  Maximize,
  Maximize2,
  Copy,
  CornerDownLeft,
  CheckCheck
} from "lucide-react";
import api from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useCinemaExtension } from "@/lib/cinemaExtension";
import { useAuthStore } from "@/stores/useAuthStore";
import { useSoundEffects } from "@/hooks/useSoundEffects";
import { cn, getRelationshipId } from "@/lib/utils";

function formatTime(seconds: number): string {
  if (!seconds || isNaN(seconds)) return "00:00";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const formattedMins = String(mins).padStart(2, "0");
  const formattedSecs = String(secs).padStart(2, "0");
  return `${formattedMins}:${formattedSecs}`;
}

// --- Dynamic Anime Classification Engine (AniList + MAL API + Cache) ---
const animeClassificationCache = new Map<string, boolean>();

// A missing title is empty text, which every title "includes".
const titlesOverlap = (candidate: string, title: string) =>
  candidate !== "" && (candidate.includes(title) || title.includes(candidate));

// A link the app plays in its own video element.
const isDirectVideoLink = (link: string) =>
  link.endsWith(".mp4") ||
  link.endsWith(".webm") ||
  link.includes(".mp4?") ||
  link.includes(".webm?") ||
  (link.includes(".loca.lt/") && link.includes(".mp4"));

// The server's time, as near as this browser can tell.
const serverNow = (offset: number) => Date.now() + offset;

async function isAnimeTitleAsync(title?: string, type?: string, genre?: string, category?: string): Promise<boolean> {
  if (!title) return false;

  // 1. Direct Metadata Check
  const typeLower = type?.toLowerCase() || "";
  const genreLower = genre?.toLowerCase() || "";
  const catLower = category?.toLowerCase() || "";
  if (
    typeLower === "anime" || 
    genreLower.includes("anime") || 
    catLower.includes("anime")
  ) {
    return true;
  }

  const cleanTitle = title.trim().toLowerCase();
  if (animeClassificationCache.has(cleanTitle)) {
    return animeClassificationCache.get(cleanTitle)!;
  }

  // Loading a film waits for this answer, so both lookups together get two seconds.
  const signal = AbortSignal.timeout(2000);

  // 2. Dynamic API Classification Engine (AniList GraphQL API)
  try {
    const res = await fetch("https://graphql.anilist.co", {
      signal,
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        query: `
          query ($search: String) {
            Media(search: $search, type: ANIME) {
              id
              title {
                english
                romaji
              }
            }
          }
        `,
        variables: { search: title },
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const media = data?.data?.Media;
      if (media && media.title) {
        const eng = (media.title.english || "").toLowerCase();
        const rom = (media.title.romaji || "").toLowerCase();
        if (titlesOverlap(eng, cleanTitle) || titlesOverlap(rom, cleanTitle)) {
          animeClassificationCache.set(cleanTitle, true);
          return true;
        }
      }
    }
  } catch {
    // Fallback if API unreachable
  }

  // 3. Dynamic Fallback Classification Engine (Jikan / MAL API)
  try {
    const malRes = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(title)}&limit=1`, { signal });
    if (malRes.ok) {
      const malData = await malRes.json();
      if (malData.data && malData.data.length > 0) {
        const malItem = malData.data[0];
        const malTitle = (malItem.title || "").toLowerCase();
        const malEng = (malItem.title_english || "").toLowerCase();
        if (titlesOverlap(malTitle, cleanTitle) || titlesOverlap(malEng, cleanTitle)) {
          animeClassificationCache.set(cleanTitle, true);
          return true;
        }
      }
    }
  } catch {
    // Fallback
  }

  animeClassificationCache.set(cleanTitle, false);
  return false;
}

function isAnimeTitle(title?: string, type?: string, genre?: string, category?: string): boolean {
  if (!title) return false;
  if (type === "anime" || genre?.toLowerCase().includes("anime") || category?.toLowerCase().includes("anime")) return true;
  const cleanTitle = title.trim().toLowerCase();
  if (animeClassificationCache.has(cleanTitle)) {
    return animeClassificationCache.get(cleanTitle)!;
  }
  isAnimeTitleAsync(title, type, genre, category);
  return false;
}

interface CinemaSession {
  movieId: string;
  movieTitle: string;
  movieType: string;
  watchLink?: string;
  status: "playing" | "paused";
  currentTime: number;
  updatedAt?: number;
  played?: boolean; // whether this showing has been played, paused or sought yet
  participants: string[];
  showStarted?: boolean;
  readyUsers?: string[];
  activeServer?: string;
}

interface ChatMessage {
  id: string;
  senderName: string;
  text: string;
  isSelf: boolean;
  createdAt: string;
  type?: "text" | "sticker";
  status?: "sent" | "delivered" | "seen";
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
  };
}


const STREAM_SOURCES = [
  { key: 'cineby', label: 'Cineby.at (Primary)', emoji: '🌟' },
  { key: 'default', label: '1HD.to', emoji: '🎬' },
  { key: 'vidsrc_to', label: 'VidSrc.to', emoji: '⚡' },
  { key: 'vidsrc_me', label: 'VidSrc.me', emoji: '⚡' },
  { key: 'two_embed', label: '2Embed', emoji: '🎞️' },
  { key: 'embedsu', label: 'Embed.su', emoji: '🎥' },
  { key: 'miruro', label: 'Miruro (Anime)', emoji: '🌸' },
  { key: 'bflix', label: 'BFlix', emoji: '🅱️' },
  { key: 'vidsrcme_ru', label: 'VidSrcMe.ru', emoji: '🇷🇺' },
  { key: 'vidsrc_xyz', label: 'VidSrc.xyz', emoji: '⚡' },
  { key: 'multiembed', label: 'MultiEmbed', emoji: '🔗' },
  { key: 'autoembed', label: 'AutoEmbed', emoji: '🤖' },
  { key: 'smashystream', label: 'SmashyStream', emoji: '💥' },
] as const;

export default function CinemaPage() {
  const router = useRouter();
  const { user } = useAuthStore();
  const { playSound } = useSoundEffects();

  // Core Cinema States
  const [session, setSession] = useState<CinemaSession | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<{emoji:string, x:number, y:number, opacity:number, vy:number, scale:number, swayOffset?:number, sway?:number, fade?:number}[]>([]);
  const animationFrameRef = useRef<number>(0);
  const [isPartnerPresent, setIsPartnerPresent] = useState(false);
  const [actionToast, setActionToast] = useState<{ message: string; icon: string } | null>(null);
  const [cuddleAlert, setCuddleAlert] = useState<{ visible: boolean; sender: string } | null>(null);
  const [snacks, setSnacks] = useState<Record<string, boolean>>({
    popcorn: false,
    pizza: false,
    soda: false,
    candy: false,
  });
  const [countdown, setCountdown] = useState<number|null>(null);
  const [latency, setLatency] = useState<number|null>(null);

  const playerFrameRef = useRef<HTMLIFrameElement>(null);
  const timeoutsRef = useRef<NodeJS.Timeout[]>([]);
  const videoRef = useRef<HTMLVideoElement>(null);

  // The couple's playback as last heard: `at` is the server's clock.
  const positionRef = useRef({ status: "paused" as "playing" | "paused", currentTime: 0, at: 0 });
  const clockOffsetRef = useRef(0);
  // Media events that our own following of the partner will cause, so they are not sent back.
  const expectedRef = useRef({ play: 0, pause: 0, seek: null as { time: number; until: number } | null });
  const playBlockedRef = useRef(false);
  const newShowingRef = useRef(false); // only a showing nobody has touched starts by itself
  // Acts on an embedded film through 2.x; false where there is none to act on.
  const driveEmbeddedRef = useRef<(type: "toggle" | "pause") => boolean>(() => false);

  const couplePosition = () => {
    const { status, currentTime, at } = positionRef.current;
    const elapsed = status === "playing" ? Math.max(0, serverNow(clockOffsetRef.current) - at) / 1000 : 0;
    return { status, currentTime: currentTime + elapsed };
  };

  const followVideo = (video: HTMLVideoElement, to: { status: "playing" | "paused"; currentTime: number }, slack: number) => {
    const expected = expectedRef.current;
    const time = Math.min(to.currentTime, video.duration || to.currentTime);
    if (Math.abs(video.currentTime - time) > slack) {
      expected.seek = { time, until: Date.now() + 15000 };
      video.currentTime = time;
    }
    if (to.status === "playing") {
      expected.pause = 0;
      if (!video.paused) return;
      expected.play = Date.now() + 8000;
      video.play().catch(() => {
        expected.play = 0;
        playBlockedRef.current = true;
      });
    } else {
      expected.play = 0;
      if (video.paused) return;
      expected.pause = Date.now() + 8000;
      video.pause();
    }
  };

  const isOwnEcho = (video: HTMLVideoElement, event: "play" | "pause" | "seek") => {
    const expected = expectedRef.current;
    if (event === "seek") {
      const seek = expected.seek;
      if (!seek || Date.now() > seek.until || Math.abs(video.currentTime - seek.time) >= 2) return false;
      expected.seek = null;
      return true;
    }
    if (Date.now() > expected[event]) return false;
    expected[event] = 0;
    return true;
  };

  // Offline actions are dropped: queued, they would pull the partner back on reconnect.
  const sendPlayback = (video: HTMLVideoElement, status: "playing" | "paused") => {
    newShowingRef.current = false;
    positionRef.current = { status, currentTime: video.currentTime, at: serverNow(clockOffsetRef.current) };
    if (!socket?.connected) return;
    socket.emit("cinema_state_change", {
      relationshipId: getRelationshipId(user?.relationshipId || ""),
      status,
      currentTime: video.currentTime,
    });
  };

  // New UI specific states
  const [chatOpen, setChatOpen] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; message: ChatMessage } | null>(null);
  const [copyToast, setCopyToast] = useState(false);

  const showActionToast = useCallback((message: string, icon = "🎬") => {
    setActionToast({ message, icon });
  }, []);

  // Copy message text to clipboard
  const handleCopyMessage = useCallback((text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopyToast(true);
      setTimeout(() => setCopyToast(false), 2000);
    });
    setContextMenu(null);
  }, []);

  // Handle reply to message
  const handleReplyTo = useCallback((msg: ChatMessage) => {
    setReplyingTo(msg);
    setContextMenu(null);
  }, []);

  // Handle right-click / long-press on message
  const handleMessageContextMenu = useCallback((e: React.MouseEvent | React.TouchEvent, msg: ChatMessage) => {
    e.preventDefault();
    const clientX = 'touches' in e ? e.touches[0]?.clientX ?? 0 : e.clientX;
    const clientY = 'touches' in e ? e.touches[0]?.clientY ?? 0 : e.clientY;
    setContextMenu({ x: clientX, y: clientY, message: msg });
  }, []);

  // Close context menu on outside click
  useEffect(() => {
    if (!contextMenu) return;
    const handleClick = () => setContextMenu(null);
    window.addEventListener('click', handleClick);
    window.addEventListener('touchstart', handleClick);
    return () => {
      window.removeEventListener('click', handleClick);
      window.removeEventListener('touchstart', handleClick);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!actionToast) return;
    const timer = setTimeout(() => setActionToast(null), 3000);
    return () => clearTimeout(timer);
  }, [actionToast]);

  const socket = getSocket();

  // Mark messages as seen when chat is open
  useEffect(() => {
    if (chatOpen && chatMessages.length > 0) {
      const relId = user?.relationshipId ? getRelationshipId(user.relationshipId) : "";
      if (relId && socket) {
        const unseenPartnerMsgs = chatMessages.filter(m => !m.isSelf && m.status !== "seen");
        if (unseenPartnerMsgs.length > 0) {
          socket.emit("cinema_chat_seen", {
            relationshipId: relId,
            messageIds: unseenPartnerMsgs.map(m => m.id),
          });
          setChatMessages(prev => prev.map(m =>
            !m.isSelf && m.status !== "seen" ? { ...m, status: "seen" as const } : m
          ));
        }
      }
    }
  }, [chatOpen, chatMessages, socket, user]);
  const [controlsVisible, setControlsVisible] = useState(true);
  const controlsTimerRef = useRef<NodeJS.Timeout | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  // Keyboard shortcuts (Phase 5.3)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if typing in input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      switch(e.key.toLowerCase()) {
        case ' ':
          if (session?.showStarted) {
            // A video the app plays itself: act on it, and its own events tell the partner.
            const video = videoRef.current;
            // Focused, the video toggles on Space by itself; doing it here too would undo it.
            if (video && e.target === video) break;
            e.preventDefault();
            if (video) {
              if (video.paused) video.play().catch(() => {});
              else video.pause();
              break;
            }
            if (driveEmbeddedRef.current("toggle")) break;
            const relId = user?.relationshipId ? (typeof user.relationshipId === "string" ? user.relationshipId : user.relationshipId._id) : "";
            if (session.status === 'playing') {
              if (relId && socket?.connected && session.watchLink !== 'local') socket.emit('cinema_state_change', { relationshipId: relId, status: 'paused', currentTime: couplePosition().currentTime });
            } else {
              if (relId && socket?.connected && session.watchLink !== 'local') socket.emit('cinema_state_change', { relationshipId: relId, status: 'playing', currentTime: couplePosition().currentTime });
            }
          }
          break;
        case 'f':
          e.preventDefault();
          if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(console.error);
          } else {
            document.exitFullscreen();
          }
          break;
        case 'm':
          if (videoRef.current) {
            videoRef.current.muted = !videoRef.current.muted;
          }
          break;
        case 'd':
          break;
        case 'escape':
          if (document.fullscreenElement) {
            document.exitFullscreen();
          }
          break;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [session, socket, user]);

  // Smart auto-pause on tab switch (Phase 5.5)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden && videoRef.current) {
        videoRef.current.pause(); // says nothing if already paused
      } else if (document.hidden && driveEmbeddedRef.current("pause")) {
        // the extension paused the embedded film, if it was playing
      } else if (document.hidden && session?.status === 'playing') {
        const relId = user?.relationshipId ? (typeof user.relationshipId === "string" ? user.relationshipId : user.relationshipId._id) : "";
        if (relId && socket?.connected && session.watchLink !== 'local') socket.emit('cinema_state_change', { relationshipId: relId, status: 'paused', currentTime: couplePosition().currentTime });
      } else if (!document.hidden && session?.showStarted) {
        showActionToast("Welcome back! Press play to resume", "👋");
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [session, socket, user, showActionToast]);

  // Sync heartbeat indicator (Phase 5.6)
  useEffect(() => {
    if (!session?.showStarted || !socket) return;
    
    // Only while connected: queued, an old ping would be answered long after it was sent.
    const ping = () => {
      if (socket.connected) socket.volatile.emit('cinema_heartbeat_ping', { timestamp: Date.now() });
    };
    const interval = setInterval(ping, 10000);

    const handlePong = (data: { timestamp: number; serverTime?: number }) => {
      // An answer that sat out a disconnection would put the clock wrong.
      if (Date.now() - data.timestamp > 5000) return;
      setLatency(Date.now() - data.timestamp);
      if (data.serverTime) clockOffsetRef.current = data.serverTime - (data.timestamp + Date.now()) / 2;
    };

    socket.on('cinema_heartbeat_pong', handlePong);
    socket.on('connect', ping);
    ping();
    return () => {
      clearInterval(interval);
      socket.off('cinema_heartbeat_pong', handlePong);
      socket.off('connect', ping);
    };
  }, [session?.showStarted, socket]);


  // Chat Enhancement States
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false);
  const [activeStickerPack, setActiveStickerPack] = useState<string>("romantic");
  const [isPartnerTyping, setIsPartnerTyping] = useState(false);
  const [chatSoundEnabled, setChatSoundEnabled] = useState(true);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"chat" | "settings">("chat");

  // Language States
  const [subtitleLang, setSubtitleLang] = useState<string>("en");
  const [audioLang, setAudioLang] = useState<string>("original");

  // Sticker Packs Data
  const stickerPacks: Record<string, { label: string; icon: string; stickers: string[] }> = {
    romantic: {
      label: "Romantic",
      icon: "💕",
      stickers: ["💏", "💑", "💝", "💗", "🫶", "🥰", "😘", "💐", "🌹", "🫂", "💋", "💞", "💓", "💘", "😍", "🥺", "🤗", "💌", "👩‍❤️‍👨", "💟"],
    },
    reactions: {
      label: "Reactions",
      icon: "🤣",
      stickers: ["🤣", "😭", "🤯", "🥵", "💀", "👏", "🙈", "🫠", "🤤", "😈", "🫣", "😤", "🥶", "🤡", "👀", "🫡", "😎", "🤩", "😬", "🫢"],
    },
    cozy: {
      label: "Cozy Vibes",
      icon: "🧸",
      stickers: ["🧸", "🕯️", "🌙", "☕", "🍿", "🎬", "🛋️", "🫕", "🧁", "🎶", "🌸", "🦋", "🍰", "🎀", "🫧", "✨", "🌻", "🍫", "🥂", "🎠"],
    },
    kaomoji: {
      label: "Kaomoji",
      icon: "ʕ•ᴥ•ʔ",
      stickers: [
        "(づ￣ ³￣)づ",
        "♡(ˆ‿ˆ)",
        "(っ˘з(˘⌣˘ )",
        "₍ᐢ..ᐢ₎♡",
        "(⁄ ⁄•⁄ω⁄•⁄ ⁄)",
        "(*≧ω≦)",
        "(´,,•ω•,,)♡",
        "( ˘ ³˘)♥",
        "ʕ•ᴥ•ʔ",
        "(◕‿◕✿)",
        "( ˶ˆᗜˆ˵ )",
        "(ᵔᴥᵔ)",
        "♡( ◡‿◡ )",
        "( ⸝⸝´꒳`⸝⸝)",
        "٩(◕‿◕｡)۶",
        "(✿◠‿◠)",
        "꒰ ˶• ༝ •˶꒱",
        "( ⓛ ω ⓛ *)",
        "ε(´•₎ •`)з",
        "(ノ´ヮ`)ノ*: ・゚✧",
      ],
    },
  };

  // Quick emoji row for chat
  const quickEmojis = ["💖", "😂", "🔥", "😍", "👀", "😭", "🥺", "🫶"];


  useEffect(() => () => timeoutsRef.current.forEach(clearTimeout), []);

  const {
    active: isExtensionActive,
    syncing: isSyncing,
    label: syncLabel,
    controls: detectedControls,
    send: sendToExtension,
    drivesPlayer,
  } = useCinemaExtension(socket, playerFrameRef, session?.watchLink, clockOffsetRef);

  useEffect(() => {
    driveEmbeddedRef.current = (type) => {
      if (!drivesPlayer || !playerFrameRef.current) return false;
      sendToExtension({ type });
      return true;
    };
  });

  const sendControlClick = (category: "servers" | "languages" | "episodes" | "quality", index: number) => {
    sendToExtension({ type: "click", category, index });
    playSound("tap");
  };

  // Aspect ratio fill state
  const [videoFitMode, setVideoFitMode] = useState<"contain" | "cover" | "fill">("cover");

  const handleToggleAspectMode = () => {
    const nextMode = videoFitMode === "contain" ? "cover" : videoFitMode === "cover" ? "fill" : "contain";
    setVideoFitMode(nextMode);
    playSound("tap");

    sendToExtension({ type: "aspect", mode: nextMode });
  };

  // Request a rescan from the extension
  const requestControlRescan = () => {
    sendToExtension({ type: "rescan" });
    playSound("tap");
  };

  // Player Source switching states
  const [activeSource, setActiveSource] = useState<string>("default");
  const [resolvingSource, setResolvingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [cachedAlternativeLinks, setCachedAlternativeLinks] = useState<Record<string, Record<string, string>>>({});
  const [gdriveLink, setGdriveLink] = useState("");
  const [gdriveTitle, setGdriveTitle] = useState("");
  const [gdrivePlayerMode, setGdrivePlayerMode] = useState<"iframe" | "html5">("iframe");
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [videoMuted, setVideoMuted] = useState(false);
  const localFileUrl = useMemo(() => {
    return localFile ? URL.createObjectURL(localFile) : "";
  }, [localFile]);

  // Map of all IMDB-based embed sources (key → url builder fn)
  const altSourceBuilders: Record<string, (imdbId: string, mediaType: string, title?: string) => string> = {
    vidsrc_to: (id, t) => `https://vidsrc.to/embed/${t}/${id}`,
    vidsrc_me: (id, t) => `https://vidsrc.me/embed/${t}/${id}`,
    vidsrc_xyz: (id, t) => `https://vidsrc.xyz/embed/${t}/${id}`,
    vidsrcme_ru: (id, t) => `https://vidsrcme.ru/embed/${t}/${id}`,
    two_embed: (id) => `https://2embed.cc/embed/${id}`,
    multiembed: (id, t) => `https://multiembed.mov/directstream.php?video_id=${id}&tmdb=0`,
    embedsu: (id, t) => `https://embed.su/embed/${t}/${id}`,
    autoembed: (id, t) => `https://player.autoembed.cc/embed/${t}/${id}`,
    smashystream: (id, t) => `https://player.smashy.stream/${t}/${id}`,
    miruro: (id, t, title) => `https://www.miruro.ru/search?query=${encodeURIComponent(title || "")}`,
  };

  // Map of TMDB-based sources (key → url builder fn using TMDB ID)
  const tmdbSourceBuilders: Record<string, (tmdbId: string, mediaType: string, title?: string) => string> = {
    cineby: (id, t) => `https://www.cineby.at/${t}/${id}?play=true`,
    bflix: (id, t) => `https://bflixs.us/${t}/${id}`,
  };

  useEffect(() => {
    if (session?.watchLink) {
      // Check Google Drive link
      if (session.watchLink.includes("drive.google.com")) {
        setActiveSource("gdrive");
        return;
      }
      // Check IMDB-based sources
      const knownImdb = Object.entries(altSourceBuilders).find(([, builder]) => {
        const testUrl = builder("tt0000000", "movie");
        const domain = new URL(testUrl).hostname;
        return session.watchLink?.includes(domain);
      });
      if (knownImdb) {
        setActiveSource(knownImdb[0]);
        return;
      }
      // Check TMDB-based sources
      const knownTmdb = Object.entries(tmdbSourceBuilders).find(([, builder]) => {
        const testUrl = builder("0", "movie");
        const domain = new URL(testUrl).hostname;
        return session.watchLink?.includes(domain);
      });
      setActiveSource(knownTmdb ? knownTmdb[0] : "default");
    }
  }, [session?.watchLink]);

  const handleSourceChange = async (sourceKey: string) => {
    if (!session || !socket || !user) return;
    setActiveSource(sourceKey);

    const titleEnc = encodeURIComponent(session.movieTitle || "");
    const mediaType = session.movieType === "movie" ? "movie" : "tv";
    let targetLink = "";

    let tmdbId: string | null = null;
    if (sourceKey === "cineby" || sourceKey === "bflix" || sourceKey === "vidsrc_to" || sourceKey === "embedsu") {
      try {
        const res = await fetch(`https://api2.imdb4.shop/api/search2/${titleEnc}?page=0`);
        if (res.ok) {
          const data = await res.json();
          const results = data.results || [];
          const matched = results.filter((r: any) => (r.media_type === "movie" ? "movie" : "tv") === mediaType);
          const best = matched[0] || results[0];
          if (best && (best.id || best.tmdb_id)) {
            tmdbId = String(best.id || best.tmdb_id);
          }
        }
      } catch {}
    }

    if (sourceKey === "cineby") {
      targetLink = tmdbId 
        ? `https://www.cineby.at/${mediaType}/${tmdbId}?play=true`
        : `https://www.cineby.at/${mediaType}/${titleEnc}?play=true`;
    }
    else if (sourceKey === "bflix") targetLink = tmdbId ? `https://bflixs.us/${mediaType}/${tmdbId}` : `https://bflixs.us/${mediaType}/${titleEnc}`;
    else if (sourceKey === "miruro") targetLink = `https://www.miruro.ru/search?query=${titleEnc}`;
    else if (sourceKey === "vidsrc_to") targetLink = tmdbId ? `https://vidsrc.to/embed/${mediaType}/${tmdbId}` : `https://vidsrc.to/embed/${mediaType}/${titleEnc}`;
    else if (sourceKey === "vidsrc_me") targetLink = `https://vidsrc.me/embed/${mediaType}/${titleEnc}`;
    else if (sourceKey === "vidsrcme_ru") targetLink = `https://vidsrcme.ru/embed/${mediaType}/${titleEnc}`;
    else if (sourceKey === "vidsrc_xyz") targetLink = `https://vidsrc.xyz/embed/${mediaType}/${titleEnc}`;
    else if (sourceKey === "two_embed") targetLink = `https://2embed.cc/embed/${titleEnc}`;
    else if (sourceKey === "multiembed") targetLink = `https://multiembed.mov/directstream.php?video_id=${titleEnc}&tmdb=0`;
    else if (sourceKey === "embedsu") targetLink = tmdbId ? `https://embed.su/embed/${mediaType}/${tmdbId}` : `https://embed.su/embed/${mediaType}/${titleEnc}`;
    else if (sourceKey === "autoembed") targetLink = `https://player.autoembed.cc/embed/${mediaType}/${titleEnc}`;
    else if (sourceKey === "smashystream") targetLink = `https://player.smashy.stream/${mediaType}/${titleEnc}`;
    else targetLink = `https://1hd.art/search?keyword=${titleEnc}`;

    const relId = getRelationshipId(user.relationshipId);
    if (session.showStarted) {
      socket.emit("cinema_change_source", {
        relationshipId: relId,
        watchLink: targetLink,
        sourceKey,
      });
    } else {
      socket.emit("cinema_select_movie", {
        relationshipId: relId,
        movieId: session.movieId,
        movieTitle: session.movieTitle,
        movieType: session.movieType,
        watchLink: targetLink,
      });
    }
    // A new source starts over, here as on the server, before the new player loads.
    positionRef.current = { status: "paused", currentTime: 0, at: 0 };
    newShowingRef.current = true;
    setSession((prev) => (prev ? { ...prev, watchLink: targetLink } : prev));
    playSound("chime");
    showActionToast(`Switched source to ${sourceKey}`, "🌟");
  };

  // Lobby states
  const [movies, setMovies] = useState<any[]>([]);
  const [loadingMovies, setLoadingMovies] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState<"watchlist" | "watched">("watchlist");

  const lobbyLoad = useLoadStatus();
  const [loadingMovieId, setLoadingMovieId] = useState<string | null>(null);

  const fetchLobbyMovies = async () => {
    try {
      setLoadingMovies(true);
      const res = await api.get("/movies");
      if (res.data.success) {
        setMovies(res.data.data || []);
        lobbyLoad.ok();
      }
    } catch (err) {
      console.error("Failed to fetch lobby movies:", err);
      lobbyLoad.fail();
    } finally {
      setLoadingMovies(false);
    }
  };

  useEffect(() => {
    if (session && !session.movieId) {
      fetchLobbyMovies();
    }
    // Clean up localFile if the watchLink changes away from local
    if (!session || session.watchLink !== "local") {
      setLocalFile(null);
    }
  }, [session?.movieId, session?.watchLink]);

  // What the socket handlers need from the latest render; kept current further down.
  const latestRef = useRef<{
    chatOpen: boolean;
    chatSoundEnabled: boolean;
    playSound: typeof playSound;
    triggerReaction: (emoji: string, count?: number) => void;
    triggerPopcornFight: () => void;
  } | null>(null);

  // Socket Core Subscriptions
  useEffect(() => {
    if (!socket || !user || !user.relationshipId) return;

    const relId = getRelationshipId(user.relationshipId);

    const play = (name: Parameters<typeof playSound>[0]) => latestRef.current?.playSound(name);
    const listeners: [string, () => void][] = [];
    const listen = <A extends unknown[]>(event: string, handler: (...args: A) => void) => {
      listeners.push([event, handler as () => void]);
      socket.on(event, handler);
    };

    const handleConnect = () => {
      console.log("Cinema Page: Socket connected, joining room:", relId);
      socket.emit("join_cinema", { relationshipId: relId });
    };

    if (socket.connected) {
      handleConnect();
    }
    listen("connect", handleConnect);

    let dropped = false;
    listen("disconnect", () => (dropped = true));

    // Listen to session state
    listen("cinema_session_state", (activeSession: CinemaSession | null) => {
      console.log("Cinema session state updated:", activeSession);
      setSession(activeSession);
      if (activeSession) {
        const { status, currentTime, updatedAt } = activeSession;
        newShowingRef.current = !activeSession.played;
        positionRef.current = { status, currentTime, at: updatedAt ?? serverNow(clockOffsetRef.current) };
        // Back after a drop: join the others where they are now.
        if (dropped && videoRef.current) followVideo(videoRef.current, couplePosition(), 1.5);
        dropped = false;
      }
      if (activeSession) {
        const present = activeSession.participants.length > 1;
        setIsPartnerPresent(present);

        // Update active server attribute on body for content.js
        if (activeSession.activeServer) {
          document.body.setAttribute("data-love-sync-server", activeSession.activeServer);
        } else {
          document.body.removeAttribute("data-love-sync-server");
        }
      }
    });

    listen("cinema_state_changed", (data: { status: "playing" | "paused"; currentTime: number; userId: string }) => {
      if (data.userId === user?._id) return;
      
      newShowingRef.current = false;
      positionRef.current = { status: data.status, currentTime: data.currentTime, at: serverNow(clockOffsetRef.current) };
      const video = videoRef.current;
      if (!video) return;

      const partnerName = "Partner";
      const formattedTime = formatTime(data.currentTime);

      if (Math.abs(video.currentTime - data.currentTime) > 1.5) {
        play("seek");
        showActionToast(`${partnerName} skipped to ${formattedTime}`, "⏩");
      }

      followVideo(video, data, 1.5);
      if (data.status === "playing") {
        play("play");
        showActionToast(`${partnerName} resumed playback`, "▶️");
      } else {
        play("pause");
        showActionToast(`${partnerName} paused the movie`, "⏸️");
      }
    });

    listen("cinema_server_changed", (data: { server: string }) => {
      document.body.setAttribute("data-love-sync-server", data.server);
      play("chime");
      showActionToast(`Server switched to ${data.server}`, "🖥️");
    });

    // Listen to source changes from partner (syncs the dropdown)
    listen("cinema_source_changed", (data: { sourceKey: string; watchLink: string }) => {
      setActiveSource(data.sourceKey);
      play("chime");
      showActionToast("Stream source updated", "🎬");
    });

    // Listen to partner presence changes
    listen("partner_joined_cinema", () => {
      setIsPartnerPresent(true);
      play("chime");
    });

    listen("partner_left_cinema", () => {
      setIsPartnerPresent(false);
      play("whoosh");
    });

    // Listen to chat messages
    listen("cinema_chat_received", (msg: { text: string; senderName: string; createdAt: string; type?: "text" | "sticker"; replyTo?: { id: string; senderName: string; text: string } }) => {
      setChatMessages((prev) => [
        ...prev,
        {
          id: Math.random().toString(),
          senderName: msg.senderName,
          text: msg.text,
          isSelf: false,
          createdAt: msg.createdAt,
          type: msg.type || "text",
          status: "delivered",
          replyTo: msg.replyTo,
        },
      ]);
      if (latestRef.current?.chatSoundEnabled) play("notification");
      setIsPartnerTyping(false);

      // Increment unread count if chat drawer is closed
      if (!latestRef.current?.chatOpen) {
        setUnreadChatCount((prev) => prev + 1);
      }
    });

    // Listen to seen receipts from partner
    listen("cinema_chat_seen", (data: { messageIds: string[] }) => {
      setChatMessages((prev) =>
        prev.map((m) =>
          data.messageIds.includes(m.id) ? { ...m, status: "seen" as const } : m
        )
      );
    });

    // Listen to typing indicator
    listen("cinema_typing_status", (data: { isTyping: boolean }) => {
      setIsPartnerTyping(data.isTyping);
      // Auto-clear typing after 4s if no stop event received
      if (data.isTyping) {
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => setIsPartnerTyping(false), 4000);
      }
    });

    // Listen to emoji reactions
    listen("cinema_reaction_received", (data: { emoji: string }) => {
      latestRef.current?.triggerReaction(data.emoji, 1);
      play("pop");
    });

    // Listen to popcorn throwing
    listen("cinema_popcorn_thrown", () => {
      latestRef.current?.triggerPopcornFight();
      play("pop");
    });

    // Listen to cuddle alerts
    listen("cinema_cuddle_received", (data: { senderName: string }) => {
      setCuddleAlert({ visible: true, sender: data.senderName });
      latestRef.current?.triggerReaction("💖", 12);
      play("success");
      setTimeout(() => setCuddleAlert(null), 4000);
    });

    // Listen to shared snacks checklist
    listen("cinema_snacks_synced", (data: { snacks: Record<string, boolean> }) => {
      setSnacks(data.snacks);
      play("tap");
    });

    // Listen to synced subtitles/audio
    listen("cinema_language_synced", (data: { subtitleLang: string; audioLang: string }) => {
      setSubtitleLang(data.subtitleLang);
      setAudioLang(data.audioLang);
      play("chime");
    });

    // Listen to show starting
    listen("cinema_show_started", () => {
      setSession((prev) => {
        if (!prev) return null;
        return { ...prev, showStarted: true };
      });
      play("success");
    });

    return () => {
      for (const [event, handler] of listeners) socket.off(event, handler);
      socket.emit("leave_cinema", { relationshipId: relId });
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    };
  }, [user?.relationshipId]);

  // Auto-scroll chat
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    chatEndRef.current?.scrollIntoView({ behavior: still ? "instant" : "smooth" });
  }, [chatMessages]);

  // Auto-hide controls triggers
  const showControlsTemporarily = () => {
    setControlsVisible(true);
    if (controlsTimerRef.current) {
      clearTimeout(controlsTimerRef.current);
    }
    controlsTimerRef.current = setTimeout(() => {
      if (!chatOpen && session?.showStarted) {
        setControlsVisible(false);
      }
    }, 3500);
  };

  useEffect(() => {
    const handleMouseMove = () => {
      showControlsTemporarily();
    };
    const handleTouchStart = () => {
      showControlsTemporarily();
    };
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    showControlsTemporarily();
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("touchstart", handleTouchStart);
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    };
  }, [chatOpen, session?.showStarted]);

  // Reaction Animation Generators — Smooth 60FPS Floating Emojis
  const triggerReaction = useCallback((emoji: string, count = 1) => {
    if (!chatSoundEnabled && isPartnerPresent) {
      playSound("pop");
    }
    // With reduced motion they appear in place and fade.
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const newParticles = Array.from({ length: count }).map(() => ({
      emoji,
      x: 15 + Math.random() * 70,
      y: still ? 35 + Math.random() * 50 : 105,
      opacity: 1,
      vy: still ? 0 : -(0.12 + Math.random() * 0.18),
      scale: 0.8 + Math.random() * 0.35,
      swayOffset: Math.random() * 100,
      sway: still ? 0 : 0.05,
      fade: still ? 0.008 : 0.0025
    }));
    
    particlesRef.current = [...particlesRef.current, ...newParticles].slice(-35);
    
    if (!animationFrameRef.current) {
      let lastTime = performance.now();

      const animate = (currentTime: number) => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!ctx || !canvas) {
          animationFrameRef.current = requestAnimationFrame(animate);
          return;
        }
        
        const delta = Math.min((currentTime - lastTime) / 16.67, 2);
        lastTime = currentTime;

        const rect = canvas.getBoundingClientRect();
        if (canvas.width !== Math.floor(rect.width) || canvas.height !== Math.floor(rect.height)) {
          canvas.width = Math.floor(rect.width) || window.innerWidth;
          canvas.height = Math.floor(rect.height) || window.innerHeight;
        }

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        let activeParticles = false;
        
        particlesRef.current.forEach(p => {
          if (p.opacity > 0) {
            activeParticles = true;
            p.y += p.vy * delta;
            p.x += Math.sin((currentTime / 400) + (p.swayOffset || 0)) * (p.sway ?? 0.05) * delta;
            p.opacity -= (p.fade ?? 0.0025) * delta;
            
            ctx.globalAlpha = Math.max(0, p.opacity);
            ctx.font = `${Math.floor(p.scale * 26)}px sans-serif`;
            ctx.fillText(p.emoji, (p.x / 100) * canvas.width, (p.y / 100) * canvas.height);
          }
        });
        
        particlesRef.current = particlesRef.current.filter(p => p.opacity > 0);
        
        if (activeParticles) {
          animationFrameRef.current = requestAnimationFrame(animate);
        } else {
          animationFrameRef.current = 0;
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      };
      animationFrameRef.current = requestAnimationFrame(animate);
    }
  }, [chatSoundEnabled, isPartnerPresent, playSound]);

  const triggerPopcornFight = useCallback(() => {
    triggerReaction('🍿', 16);
  }, [triggerReaction]);

  useEffect(() => {
    latestRef.current = { chatOpen, chatSoundEnabled, playSound, triggerReaction, triggerPopcornFight };
  });

  // User Actions Handlers
  const handleSendReaction = (emoji: string) => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);
    triggerReaction(emoji, 1);
    playSound("pop");
    socket.emit("cinema_reaction", { relationshipId: relId, emoji });
  };

  const handleThrowPopcorn = () => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);
    triggerPopcornFight();
    playSound("pop");
    socket.emit("cinema_throw_popcorn", { relationshipId: relId });
  };

  const handleSendCuddle = () => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);
    triggerReaction("💖", 10);
    playSound("success");
    socket.emit("cinema_send_cuddle", {
      relationshipId: relId,
      senderName: user.name || "Partner",
    });
  };

  const handleToggleReady = () => {
    if (!socket || !user || !user.relationshipId || !session) return;
    const relId = getRelationshipId(user.relationshipId);
    const isReady = session.readyUsers?.includes(user._id) || false;
    socket.emit("cinema_ready_toggle", { relationshipId: relId, ready: !isReady });
    playSound("tap");
  };

  const handleSearchMiruroDirect = (queryTitle: string) => {
    if (!socket || !user || !user.relationshipId || !queryTitle.trim()) return;
    const relId = getRelationshipId(user.relationshipId);
    const title = queryTitle.trim();
    const searchUrl = `https://www.miruro.ru/search?query=${encodeURIComponent(title)}`;

    socket.emit("cinema_select_movie", {
      relationshipId: relId,
      movieId: `miruro-${Date.now()}`,
      movieTitle: title,
      movieType: "anime",
      watchLink: searchUrl,
    });
    setActiveSource("miruro");
    playSound("chime");
    showActionToast(`Searching "${title}" on Miruro`, "🌸");
  };

  const handleLoadMovie = async (movie: any) => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);
    let link = movie.watchLink || "";

    const isAnime = await isAnimeTitleAsync(movie.title, movie.type, movie.genre, movie.category);

    // If title is an Anime or lacks direct link, default/first search on Miruro. A film's own file or Drive link stays.
    const hasOwnLink = isDirectVideoLink(link) || link.includes("drive.google.com");
    const useMiruro = !hasOwnLink && (isAnime || (!link && !!movie.title));
    if (useMiruro) {
      link = `https://www.miruro.ru/search?query=${encodeURIComponent(movie.title || "")}`;
      setActiveSource("miruro");
    }

    // If watchlist movie contains a Google Drive link, parse it and set correct ID prefix
    if (link.includes("drive.google.com")) {
      const fileIdMatch = link.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || link.match(/[?&]id=([a-zA-Z0-9_-]+)/);
      const fileId = fileIdMatch ? fileIdMatch[1] : null;
      if (fileId) {
        link = `https://drive.google.com/file/d/${fileId}/preview`;
        socket.emit("cinema_select_movie", {
          relationshipId: relId,
          movieId: `gdrive-${fileId}`,
          movieTitle: movie.title,
          movieType: movie.type,
          watchLink: link,
        });
        playSound("chime");
        return;
      }
    }

    socket.emit("cinema_select_movie", {
      relationshipId: relId,
      movieId: movie._id,
      movieTitle: movie.title,
      movieType: movie.type || (isAnime ? "anime" : "movie"),
      watchLink: link,
    });
    if (useMiruro) setActiveSource("miruro");
    playSound("chime");
  };

  const handleLoadGDriveLink = (link: string, customTitle?: string) => {
    if (!socket || !user || !user.relationshipId || !link) return;
    const relId = getRelationshipId(user.relationshipId);

    // If it is a Google Drive link, extract file ID and format to preview
    if (link.includes("drive.google.com")) {
      const fileIdMatch = link.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || link.match(/[?&]id=([a-zA-Z0-9_-]+)/);
      const fileId = fileIdMatch ? fileIdMatch[1] : null;

      if (!fileId) {
        setSourceError("Invalid Google Drive link format. Make sure it contains '/file/d/FILE_ID'.");
        setTimeout(() => setSourceError(null), 5000);
        return;
      }

      const embedUrl = `https://drive.google.com/file/d/${fileId}/preview`;
      const title = customTitle?.trim() || "Shared Google Drive Video";

      socket.emit("cinema_select_movie", {
        relationshipId: relId,
        movieId: `gdrive-${fileId}`,
        movieTitle: title,
        movieType: "movie",
        watchLink: embedUrl,
      });
    } else {
      // If it is any other URL, load it directly as a custom stream
      const title = customTitle?.trim() || link.split("/").pop()?.split("?")[0] || "Custom Stream";
      
      socket.emit("cinema_select_movie", {
        relationshipId: relId,
        movieId: `custom-${Date.now()}`,
        movieTitle: decodeURIComponent(title),
        movieType: "movie",
        watchLink: link.trim(),
      });
    }

    playSound("chime");
    setGdriveLink("");
    setGdriveTitle("");
    setActiveSource("gdrive");
  };

  const handleChangeMovie = () => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);
    socket.emit("cinema_select_movie", {
      relationshipId: relId,
      movieId: "",
      movieTitle: "",
      movieType: "",
      watchLink: "",
    });
    playSound("whoosh");
  };

  const handleToggleSnack = (key: string) => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);
    const updated = { ...snacks, [key]: !snacks[key] };
    setSnacks(updated);
    playSound("tap");
    socket.emit("cinema_sync_snacks", { relationshipId: relId, snacks: updated });
  };

  const handleServerChange = (serverKey: string) => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);
    socket.emit("cinema_change_server", { relationshipId: relId, server: serverKey });
    playSound("tap");
  };

  const handleLanguageSync = (sub: string, aud: string) => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);
    socket.emit("cinema_sync_language", {
      relationshipId: relId,
      subtitleLang: sub,
      audioLang: aud,
    });
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);

    const replyData = replyingTo ? {
      id: replyingTo.id,
      senderName: replyingTo.senderName,
      text: replyingTo.text,
    } : undefined;

    const newMsg: ChatMessage = {
      id: Math.random().toString(),
      senderName: user.name.split(" ")[0],
      text: chatInput,
      isSelf: true,
      createdAt: new Date().toISOString(),
      type: "text",
      status: "sent",
      replyTo: replyData,
    };

    setChatMessages((prev) => [...prev, newMsg]);
    socket.emit("cinema_chat", {
      relationshipId: relId,
      text: chatInput,
      senderName: user.name.split(" ")[0],
      type: "text",
      replyTo: replyData,
    });

    // Stop typing indicator
    socket.emit("cinema_typing", { relationshipId: relId, isTyping: false });
    setChatInput("");
    setReplyingTo(null);
    setStickerPickerOpen(false);
    playSound("tap");
  };

  const handleSendSticker = (stickerText: string) => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);

    const replyData = replyingTo ? {
      id: replyingTo.id,
      senderName: replyingTo.senderName,
      text: replyingTo.text,
    } : undefined;

    const newMsg: ChatMessage = {
      id: Math.random().toString(),
      senderName: user.name.split(" ")[0],
      text: stickerText,
      isSelf: true,
      createdAt: new Date().toISOString(),
      type: "sticker",
      status: "sent",
      replyTo: replyData,
    };

    setChatMessages((prev) => [...prev, newMsg]);
    socket.emit("cinema_chat", {
      relationshipId: relId,
      text: stickerText,
      senderName: user.name.split(" ")[0],
      type: "sticker",
      replyTo: replyData,
    });

    setReplyingTo(null);
    setStickerPickerOpen(false);
    playSound("pop");
  };

  const handleChatTyping = () => {
    if (!socket || !user || !user.relationshipId) return;
    const relId = getRelationshipId(user.relationshipId);
    socket.emit("cinema_typing", { relationshipId: relId, isTyping: true });
  };

  // Relative time formatter for chat timestamps
  const getRelativeTime = (dateStr: string) => {
    const now = Date.now();
    const then = new Date(dateStr).getTime();
    const diff = Math.floor((now - then) / 1000);
    if (diff < 10) return "just now";
    if (diff < 60) return `${diff}s ago`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return new Date(dateStr).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const toggleChat = () => {
    if (!chatOpen) {
      setUnreadChatCount(0);
    }
    setChatOpen(!chatOpen);
    playSound("tap");
  };

  // Video Frame Iframe Builder
  const playerIframe = useMemo(() => {
    if (!session || !session.watchLink) {
      return (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center text-muted-foreground p-8 bg-zinc-950/90 z-20">
              <Film className="w-16 h-16 mb-4 text-muted-foreground animate-pulse" />
              <p className="text-base font-bold text-muted-foreground">No stream link found for this movie</p>
              <p className="text-xs text-muted-foreground mt-2 max-w-sm">Configure a direct watch link or sync playback with the browser extension.</p>
            </div>
      );
    }

    // Direct event listener props to sync HTML5 video elements without extension dependencies
    const syncVideoProps = {
      ref: videoRef,
      // Start where the couple is, not at the beginning (which would rewind the partner).
      onLoadedMetadata: (e: React.SyntheticEvent<HTMLVideoElement>) => {
        const video = e.currentTarget;
        const to = couplePosition();
        playBlockedRef.current = false;
        if (newShowingRef.current && to.status === "paused" && to.currentTime < 1) {
          // A new film starts by itself, as before.
          video.play().catch(() => (playBlockedRef.current = true));
        } else {
          followVideo(video, to, 0.5);
        }
      },
      onPlay: (e: React.SyntheticEvent<HTMLVideoElement>) => {
        const video = e.currentTarget;
        if (isOwnEcho(video, "play")) return;
        const blocked = playBlockedRef.current;
        playBlockedRef.current = false;
        // The browser would not start it for us, so this press catches up and says nothing.
        if (blocked && positionRef.current.status === "playing") return followVideo(video, couplePosition(), 1.5);
        expectedRef.current.pause = 0;
        sendPlayback(video, "playing");
        playSound("play");
        showActionToast("Resumed playback", "▶️");
      },
      onPause: (e: React.SyntheticEvent<HTMLVideoElement>) => {
        const video = e.currentTarget;
        if (isOwnEcho(video, "pause")) return;
        expectedRef.current.play = 0;
        sendPlayback(video, "paused");
        playSound("pause");
        showActionToast("Paused playback", "⏸️");
      },
      onSeeked: (e: React.SyntheticEvent<HTMLVideoElement>) => {
        const video = e.currentTarget;
        if (isOwnEcho(video, "seek")) return;
        playBlockedRef.current = false;
        sendPlayback(video, video.paused ? "paused" : "playing");
        playSound("seek");
        showActionToast(`Skipped to ${formatTime(video.currentTime)}`, "⏩");
      },
      onVolumeChange: (e: any) => {
        setVideoMuted(e.currentTarget.muted);
      },
    };

    // If it is a local file co-watching session
    if (session.watchLink === "local") {
      if (localFile) {
        return (
          <video
            src={localFileUrl}
            {...syncVideoProps}
            muted={videoMuted}
            className={cn(
              "w-full h-full border border-white/5 shadow-2xl bg-black transition-all",
              videoFitMode === "cover" ? "object-cover" : videoFitMode === "fill" ? "object-fill" : "object-contain"
            )}
            controls
            playsInline
          />
        );
      } else {
        return (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-8 bg-(--cinema-bg) z-20">
            <div className="cinema-projector mb-6 relative">
              <Film className="w-8 h-8 text-primary" />
            </div>
            <h3 className="text-lg font-extrabold text-foreground font-serif tracking-wider mb-2">
              Syncing Local Video Playback
            </h3>
            <p className="text-xs text-muted-foreground max-w-sm mb-6 leading-relaxed">
              Your partner loaded <span className="text-primary font-extrabold">{session.movieTitle}</span>.
              To watch together, choose or drop your copy of this file below.
            </p>
            <label className="whitespace-nowrap px-6 py-3 rounded-2xl bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-bold shadow-lg active:scale-95 transition-all cursor-pointer flex items-center gap-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
              <span>Select Video File</span>
              <input
                type="file"
                accept="video/*"
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    setLocalFile(e.target.files[0]);
                  }
                }}
              />
            </label>
          </div>
        );
      }
    }

    // If it is a direct video file link (ends with .mp4/.webm or contains them)
    if (isDirectVideoLink(session.watchLink)) {
      return (
        <video
          src={session.watchLink}
          {...syncVideoProps}
          muted={videoMuted}
          className={cn(
            "w-full h-full border border-white/5 shadow-2xl bg-black transition-all",
            videoFitMode === "cover" ? "object-cover" : videoFitMode === "fill" ? "object-fill" : "object-contain"
          )}
          controls
          playsInline
        />
      );
    }

    // If it is a Google Drive video and we have forced HTML5 Direct Stream mode
    if (session.movieId?.startsWith("gdrive-") && gdrivePlayerMode === "html5") {
      const fileId = session.movieId.replace("gdrive-", "");
      const directUrl = `https://drive.google.com/uc?export=view&id=${fileId}`;
      return (
        <video
          src={directUrl}
          {...syncVideoProps}
          muted={videoMuted}
          className={cn(
            "w-full h-full border border-white/5 shadow-2xl bg-black transition-all",
            videoFitMode === "cover" ? "object-cover" : videoFitMode === "fill" ? "object-fill" : "object-contain"
          )}
          controls
          playsInline
        />
      );
    }

    return (
      <iframe
        ref={playerFrameRef}
        key={session.watchLink}
        src={session.watchLink}
        className="w-full h-full border-0 animate-fade-in"
        allow="autoplay; encrypted-media"
        allowFullScreen
      />
    );
  }, [session?.watchLink, session?.movieId, session?.movieTitle, gdrivePlayerMode, localFile, localFileUrl, videoMuted, videoFitMode]);

  // Loading Screen Layout
  if (!session) {
    return (
      <div className="flex flex-col items-center justify-center min-h-svh text-center p-8 bg-(--cinema-bg) relative overflow-hidden cinema-page">
        <div className="w-full max-w-5xl">
          <Loading label="Loading cinema" shape="block" itemClassName="aspect-video rounded-3xl opacity-10" />
        </div>
        <div key="stars" className="cinema-star-field" />
      </div>
    );
  }

  const isSelfReady = session.readyUsers?.includes(user?._id || "") || false;
  const readyCount = session.readyUsers?.length || 0;
  const reactions = ["❤️", "😂", "😢", "😱", "🍿", "🎉"];

  return (
    <div className="relative w-full h-svh overflow-hidden cinema-page cinema-root flex select-none bg-(--cinema-bg)">
      {/* Star Field Background */}
      <div key="stars" className="cinema-star-field" />
      {/* Premium Toast Notification for Source Error */}
      <AnimatePresence>
        {sourceError && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.95, x: "-50%" }}
            animate={{ opacity: 1, y: 0, scale: 1, x: "-50%" }}
            exit={{ opacity: 0, y: -20, scale: 0.95, x: "-50%" }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-[100] px-4 py-3 rounded-xl cinema-glass-panel border border-primary/20 shadow-[0_8px_32px_0_color-mix(in_srgb,var(--primary)_15%,transparent)] flex items-center gap-3 max-w-md pointer-events-auto"
          >
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary flex-shrink-0">
              <Info className="w-4 h-4" />
            </div>
            <div className="flex-1">
              <p className="text-xs text-foreground font-medium leading-relaxed">
                {sourceError}
              </p>
            </div>
            <button 
              onClick={() => setSourceError(null)}
              className="text-muted-foreground hover:text-foreground transition-colors p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {/* Cinema Action Toast Banner Overlay */}
      <AnimatePresence>
        {actionToast && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.9 }}
            transition={{ duration: 0.25, ease: [0.34, 1.56, 0.64, 1] }}
            className="cinema-action-toast"
          >
            <span>{actionToast.icon}</span>
            <span>{actionToast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Particles Layer */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-[55]">
        <canvas ref={canvasRef} className="fixed inset-0 pointer-events-none z-[55]" style={{width:'100%',height:'100%'}} />
      </div>

      {/* Cozy Cuddle Alert Banner */}
      <AnimatePresence>
        {cuddleAlert && (
          <motion.div
            initial={{ scale: 0.8, opacity: 0, y: -40 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.8, opacity: 0, y: -40 }}
            className="fixed top-8 left-1/2 -translate-x-1/2 z-[60] bg-primary hover:bg-primary-hover text-primary-foreground px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-3 border border-white/10"
          >
            <div className="text-2xl animate-bounce">🤗</div>
            <div>
              <div className="font-extrabold text-sm text-foreground">Cuddle Alert!</div>
              <div className="text-xs">{cuddleAlert.sender} sends you a warm cozy cuddle!</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ========================================================
          MAIN SCREEN CONTAINER (Transitions between Lobby, Pre-Show, Watch)
          ======================================================== */}
      <div
        className={cn(
          "flex-1 h-full flex flex-col relative",
          (chatOpen && session?.showStarted) ? "sm:mr-[360px] mr-0" : "mr-0"
        )}
      >
        {/* LOBBY PHASE */}
        {!session.movieId && (
          <div className="cinema-lobby w-full h-full flex flex-col p-4 sm:p-6 md:p-10 overflow-y-auto cinema-scrollbar relative z-10">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/5 pb-3 mb-4">
              <div>
                <button
                  onClick={() => router.push("/")}
                  className="whitespace-nowrap flex items-center gap-2 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors mb-3 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Exit Cinema Hall</span>
                </button>
                <h1 className="text-xl sm:text-3xl font-extrabold text-foreground tracking-wide font-serif cinema-spotlight">
                  Cinema Lobby
                </h1>
                <p className="text-xs text-muted-foreground mt-1">
                  Select a movie from your shared list to watch together
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                {/* Status Badge */}
                <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white/[0.02] border border-white/5 shadow-inner">
                  <Users className="w-4 h-4 text-primary" />
                  <span className="text-xs font-bold text-foreground">
                    {isPartnerPresent
                      ? "Partner in Lobby"
                      : "Waiting for partner..."}
                  </span>
                  <span
                    className={cn(
                      "w-2 h-2 rounded-full",
                      isPartnerPresent ? "bg-emerald-500 animate-pulse shadow-[0_0_8px_var(--success)]" : "bg-zinc-600"
                    )}
                  />
                </div>
              </div>
            </div>

            {/* Direct Source Options: Google Drive & Local Files */}
            <details className="mb-4">
            <summary className="flex min-h-[44px] w-fit cursor-pointer list-none items-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-semibold text-foreground">
              <Link2 aria-hidden="true" className="h-4 w-4 text-primary" /> Add a source
            </summary>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3">
              {/* Google Drive Link co-watching section */}
              <div className="p-6 rounded-3xl cinema-glass-panel border border-white/5 shadow-2xl relative flex flex-col justify-between gap-4">
                <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 blur-3xl pointer-events-none" />
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                    <Link2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-foreground tracking-wide">
                      Watch via Google Drive Link
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Paste any shared Google Drive video link to watch it in real-time sync with your partner
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-4 w-full">
                  <input
                    type="text"
                    placeholder="Enter Title (optional)"
                    value={gdriveTitle}
                    onChange={(e) => setGdriveTitle(e.target.value)}
                    className="px-4 py-3 rounded-2xl text-xs bg-zinc-900/80 border border-white/10 text-foreground placeholder-muted-foreground focus:border-primary/30 transition-all sm:w-1/3"
                  />
                  <div className="flex-1 flex gap-2">
                    <input
                      type="text"
                      placeholder="https://drive.google.com/file/d/FILE_ID/view"
                      value={gdriveLink}
                      onChange={(e) => setGdriveLink(e.target.value)}
                      className="flex-1 px-4 py-3 rounded-2xl text-xs bg-zinc-900/80 border border-white/10 text-foreground placeholder-muted-foreground focus:border-primary/30 transition-all"
                    />
                    <button
                      onClick={() => handleLoadGDriveLink(gdriveLink, gdriveTitle)}
                      className="whitespace-nowrap px-6 py-3 rounded-2xl bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-bold shadow-lg active:scale-95 transition-all cursor-pointer flex items-center gap-2 flex-shrink-0"
                    >
                      <span>Load</span>
                      <Play className="w-3 h-3 fill-primary-foreground stroke-none" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Local File synced co-watching section */}
              <div className="p-6 rounded-3xl cinema-glass-panel border border-white/5 shadow-2xl relative flex flex-col justify-between gap-4">
                <div className="absolute top-0 right-0 w-32 h-32 bg-accent/5 blur-3xl pointer-events-none" />
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center text-accent">
                    <Film className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-foreground tracking-wide">
                      Watch a Local File
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Play a video file (MP4/MKV) from your PC. Your partner picks their own copy of the file.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4 w-full">
                  <label className="whitespace-nowrap px-6 py-3 rounded-2xl bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-bold shadow-lg active:scale-95 transition-all cursor-pointer flex min-h-[44px] items-center gap-2 flex-shrink-0 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
                    <span>Choose Video File</span>
                    <input
                      type="file"
                      accept="video/*"
                      className="sr-only"
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) {
                          const file = e.target.files[0];
                          setLocalFile(file);
                          if (socket && user && user.relationshipId) {
                            const relId = getRelationshipId(user.relationshipId);
                            socket.emit("cinema_select_movie", {
                              relationshipId: relId,
                              movieId: `local-${Date.now()}`,
                              movieTitle: file.name,
                              movieType: "movie",
                              watchLink: "local",
                            });
                          }
                        }
                      }}
                    />
                  </label>
                  {localFile ? (
                    <span className="text-xs text-muted-foreground truncate max-w-[200px]" title={localFile.name}>
                      Selected: {localFile.name}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground italic">
                      No file chosen
                    </span>
                  )}
                </div>
              </div>
            </div>
            </details>

            {/* Filters and Search */}
            <div className="flex flex-col gap-3 mb-8">
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search movies, anime & TV shows..."
                    className="w-full pl-11 pr-4 py-3.5 rounded-2xl text-sm bg-zinc-900/80 border border-white/10 text-foreground placeholder-muted-foreground focus:border-primary/30 transition-all"
                  />
                </div>

                <div className="flex bg-zinc-900/60 border border-white/10 rounded-2xl p-1.5 self-start sm:self-auto shadow-inner">
                  <button
                    onClick={() => setActiveFilter("watchlist")}
                    className={cn(
                      "whitespace-nowrap px-6 py-2.5 rounded-xl text-xs font-extrabold cursor-pointer transition-all",
                      activeFilter === "watchlist"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Watchlist
                  </button>
                  <button
                    onClick={() => setActiveFilter("watched")}
                    className={cn(
                      "whitespace-nowrap px-6 py-2.5 rounded-xl text-xs font-extrabold cursor-pointer transition-all",
                      activeFilter === "watched"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Watched
                  </button>
                </div>
              </div>

              {/* Quick Miruro Anime Search Bar Trigger */}
              {searchQuery.trim().length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-center justify-between p-3 rounded-xl fade-right [--fade:color-mix(in_srgb,var(--primary)_10%,transparent)] border border-rose-500/20"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm">🌸</span>
                    <span className="text-xs font-bold text-foreground">
                      Search <span className="text-primary">“{searchQuery.trim()}”</span> on Miruro Anime Engine
                    </span>
                  </div>
                  <button
                    onClick={() => handleSearchMiruroDirect(searchQuery)}
                    className="whitespace-nowrap px-4 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-extrabold shadow-md transition-all active:scale-95 cursor-pointer"
                  >
                    Search on Miruro ↗
                  </button>
                </motion.div>
              )}
            </div>

            {/* Movie List Section */}
            {loadingMovies && lobbyLoad.initial ? (
              <Loading label="Loading movies" shape="row" count={3} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 opacity-30" itemClassName="h-36 p-4 [&>span:first-child]:h-28 [&>span:first-child]:w-20 [&>span:first-child]:rounded-xl" />
            ) : lobbyLoad.isLoadingError ? (
              <LoadError message="Couldn't load your movies." onRetry={() => fetchLobbyMovies()} />
            ) : (
              (() => {
                const filtered = movies.filter((movie) => {
                  const matchesSearch = movie.title.toLowerCase().includes(searchQuery.toLowerCase());
                  const matchesTab = movie.status === activeFilter;
                  return matchesSearch && matchesTab;
                });

                if (filtered.length === 0) {
                  return (
                    <div className="flex-1 flex flex-col items-center justify-center text-center p-12 border border-dashed border-white/5 rounded-3xl bg-white/[0.005]">
                      <Film className="w-12 h-12 text-muted-foreground mb-3 animate-pulse" />
                      <p className="text-base font-bold text-muted-foreground">{searchQuery ? `No titles match “${searchQuery}”` : activeFilter === "watched" ? "Nothing watched yet." : "Your watchlist is empty."}</p>
                      {searchQuery.trim() && (
                        <button
                          onClick={() => handleSearchMiruroDirect(searchQuery)}
                          className="max-w-full mt-4 px-6 py-3 rounded-2xl bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-extrabold shadow-lg active:scale-95 transition-all cursor-pointer flex items-center gap-2 border border-white/10"
                        >
                          <span className="min-w-0 truncate">🌸 Search “{searchQuery.trim()}” on Miruro Anime</span>
                        </button>
                      )}
                    </div>
                  );
                }

                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {filtered.map((movie) => (
                      <div
                        key={movie._id}
                        className="cinema-lobby-card p-4 flex gap-4 cursor-pointer"
                        onClick={() => {
                          if (loadingMovieId) return;
                          setLoadingMovieId(movie._id);
                          void handleLoadMovie(movie).finally(() => setLoadingMovieId(null));
                        }}
                      >
                        {/* Left Side: Poster Image or Fallback */}
                        <div className="w-20 h-28 rounded-xl overflow-hidden flex-shrink-0 relative bg-zinc-900 shadow-lg border border-white/5">
                          {movie.posterUrl ? (
                            <img
                              src={movie.posterUrl}
                              alt={movie.title}
                              className="w-full h-full object-cover transition-transform duration-500 hover:scale-115"
                              loading="lazy"
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-950 flex flex-col items-center justify-center text-muted-foreground p-2 text-center">
                              <Film className="w-6 h-6 mb-1 text-muted-foreground animate-pulse" />
                              <span className="text-xs font-black uppercase tracking-wider text-muted-foreground">No Cover</span>
                            </div>
                          )}
                          
                          {/* Rating Overlay on Poster */}
                          {movie.rating && (
                            <div className="absolute top-1.5 left-1.5 flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-(--cinema-bg)/75 backdrop-blur-xs text-accent text-xs font-black">
                              <Star className="w-2.5 h-2.5 fill-accent stroke-none" />
                              <span>{movie.rating}</span>
                            </div>
                          )}
                        </div>

                        {/* Right Side: Details & Load Action */}
                        <div className="flex-1 flex flex-col justify-between py-0.5">
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-black uppercase tracking-widest text-accent bg-accent/10 px-2 py-0.5 rounded">
                                {movie.type}
                              </span>
                              <span className="text-xs font-semibold text-muted-foreground">
                                {movie.watchLink ? "Available" : "Sync Only"}
                              </span>
                            </div>
                            <h3 className="text-sm font-extrabold text-foreground tracking-wide mt-2 line-clamp-2 leading-snug">
                              {movie.title}
                            </h3>
                          </div>

                          <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-white/5">
                            <span className="text-xs font-bold text-muted-foreground flex items-center gap-1">
                              {movie.watchLink ? (
                                <>
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_6px_var(--success)]" />
                                  <span className="text-muted-foreground">Stream Ready</span>
                                </>
                              ) : (
                                <>
                                  <span className="w-1.5 h-1.5 rounded-full bg-zinc-600" />
                                  <span className="text-muted-foreground">Remote Only</span>
                                </>
                              )}
                            </span>
                            <button disabled={!!loadingMovieId} className="whitespace-nowrap disabled:opacity-50 px-3 py-1.5 rounded-lg bg-white/[0.03] hover:bg-primary text-foreground hover:text-primary-foreground text-xs font-bold transition-all cursor-pointer hover:shadow-lg hover:shadow-primary/25 active:scale-95">
                              {loadingMovieId === movie._id ? <BusySpinner label="Loading movie" /> : "Load 🎬"}
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()
            )}
          </div>
        )}

        {/* PRE-SHOW / READY ROOM PHASE */}
        {session.movieId && !session.showStarted && (
          <div className="w-full h-full flex flex-col p-4 sm:p-6 md:p-10 justify-between items-center cinema-curtains relative z-10">
            {/* Top Back bar */}
            <div className="w-full flex flex-wrap justify-between items-center gap-2 border-b border-white/5 pb-4">
              <button
                onClick={handleChangeMovie}
                className="whitespace-nowrap flex items-center gap-2 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Choose Different Movie</span>
              </button>

              <div className="flex items-center gap-3 px-4 py-2 rounded-2xl bg-white/[0.02] border border-white/5 text-muted-foreground">
                <Users className="w-4 h-4 text-primary" />
                <span className="text-xs font-bold">
                  {isPartnerPresent
                    ? ("Partner in Hall")
                    : ("Waiting for partner...")}
                </span>
                <span
                  className={cn(
                    "w-2 h-2 rounded-full",
                    isPartnerPresent ? "bg-emerald-500 animate-pulse" : "bg-zinc-600"
                  )}
                />
              </div>
            </div>

            {/* Central Movie Title Board */}
            <div className="my-auto text-center flex flex-col items-center max-w-xl px-4 pb-4">
              <Film className="w-16 h-16 text-accent animate-pulse mb-6" />
              <span className="text-xs font-black tracking-widest text-primary uppercase bg-primary/10 px-3 py-1 rounded-full">
                Theater Setup
              </span>
              <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-foreground tracking-wide mt-4 mb-3 font-serif cinema-spotlight leading-tight">
                {session.movieTitle}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-md">
                {!isPartnerPresent
                  ? "Waiting for your partner to enter. Get cozy, prepare the drinks, and set the snacks! 🍿"
                  : "Both watching seats are filled! Confirm readiness to open the screen curtains. 🎬"}
              </p>

              {/* Ready Status Circles */}
              <div className="flex items-center gap-8 sm:gap-12 mt-8 sm:mt-10">
                {/* Self Status */}
                <div className="flex flex-col items-center gap-3">
                  <div className={cn("cinema-ready-orb", isSelfReady && "ready")}>
                    <Users className="w-6 h-6 text-muted-foreground" />
                  </div>
                  <span className="text-xs font-extrabold text-muted-foreground">
                    You
                  </span>
                </div>

                {/* Partner Status */}
                <div className="flex flex-col items-center gap-3">
                  <div
                    className={cn(
                      "cinema-ready-orb",
                      (readyCount >= 2 || (readyCount === 1 && !isSelfReady)) && "ready"
                    )}
                  >
                    <Users className="w-6 h-6 text-muted-foreground" />
                  </div>
                  <span className="text-xs font-extrabold text-muted-foreground">
                    Partner
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-4 items-center justify-center mt-8 sm:mt-10 w-full sm:w-auto">
                <button
                  onClick={handleToggleReady}
                  className={cn(
                    "whitespace-nowrap flex items-center justify-center gap-3 px-6 sm:px-8 py-4 sm:py-4.5 rounded-2xl font-extrabold text-sm shadow-xl transition-all cursor-pointer active:scale-95 w-full sm:w-auto",
                    isSelfReady
                      ? "bg-zinc-800 text-muted-foreground hover:bg-zinc-700 border border-white/5"
                      : "bg-primary hover:bg-primary-hover text-primary-foreground shadow-primary/15"
                  )}
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isSelfReady
                      ? `Ready! Waiting (${readyCount}/2)`
                      : "I am Ready to Watch 🍿"}
                  </span>
                </button>
              </div>
            </div>

            {/* Cozy Snacks Checklist Card (Pre-show bottom) */}
            <div className="cinema-glass-panel p-5 max-w-md w-full border border-white/5">
              <div className="flex items-center gap-2 mb-3 border-b border-white/5 pb-2">
                <Coffee className="w-4 h-4 text-accent" />
                <h4 className="text-xs font-black uppercase text-muted-foreground tracking-wider">
                  Configure Date Snacks
                </h4>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { key: "popcorn", label: "🍿 Popcorn" },
                  { key: "pizza", label: "🍕 Pizza" },
                  { key: "soda", label: "🥤 Drinks" },
                  { key: "candy", label: "🍫 Candy" },
                ].map((item) => (
                  <button
                    key={item.key}
                    onClick={() => handleToggleSnack(item.key)}
                    className={cn(
                      "whitespace-nowrap p-3 rounded-xl border text-xs font-bold flex items-center justify-between transition-all cursor-pointer",
                      snacks[item.key]
                        ? "bg-primary/10 border-primary/30 text-foreground"
                        : "bg-white/[0.01] border-white/5 text-muted-foreground hover:bg-white/[0.02]"
                    )}
                  >
                    <span>{item.label}</span>
                    {snacks[item.key] && <Check className="w-3.5 h-3.5 text-primary" />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* THEATER ACTIVE WATCHING PHASE */}
        {session.movieId && session.showStarted && (
          <div className="w-full h-full relative flex flex-col justify-between items-center z-10 bg-black">
             {/* Auto-Hiding Header Bar */}
             <div
               className={cn(
                 "cinema-bar-transition absolute top-0 left-0 right-0 h-14 sm:h-16 fade-down [--fade:color-mix(in_srgb,var(--cinema-bg)_80%,transparent)] flex items-center justify-between px-3 sm:px-6 z-40",
                 !controlsVisible && "cinema-bar-hidden cinema-header-hidden"
               )}
             >
              <div className="flex min-w-0 items-center gap-4">
                <button
                  onClick={handleChangeMovie}
                  className="flex items-center justify-center w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 text-foreground transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 text-xs font-black uppercase tracking-wider text-accent bg-accent/15 px-1.5 py-0.5 rounded">
                      {session.movieType}
                    </span>
                    <h2 className="text-xs sm:text-sm font-extrabold text-foreground tracking-wide truncate min-w-0 max-w-[140px] sm:max-w-[200px] md:max-w-md">
                      {session.movieTitle}
                    </h2>
                  </div>
                </div>
              </div>

              {/* Status and Toggle Controls */}
              <div className="flex shrink-0 items-center gap-3">
                {isPartnerPresent ? (
                  <div className="hidden sm:flex cinema-live-badge items-center gap-2 px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/20 text-xs text-primary font-bold">
                    <span className="w-2 h-2 rounded-full bg-primary animate-pulse shadow-[0_0_8px_var(--primary)]" />
                    <span>LIVE</span>
                    <Users className="w-3.5 h-3.5" />
                  </div>
                ) : (
                  <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/5 border border-white/5 text-xs text-muted-foreground">
                    <Users className="w-3.5 h-3.5" />
                    <span>Solo Viewing</span>
                  </div>
                )}

                {/* Extension status indicator */}
                <div
                  className={cn(
                    "flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border tracking-wide uppercase",
                    isSyncing
                      ? "bg-emerald-500/10 border-emerald-500/20 text-emerald-400"
                      : "bg-rose-500/10 border-rose-500/20 text-rose-400 animate-pulse"
                  )}
                  title={isSyncing ? "Browser sync active" : isExtensionActive ? "Browser sync is not running" : "Sync extension not active"}
                >
                  <Sparkles className="w-3 h-3" />
                  <span className="whitespace-nowrap">
                    {syncLabel}
                  </span>
                </div>

                {/* Chat Toggle Button */}
                <button
                  onClick={toggleChat}
                  className={cn(
                    "relative flex items-center justify-center w-9 h-9 rounded-xl transition-all cursor-pointer",
                    chatOpen ? "bg-primary text-primary-foreground" : "bg-white/5 hover:bg-white/10 text-foreground"
                  )}
                >
                  <MessageSquare className="w-4 h-4" />
                  {!chatOpen && unreadChatCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 bg-primary text-primary-foreground text-xs font-black w-5 h-5 rounded-full flex items-center justify-center border border-(--cinema-bg) shadow">
                      {unreadChatCount}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Video Player Display Container */}
            <div className="w-full h-full relative flex items-center justify-center bg-black">
              {playerIframe}

              {/* Cineby / External Site Cross-Origin Helper Overlay */}
              {session.watchLink?.includes("cineby.at") && (
                <div className="absolute top-14 sm:top-20 left-3 right-3 sm:left-6 sm:right-auto z-40 bg-(--cinema-bg)/85 backdrop-blur-md border border-white/10 p-3 sm:p-3.5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-3 shadow-2xl animate-fade-in max-w-md">
                  <div className="text-xl">🌟</div>
                  <div className="flex flex-col">
                    <span className="text-xs font-extrabold text-foreground">Cineby Streaming Mode</span>
                    <span className="text-xs text-muted-foreground">If browser blocks embedded frame, open in new tab or switch provider</span>
                  </div>
                  <div className="flex items-center gap-2 sm:ml-2 flex-shrink-0 w-full sm:w-auto">
                    <a
                      href={session.watchLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="whitespace-nowrap px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-extrabold flex items-center gap-1 hover:bg-primary-hover active:scale-95 transition-all"
                    >
                      Open Cineby ↗
                    </a>
                    <button
                      onClick={() => handleSourceChange("default")}
                      className="whitespace-nowrap px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-foreground text-xs font-extrabold transition-all active:scale-95"
                    >
                      Switch to 1HD 🎬
                    </button>
                  </div>
                </div>
              )}

              {/* Extension Inactive Warning Overlay */}
              {playerIframe.type === "iframe" && !isExtensionActive && (
                <div className="absolute top-20 left-6 right-6 sm:left-auto sm:right-6 max-w-sm p-4.5 rounded-2xl bg-zinc-950/95 border border-white/5 text-muted-foreground text-xs font-semibold leading-relaxed flex flex-col gap-2.5 z-30 shadow-2xl backdrop-blur-md">
                  <div className="flex items-center gap-2 font-bold text-foreground text-xs">
                    <Info className="w-4 h-4 text-accent" />
                    <span>Playback Sync Extension Inactive</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    To auto-sync playing, pausing, and searching, enable the Love Cinema Sync extension.
                  </p>
                  <a
                    href="https://github.com/SamarthPD-21/Love-Cinema-Sync"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="whitespace-nowrap inline-flex items-center justify-center gap-1.5 bg-primary hover:bg-primary-hover text-primary-foreground font-bold py-2 rounded-xl shadow-md w-full text-xs mt-1 transition-colors"
                  >
                    <span>Get Extension</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            {/* Mobile Touch Overlay — Sits above iframe to capture taps and show controls.
                On first tap: shows controls. Subsequent taps pass through to iframe.
                This is required because cross-origin iframes eat touch events. */}
            <div
              className={cn(
                "absolute inset-0 z-30 sm:hidden",
                controlsVisible ? "pointer-events-none" : "pointer-events-auto"
              )}
              onClick={() => showControlsTemporarily()}
              onTouchStart={() => showControlsTemporarily()}
            />

            {/* Persistent Mobile FAB — Always visible on mobile so user always has a way to access controls */}
            <button
              className="sm:hidden fixed bottom-5 right-4 z-50 w-12 h-12 rounded-full bg-primary/90 backdrop-blur-md text-primary-foreground shadow-[0_4px_20px_color-mix(in_srgb,var(--primary)_40%,transparent)] flex items-center justify-center active:scale-90 transition-all border border-white/10"
              onClick={() => {
                if (!controlsVisible) {
                  showControlsTemporarily();
                } else {
                  toggleChat();
                }
              }}
            >
              {chatOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <MessageSquare className="w-5 h-5" />
              )}
              {!chatOpen && unreadChatCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-white text-primary text-xs font-black w-5 h-5 rounded-full flex items-center justify-center shadow">
                  {unreadChatCount}
                </span>
              )}
            </button>

            {/* Auto-Hiding Control Bar */}
            <div
              className={cn(
                "cinema-bar-transition cinema-control-glow absolute bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 cinema-glass-panel p-2.5 sm:p-2 flex items-center justify-center gap-4 sm:gap-3.5 z-40 w-[calc(100%-24px)] sm:w-[280px]",
                !controlsVisible && "cinema-bar-hidden cinema-controls-hidden"
              )}
            >
              {/* 1. Audio Mute Toggle */}
              <button
                onClick={() => setVideoMuted(prev => !prev)}
                className={cn(
                  "w-10 h-10 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 border",
                  videoMuted
                    ? "bg-rose-500/20 border-rose-500/40 text-rose-400 shadow-[0_0_10px_color-mix(in_srgb,var(--primary)_20%,transparent)]"
                    : "bg-white/5 border-white/5 text-muted-foreground hover:text-foreground hover:bg-white/10"
                )}
                title={videoMuted ? "Unmute audio" : "Mute audio"}
              >
                {videoMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              {/* 3. Screen Fill / Aspect Ratio Toggle */}
              <button
                onClick={handleToggleAspectMode}
                className={cn(
                  "w-10 h-10 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 border",
                  videoFitMode !== "contain"
                    ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-400 shadow-[0_0_10px_color-mix(in_srgb,var(--success)_20%,transparent)]"
                    : "bg-white/5 border-white/5 text-muted-foreground hover:text-foreground hover:bg-white/10"
                )}
                title={`Aspect Mode: ${videoFitMode === "cover" ? "Cover (Full Screen Fill)" : videoFitMode === "fill" ? "Fill (Stretch)" : "Fit (Original 16:9)"}`}
              >
                <Maximize className="w-4 h-4" />
              </button>

              {/* 4. Settings Sidebar Tab Toggle */}
              <button
                onClick={() => {
                  if (chatOpen && sidebarTab === "settings") {
                    setChatOpen(false);
                  } else {
                    setChatOpen(true);
                    setSidebarTab("settings");
                  }
                  playSound("tap");
                }}
                className={cn(
                  "w-10 h-10 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 border",
                  (chatOpen && sidebarTab === "settings")
                    ? "bg-zinc-800 border-white/15 text-foreground"
                    : "bg-white/5 border-white/5 text-muted-foreground hover:text-foreground hover:bg-white/10"
                )}
                title="Theater Settings"
              >
                <Settings className="w-4 h-4" />
              </button>

              {/* 4. Chat Sidebar Tab Toggle */}
              <button
                onClick={() => {
                  if (chatOpen && sidebarTab === "chat") {
                    setChatOpen(false);
                  } else {
                    setChatOpen(true);
                    setSidebarTab("chat");
                  }
                  playSound("tap");
                }}
                className={cn(
                  "w-10 h-10 sm:w-9 sm:h-9 rounded-xl relative flex items-center justify-center transition-all cursor-pointer active:scale-95 border",
                  (chatOpen && sidebarTab === "chat")
                    ? "bg-primary/20 border-primary/40 text-primary"
                    : "bg-white/5 border-white/5 text-muted-foreground hover:text-foreground hover:bg-white/10"
                )}
                title="Theater Chat"
              >
                <MessageSquare className="w-4 h-4" />
                {(!chatOpen || sidebarTab !== "chat") && unreadChatCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 bg-primary text-primary-foreground text-xs font-black w-5 h-5 rounded-full flex items-center justify-center border border-(--cinema-bg) shadow">
                    {unreadChatCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================
          SIDEBAR CHAT DRAWER PANEL (Slides in from right)
          ======================================================== */}
      <div inert={!(chatOpen && session?.showStarted)} className={cn("cinema-chat-drawer flex flex-col", (chatOpen && session?.showStarted) && "open")}>
        {/* Mobile Swipe Handle bar */}
        <div className="w-10 h-1.5 bg-white/30 rounded-full mx-auto mt-2 mb-1 sm:hidden shrink-0" />

        {/* Chat Drawer Header — Premium Gradient */}
        <div className="cinema-chat-header p-3 sm:p-4 pt-1 sm:pt-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/15 flex items-center justify-center">
              <MessageSquare className="w-4 h-4 text-primary" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-foreground tracking-wide">
                {sidebarTab === "chat" ? "Theater Chat" : "Settings"}
              </h3>
              {isPartnerPresent && (
                <span className="text-xs text-emerald-400 font-bold flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Partner online
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {sidebarTab === "chat" && (
              /* Chat Sound Toggle */
              <button
                onClick={() => setChatSoundEnabled(!chatSoundEnabled)}
                className={cn(
                  "w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer",
                  chatSoundEnabled ? "text-muted-foreground hover:text-foreground hover:bg-white/5" : "text-rose-400 bg-rose-500/10"
                )}
                title={chatSoundEnabled ? "Mute chat sounds" : "Unmute chat sounds"}
              >
                {chatSoundEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              </button>
            )}
            <button aria-label="Close panel"
              onClick={() => { setChatOpen(false); setStickerPickerOpen(false); }}
              className="w-7 h-7 rounded-lg hover:bg-white/5 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab Switcher */}
        <div className="cinema-tab-switcher">
          <button
            onClick={() => { setSidebarTab("chat"); playSound("tap"); }}
            className={cn(
              "cinema-tab",
              sidebarTab === "chat" && "active-chat"
            )}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat</span>
          </button>
          <button
            onClick={() => { setSidebarTab("settings"); playSound("tap"); }}
            className={cn(
              "cinema-tab",
              sidebarTab === "settings" && "active-settings"
            )}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Settings</span>
          </button>
        </div>

        {sidebarTab === "chat" ? (
          <>
            {/* Chat Messages Log Area */}
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 cinema-scrollbar">
              {chatMessages.length === 0 ? (
                <div className="my-auto flex flex-col items-center text-center p-6 cinema-fade-in">
                  <div className="w-16 h-16 rounded-full bg-gradient-to-br from-primary/10 to-accent/10 flex items-center justify-center mb-4 border border-white/5">
                    <Heart className="w-7 h-7 text-primary animate-pulse" />
                  </div>
                  <p className="text-sm font-extrabold text-foreground">Whisper something sweet...</p>
                  <p className="text-xs text-muted-foreground mt-2 max-w-[200px] leading-relaxed">
                    Your movie date chat — share reactions, send stickers, and whisper sweet nothings 💕
                  </p>
                </div>
              ) : (
                chatMessages.map((msg) => (
                  <motion.div
                    key={msg.id}
                    initial={{ opacity: 0, y: 12, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.25, ease: [0.34, 1.56, 0.64, 1] }}
                    className={cn(
                      "flex flex-col max-w-[92%] w-fit gap-0.5 cinema-msg-wrapper relative group",
                      msg.isSelf ? "self-end items-end" : "self-start items-start"
                    )}
                    onContextMenu={(e) => handleMessageContextMenu(e, msg)}
                  >
                    {/* Hover Actions (Desktop) */}
                    <div className={cn(
                      "cinema-msg-hover-actions",
                      msg.isSelf ? "left" : "right"
                    )}>
                      <button
                        onClick={() => handleReplyTo(msg)}
                        title="Reply"
                      >
                        <CornerDownLeft className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => handleCopyMessage(msg.text)}
                        title="Copy"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 px-1">
                      <span className="text-xs font-bold text-muted-foreground">{msg.senderName}</span>
                      <span className="text-xs text-muted-foreground flex items-center gap-0.5">
                        <Clock className="w-2.5 h-2.5" />
                        {getRelativeTime(msg.createdAt)}
                      </span>
                    </div>

                    {/* Reply Quote */}
                    {msg.replyTo && (
                      <div className="cinema-reply-quote">
                        <span className="reply-sender">{msg.replyTo.senderName}</span>
                        <span className="reply-text">{msg.replyTo.text}</span>
                      </div>
                    )}

                    {msg.type === "sticker" ? (
                      <div className="cinema-msg-sticker px-2 py-1">
                        <span className={cn(
                          "block",
                          msg.text.length <= 4 ? "text-5xl" : "text-2xl font-medium"
                        )}>
                          {msg.text}
                        </span>
                      </div>
                    ) : (
                      <div
                        className={cn(
                          "cinema-msg-bubble p-3 rounded-2xl text-xs leading-relaxed break-words flex flex-col gap-1",
                          msg.isSelf
                            ? "cinema-msg-self rounded-tr-sm"
                            : "cinema-msg-partner rounded-tl-sm"
                        )}
                      >
                        <span className="flex items-end justify-between gap-2">
                          <span className="flex-1">{msg.text}</span>
                          {msg.isSelf && (
                            <span className="cinema-msg-status">
                              {msg.status === "seen" ? (
                                <CheckCheck className="w-3.5 h-3.5 text-blue-950" />
                              ) : msg.status === "delivered" ? (
                                <CheckCheck className="w-3.5 h-3.5 text-primary-foreground/80" />
                              ) : (
                                <Check className="w-3 h-3 text-primary-foreground/80" />
                              )}
                            </span>
                          )}
                        </span>
                      </div>
                    )}
                  </motion.div>
                ))
              )}

              {/* Typing Indicator */}
              {isPartnerTyping && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="self-start flex items-center gap-2 px-1"
                >
                  <div className="cinema-typing-indicator">
                    <span /><span /><span />
                  </div>
                  <span className="text-xs text-muted-foreground font-medium italic">
                    typing...
                  </span>
                </motion.div>
              )}

              <div ref={chatEndRef} />
            </div>
            {/* Sticker Picker Panel */}
            <AnimatePresence>
              {stickerPickerOpen && (
                <motion.div
                  initial={{ y: 24, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: 24, opacity: 0 }}
                  transition={{ duration: 0.3, ease: [0.34, 1.56, 0.64, 1] }}
                  className="cinema-sticker-picker flex flex-col h-[280px] overflow-hidden border-t border-white/5 shrink-0"
                >
                  {/* Sticker Pack Tabs */}
                  <div className="flex items-center gap-1 p-2 border-b border-white/5 flex-wrap">
                    {Object.entries(stickerPacks).map(([key, pack]) => (
                      <button
                        key={key}
                        onClick={() => setActiveStickerPack(key)}
                        className={cn(
                          "cinema-sticker-pack-tab px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-all",
                          activeStickerPack === key
                            ? "bg-primary/15 text-primary border border-primary/25"
                            : "text-muted-foreground hover:text-foreground hover:bg-white/5 border border-transparent"
                        )}
                      >
                        <span className="mr-1">{pack.icon}</span>
                        {pack.label}
                      </button>
                    ))}
                  </div>

                  {/* Sticker Grid */}
                  <div className="flex-1 min-h-0 overflow-y-auto p-3 cinema-scrollbar" style={{ maxHeight: 230 }}>
                    <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5 sm:gap-2">
                      {stickerPacks[activeStickerPack]?.stickers.map((sticker, i) => (
                        <button
                          key={`${activeStickerPack}-${i}`}
                          onClick={() => handleSendSticker(sticker)}
                          className="cinema-sticker-item flex items-center justify-center rounded-xl bg-white/[0.02] hover:bg-white/[0.06] border border-white/5 hover:border-primary/20 cursor-pointer transition-all active:scale-90"
                          style={{ aspectRatio: "1" }}
                          title={sticker}
                        >
                          <span className={cn(
                            sticker.length <= 4 ? "text-2xl" : "text-xs font-medium text-foreground"
                          )}>
                            {sticker}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Interactive Date Triggers & Quick Emojis inside Chat */}
            <div className="flex flex-col border-t border-white/5 bg-black/20 shrink-0">
              <div className="px-3 pt-2 pb-1 flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-muted-foreground tracking-wider">Date Actions</span>
                <div className="flex gap-1.5">
                  <button
                    onClick={handleThrowPopcorn}
                    className="whitespace-nowrap px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/10 text-foreground text-xs font-bold border border-white/5 transition-all cursor-pointer active:scale-95 flex items-center gap-1"
                  >
                    <span>🍿 Fight</span>
                  </button>
                  <button
                    onClick={handleSendCuddle}
                    className="whitespace-nowrap px-2 py-0.5 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-xs font-bold border border-primary/20 transition-all cursor-pointer active:scale-95 flex items-center gap-1"
                  >
                    <span>🤗 Cuddle</span>
                  </button>
                </div>
              </div>
              <div className="cinema-emoji-row flex flex-wrap items-center gap-1 px-3 py-1.5">
                {reactions.map((emoji) => (
                  <button
                    key={emoji}
                    onClick={() => handleSendReaction(emoji)}
                    className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/5 text-base transition-all cursor-pointer active:scale-90 shrink-0"
                    title={`Send ${emoji}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            {/* Reply Preview Bar */}
            {replyingTo && (
              <div className="cinema-reply-preview shrink-0">
                <div className="preview-content">
                  <span className="preview-sender">{replyingTo.senderName}</span>
                  <span className="preview-text">{replyingTo.text}</span>
                </div>
                <button
                  type="button"
                  className="preview-close"
                  onClick={() => setReplyingTo(null)}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {/* Chat Send Form — Enhanced */}
            <form onSubmit={handleSendChat} className="cinema-chat-input-wrap flex flex-col gap-2 shrink-0">
              <div className="flex gap-2 items-center">
                <button
                  type="button"
                  onClick={() => setStickerPickerOpen(!stickerPickerOpen)}
                  className={cn(
                    "cinema-sticker-toggle",
                    stickerPickerOpen && "open"
                  )}
                  title="Open sticker picker"
                >
                  <Sticker className="w-4 h-4" />
                </button>

                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => {
                    setChatInput(e.target.value);
                    handleChatTyping();
                  }}
                  placeholder="Type a message..."
                  className="cinema-chat-input"
                />
                <button aria-label="Send message"
                  type="submit"
                  disabled={!chatInput.trim()}
                  className={cn(
                    "cinema-send-btn",
                    chatInput.trim() ? "ready" : "disabled"
                  )}
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </form>
          </>
        ) : (
          /* Settings Tab Content */
          <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4 cinema-scrollbar">
            {/* Quick Actions Card */}
            <div className="cinema-settings-card">
              <span className="cinema-settings-label">Quick Actions</span>
              <div className="flex gap-2">
                <button
                  onClick={() => setVideoMuted(prev => !prev)}
                  className={cn(
                    "cinema-action-btn",
                    videoMuted && "active"
                  )}
                  style={videoMuted ? { background: 'color-mix(in srgb, var(--destructive) 10%, transparent)', borderColor: 'color-mix(in srgb, var(--destructive) 25%, transparent)', color: 'var(--destructive)', boxShadow: '0 0 20px color-mix(in srgb, var(--destructive) 8%, transparent)' } as React.CSSProperties : undefined}
                >
                  {videoMuted ? <VolumeX className="action-icon w-5 h-5" /> : <Volume2 className="action-icon w-5 h-5" />}
                  <span>{videoMuted ? "Unmute Audio" : "Mute Audio"}</span>
                </button>
                <button
                  onClick={handleToggleAspectMode}
                  className={cn(
                    "cinema-action-btn",
                    videoFitMode !== "contain" && "active"
                  )}
                  style={videoFitMode !== "contain" ? { background: 'color-mix(in srgb, var(--success) 10%, transparent)', borderColor: 'color-mix(in srgb, var(--success) 25%, transparent)', color: 'var(--success)', boxShadow: '0 0 20px color-mix(in srgb, var(--success) 8%, transparent)' } as React.CSSProperties : undefined}
                >
                  <Maximize className="action-icon w-5 h-5" />
                  <span>{videoFitMode === "cover" ? "Fill Screen" : videoFitMode === "fill" ? "Stretch" : "Fit 16:9"}</span>
                </button>
              </div>
            </div>

            {/* ═══ Cinema Sync Controls (from Extension) ═══ */}
            {isExtensionActive && detectedControls && (() => {
              const totalControls = (detectedControls.servers?.length || 0) + (detectedControls.languages?.length || 0) + (detectedControls.episodes?.length || 0) + (detectedControls.quality?.length || 0);
              if (totalControls === 0) return null;
              return (
                <div className="cinema-settings-card" style={{ borderColor: 'color-mix(in srgb, var(--success) 12%, transparent)' }}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_6px_color-mix(in_srgb,var(--success)_50%,transparent)]" />
                      <span className="text-xs font-black uppercase text-emerald-400 tracking-wider">Cinema Sync Controls</span>
                    </div>
                    <button
                      onClick={requestControlRescan}
                      className="whitespace-nowrap flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-emerald-400 transition-colors cursor-pointer"
                      title="Rescan page for controls"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Rescan</span>
                    </button>
                  </div>
                  {detectedControls.servers.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">🖥️ Servers</span>
                      <div className="flex flex-wrap gap-1.5">
                        {detectedControls.servers.map((ctrl) => (
                          <button key={`srv-${ctrl.index}`} onClick={() => sendControlClick("servers", ctrl.index)} className={cn("max-w-full truncate px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer active:scale-95", ctrl.active ? "bg-primary/15 border-primary/40 text-primary shadow-[0_0_8px_color-mix(in_srgb,var(--primary)_15%,transparent)]" : "bg-white/[0.03] border-white/8 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground")}>
                            {ctrl.active && <span className="mr-1 text-xs">●</span>}{ctrl.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {detectedControls.languages.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">🌐 Audio</span>
                      <div className="flex flex-wrap gap-1.5">
                        {detectedControls.languages.map((ctrl) => (
                          <button key={`lang-${ctrl.index}`} onClick={() => sendControlClick("languages", ctrl.index)} className={cn("max-w-full truncate px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer active:scale-95", ctrl.active ? "bg-primary/15 border-primary/40 text-primary shadow-[0_0_8px_color-mix(in_srgb,var(--primary)_15%,transparent)]" : "bg-white/[0.03] border-white/8 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground")}>
                            {ctrl.active && <span className="mr-1 text-xs">●</span>}{ctrl.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {detectedControls.episodes.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">📺 Episodes</span>
                      <div className="flex flex-wrap gap-1.5 p-1 max-h-24 overflow-y-auto cinema-scrollbar">
                        {detectedControls.episodes.map((ctrl) => (
                          <button key={`ep-${ctrl.index}`} onClick={() => sendControlClick("episodes", ctrl.index)} className={cn("max-w-full truncate px-2 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer active:scale-95", ctrl.active ? "bg-primary/15 border-primary/40 text-primary shadow-[0_0_8px_color-mix(in_srgb,var(--primary)_15%,transparent)]" : "bg-white/[0.03] border-white/8 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground")}>
                            {ctrl.active && <span className="mr-1 text-xs">●</span>}{ctrl.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {detectedControls.quality.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs font-bold text-muted-foreground uppercase tracking-wide">✨ Quality</span>
                      <div className="flex flex-wrap gap-1.5">
                        {detectedControls.quality.map((ctrl) => (
                          <button key={`q-${ctrl.index}`} onClick={() => sendControlClick("quality", ctrl.index)} className={cn("max-w-full truncate px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer active:scale-95", ctrl.active ? "bg-primary/15 border-primary/40 text-primary shadow-[0_0_8px_color-mix(in_srgb,var(--primary)_15%,transparent)]" : "bg-white/[0.03] border-white/8 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground")}>
                            {ctrl.active && <span className="mr-1 text-xs">●</span>}{ctrl.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Streaming Config Group */}
            <div className="cinema-settings-card">
              <span className="cinema-settings-label">Streaming Server & Source</span>

              {/* Source selection */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Stream Provider</label>
                {STREAM_SOURCES.length > 0 && (
                  <select
                    value={activeSource}
                    onChange={(e) => handleSourceChange(e.target.value)}
                    className="cinema-select"
                  >
                    {STREAM_SOURCES.map(s => (<option key={s.key} value={s.key}>{s.emoji} {s.label}</option>))}
                  </select>
                )}
              </div>

              {/* Server selector (Only if default 1HD active) */}
              {activeSource === "default" && !session?.movieId?.startsWith("gdrive-") && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">Mirror Server</label>
                  <select
                    value={session.activeServer || "upcloud"}
                    onChange={(e) => handleServerChange(e.target.value)}
                    className="cinema-select"
                  >
                    <option value="upcloud">UpCloud</option>
                    <option value="vidmoly">Vidmoly</option>
                    <option value="videasy">Videasy</option>
                    <option value="vidcloud">Vidcloud</option>
                    <option value="vidfast">Vidfast</option>
                  </select>
                </div>
              )}

              {/* Subtitles Option */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Subtitles</label>
                <select
                  value={subtitleLang}
                  onChange={(e) => {
                    setSubtitleLang(e.target.value);
                    handleLanguageSync(e.target.value, audioLang);
                    playSound("tap");
                  }}
                  className="cinema-select"
                >
                  <option value="none">None</option>
                  <option value="en">🇺🇸 English</option>
                  <option value="es">🇪🇸 Spanish</option>
                  <option value="fr">🇫🇷 French</option>
                  <option value="de">🇩🇪 German</option>
                  <option value="hi">🇮🇳 Hindi</option>
                  <option value="ja">🇯🇵 Japanese</option>
                </select>
              </div>

              {/* Audio Track Option */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-muted-foreground">Audio Track</label>
                <select
                  value={audioLang}
                  onChange={(e) => {
                    setAudioLang(e.target.value);
                    handleLanguageSync(subtitleLang, e.target.value);
                    playSound("tap");
                  }}
                  className="cinema-select"
                >
                  <option value="original">Original</option>
                  <option value="en">🇺🇸 English Dub</option>
                  <option value="es">🇪🇸 Spanish Dub</option>
                  <option value="fr">🇫🇷 French Dub</option>
                  <option value="de">🇩🇪 German Dub</option>
                  <option value="hi">🇮🇳 Hindi Dub</option>
                  <option value="ja">🇯🇵 Japanese Dub</option>
                </select>
              </div>
            </div>

            {/* 100% Reliable Embed Connection Fallback Link */}
            {session.watchLink && (
              <div className="cinema-settings-card" style={{ borderColor: 'color-mix(in srgb, var(--primary) 15%, transparent)' }}>
                <div className="flex items-start gap-2">
                  <Info className="w-4 h-4 text-primary flex-shrink-0 mt-0.5" />
                  <div className="flex flex-col">
                    <span className="text-xs font-black uppercase text-primary tracking-wider">Embed Fallback</span>
                    <p className="text-xs text-muted-foreground mt-1 leading-normal">
                      If the video fails to load, displays connection errors, or states embedding is blocked:
                    </p>
                  </div>
                </div>
                <a
                  href={session.watchLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 w-full py-3.5 rounded-2xl bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-extrabold shadow-lg active:scale-95 transition-all cursor-pointer border border-white/10 mt-3"
                >
                  <span>Open in New Tab ↗</span>
                </a>
              </div>
            )}

          </div>
        )}
      </div>
      {/* Message Right-Click / Long-Press Context Menu */}
      {contextMenu && (
        <div
          className="cinema-msg-context-menu"
          style={{
            left: Math.min(contextMenu.x, typeof window !== "undefined" ? window.innerWidth - 170 : 0),
            top: Math.min(contextMenu.y, typeof window !== "undefined" ? window.innerHeight - 160 : 0),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <button onClick={() => handleReplyTo(contextMenu.message)}>
            <CornerDownLeft className="menu-icon" />
            <span>Reply</span>
          </button>
          <button onClick={() => handleCopyMessage(contextMenu.message.text)}>
            <Copy className="menu-icon" />
            <span>Copy Text</span>
          </button>
        </div>
      )}

      {/* Copy Notification Toast */}
      <AnimatePresence>
        {copyToast && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="cinema-copy-toast"
          >
            <Check className="w-4 h-4 text-emerald-400" />
            <span>Copied to clipboard</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
