"use client";

import { useCallback, useEffect, useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { motion } from "framer-motion";
import { Heart, Gift, Camera, CloudSun, MessageCircleHeart, Clock, Sparkles, ArrowRight, MapPin, Activity } from "lucide-react";
import { useTimeOfDay } from "@/hooks/useTimeOfDay";
import { useCountdown } from "@/hooks/useCountdown";
import { useAuthStore } from "@/stores/useAuthStore";
import { cn, daysBetween, formatNumber, sized } from "@/lib/utils";
import api from "@/lib/api";
import { format, formatDistanceToNow } from "date-fns";
import { useSoundEffects } from "@/hooks/useSoundEffects";
import { useDistance } from "@/hooks/useDistance";
import { useMarkOneRead, useNotifications } from "@/hooks/useNotifications";
import { getNotificationHref } from "@/lib/notificationHref";
import { AmbientHearts } from "@/components/animations/AmbientHearts";
import { LoadError, Loading } from "@/components/ui/States";
import { StudyCard } from "@/components/study/StudyCard";
import type { AppNotification, Countdown } from "@/types";

const RELATIONSHIP_FALLBACK_START = "2024-10-01";

const SPARKS = [["-60px", "-24px"], ["0px", "-44px"], ["60px", "-24px"], ["-52px", "30px"], ["4px", "44px"], ["56px", "28px"]];

export default function HomePage() {
  const { user } = useAuthStore();
  const { timeOfDay, subGreeting } = useTimeOfDay();
  const { playSound } = useSoundEffects();
  const location = useDistance();
  const markRead = useMarkOneRead();

  // Fetch recent notifications for the activity strip
  const { data: recentNotifs = [], isPending: notifsPending, isLoadingError: notifsFailed, refetch: refetchNotifs } = useNotifications(5);

  // Geolocation & Weather States
  const [weather, setWeather] = useState<{ temp: number; text: string; emoji: string } | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(() => Boolean(navigator.geolocation) && localStorage.getItem("show-weather") === "true");

  // Today's surprise reveal state
  const surpriseKey = () => `surprise-opened-${user?._id}-${format(new Date(), "yyyy-MM-dd")}`;
  const [revealSurprise, setRevealSurprise] = useState(() => localStorage.getItem(surpriseKey()) === "true");
  // Only the tap that opens it animates; coming back shows it already open.
  const [justOpened, setJustOpened] = useState(false);

  const handleOpenSurprise = () => {
    if (revealSurprise) return;
    playSound("chime");
    setJustOpened(true);
    setRevealSurprise(true);
    localStorage.setItem(surpriseKey(), "true");
  };

  // 1. Dynamic Relationship Start Date (fetched from populated profile)
  const { data: profile, isPending: profilePending, isLoadingError: profileFailed, refetch: refetchProfile } = useQuery({
    queryKey: ["user-me"],
    queryFn: async () => {
      const res = await api.get("/users/me");
      return res.data.user;
    },
  });

  const partner = profile?.partnerId;
  const rel = profile?.relationshipId;
  const relationshipStart = (rel && typeof rel === "object" && "startDate" in rel)
    ? rel.startDate
    : (user?.createdAt || RELATIONSHIP_FALLBACK_START);
  const togetherDays = daysBetween(new Date(relationshipStart), new Date());

  // 2. Fetch Countdowns to find the nearest upcoming target date
  const { data: countdowns = [], isPending: countdownsPending, isLoadingError: countdownsFailed, refetch: refetchCountdowns } = useQuery({
    queryKey: ["countdowns"],
    queryFn: async () => {
      const res = await api.get("/countdowns");
      return res.data.data;
    },
  });

  const [nowTimestamp, setNowTimestamp] = useState(() => Date.now());

  // Find nearest countdown in the future
  const upcomingCountdowns = useMemo(() => {
    return countdowns.filter((c: Countdown) => new Date(c.targetDate).getTime() > nowTimestamp);
  }, [countdowns, nowTimestamp]);
  const nearestCountdown = upcomingCountdowns[0]; // sorted by date in API
  const countdownTimer = useCountdown(nearestCountdown?.targetDate, nearestCountdown?.createdAt);

  // Keep the clock moving so an expired countdown gives way to the next one.
  const hasUpcomingCountdown = Boolean(nearestCountdown);
  useEffect(() => {
    if (!hasUpcomingCountdown) return;
    const interval = setInterval(() => setNowTimestamp(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [hasUpcomingCountdown]);

  // 3. Fetch Today's Message
  const { data: dailyMessageResponse, isPending: messagePending } = useQuery({
    queryKey: ["daily-message"],
    queryFn: async () => {
      const res = await api.get("/daily/message");
      return res.data.data;
    },
  });

  // 4. Fetch Daily Surprise
  const { data: surpriseResponse, isPending: surprisePending, isLoadingError: surpriseFailed, refetch: refetchSurprise } = useQuery({
    queryKey: ["daily-surprise"],
    queryFn: async () => {
      const res = await api.get("/daily/surprise");
      return res.data.data;
    },
  });

  // 5. Fetch Memories (for Memory of the Day)
  const { data: memories = [], isPending: memoriesLoading, isLoadingError: memoriesFailed, refetch: refetchMemories } = useQuery({
    queryKey: ["memories-dashboard"],
    queryFn: async () => {
      const res = await api.get("/memories");
      return res.data.data;
    },
  });

  const memoryOfTheDay = memories[0] ?? null;

  // Weather fetch using Geolocation + Open-Meteo API
  // Asks for a location only after "Show my weather"; the choice is kept on this device.
  const loadWeather = useCallback(() => {
    if (!navigator.geolocation) return;

    localStorage.setItem("show-weather", "true");
    setWeatherLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        try {
          const res = await fetch(
            `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true`
          );
          const data = await res.json();
          if (data.current_weather) {
            const temp = Math.round(data.current_weather.temperature);
            const code = data.current_weather.weathercode;
            
            // Map weathercode to descriptions and emoji
            let text = "Clear sky";
            let emoji = "☀️";

            if (code === 0) { text = "Clear sky"; emoji = "☀️"; }
            else if (code >= 1 && code <= 3) { text = "Partly cloudy"; emoji = "🌤️"; }
            else if (code >= 45 && code <= 48) { text = "Foggy"; emoji = "🌫️"; }
            else if (code >= 51 && code <= 67) { text = "Rainy"; emoji = "🌧️"; }
            else if (code >= 71 && code <= 86) { text = "Snowy"; emoji = "❄️"; }
            else if (code >= 95 && code <= 99) { text = "Thunderstorm"; emoji = "⛈️"; }

            setWeather({ temp, text, emoji });
          }
        } catch (err) {
          console.error("Weather fetch failed:", err);
        } finally {
          setWeatherLoading(false);
        }
      },
      () => {
        // location refused or unavailable
        setWeatherLoading(false);
      }
    );
  }, []);

  useEffect(() => {
    if (localStorage.getItem("show-weather") === "true") Promise.resolve().then(loadWeather);
  }, [loadWeather]);

  const bgClass = cn({
    "bg-time-morning": timeOfDay === "morning",
    "bg-time-afternoon": timeOfDay === "afternoon",
    "bg-time-evening": timeOfDay === "evening",
    "bg-time-night": timeOfDay === "night",
  });

  // Dynamic text color classes for the hero banner to keep text highly visible in both light/dark modes
  const isNight = timeOfDay === "night";
  const titleColor = isNight ? "text-slate-100" : "text-slate-900 dark:text-slate-100";
  const subGreetingColor = isNight ? "text-slate-300/90" : "text-slate-700/90 dark:text-slate-300/90";
  const messageLabelColor = isNight ? "text-slate-400" : "text-slate-500 dark:text-slate-400";
  const messageColor = isNight ? "text-slate-200" : "text-slate-800 dark:text-slate-200";
  const borderDividerColor = isNight ? "border-slate-200/15" : "border-foreground/10";

  return (
    <>
      <AmbientHearts />
      <div className="min-h-[calc(100dvh-6rem)] flex flex-col pb-8">
        {/* ── Hero Greeting ── */}
        <motion.div
          className={cn(
            "rounded-3xl p-6 sm:p-10 mb-8 relative overflow-hidden shadow-xl border border-white/10 glass",
            bgClass,
          )}
        >
          <div className="relative z-10 space-y-4">
            <div className="space-y-1">
              <motion.h1
                className={cn("text-3.5xl sm:text-4xl font-bold tracking-tight font-display", titleColor)}
              >
                Our Little Universe <span className="inline-block">💫</span>
              </motion.h1>
              <motion.p
                className={cn(
                  "min-h-[2lh] sm:min-h-[1lh] text-base sm:text-lg font-medium handwritten text-xl italic leading-relaxed",
                  subGreetingColor,
                )}
              >
                {subGreeting}
              </motion.p>
            </div>

            {/* Daily Message integrated inside the banner */}
            {messagePending ? (
              <Loading label="Loading daily message" shape="block" count={2} className="block h-26 space-y-3 pt-4" itemClassName="h-5 w-2/3 rounded-full" />
            ) : (
              <motion.div
                className={cn("pt-4 border-t flex flex-col gap-1.5", borderDividerColor)}
              >
                <div className={cn("flex items-center gap-1.5 text-xs font-black uppercase tracking-widest", messageLabelColor)}>
                  <MessageCircleHeart className="w-4 h-4 text-primary fill-primary" />
                  <span>{dailyMessageResponse?.message && !dailyMessageResponse.isFallback ? "Today's Message" : "A general note"}</span>
                </div>
                <p className={cn("min-h-[2lh] font-display text-lg sm:text-xl leading-relaxed italic pl-3 border-l border-primary/30", messageColor)}>
                  &ldquo;{dailyMessageResponse?.message || "You're the best part of every single day. Never forget that. ❤️"}&rdquo;
                </p>
              </motion.div>
            )}
          </div>
        </motion.div>

        {/* ── Study ── */}
        <div className="mb-8 empty:hidden">
          <StudyCard />
        </div>

        {/* ── Recent Activity Strip ── */}
          <motion.div
            className="mb-8"
          >
            <div className="flex items-center gap-2 mb-3">
              <Activity className="w-4 h-4 text-primary" />
              <span className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                Recent Activity
              </span>
            </div>
            <div className="flex h-[52px] gap-2 overflow-x-auto pb-2 scrollbar-none">
              {notifsFailed && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground" role="alert">
                  Couldn&apos;t load activity.
                  <button type="button" onClick={() => refetchNotifs()} className="min-h-[44px] px-2 font-semibold text-primary">Retry</button>
                </p>
              )}
              {!notifsFailed && recentNotifs.length === 0 && (
                notifsPending ? (
                  <Loading label="Loading activity" shape="block" count={3} className="flex w-max gap-2" itemClassName="h-11 w-44 rounded-full" />
                ) : <p className="self-center text-sm text-muted-foreground" role="status">Nothing new yet.</p>
              )}
              {recentNotifs.slice(0, 5).map((notif: AppNotification) => (
                <Link
                  key={notif._id}
                  href={getNotificationHref(notif)}
                  onClick={() => {
                    if (!notif.isRead) markRead.mutate(notif._id);
                  }}
                  className={cn(
                    "flex-shrink-0 flex min-h-[44px] items-center gap-2 px-3 py-2 rounded-xl border",
                    "bg-card dark:bg-card border-border shadow-sm",
                    "hover:border-primary/30 transition-all cursor-pointer group",
                    !notif.isRead && "border-primary/20 bg-primary/[0.03]"
                  )}
                >
                  <span className="text-base">
                    {notif.emoji}
                  </span>
                  <span className="text-xs font-medium text-foreground whitespace-nowrap truncate max-w-[180px]">
                    {notif.title}
                  </span>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                    {formatDistanceToNow(new Date(notif.createdAt), { addSuffix: false })}
                  </span>
                </Link>
              ))}
            </div>
          </motion.div>

        {/* ── Quick Shortcuts ── */}
        <motion.div
          className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-8"
        >
          {[
            { label: "Scrapbook", href: "/scrapbook", emoji: "📸", colorClass: "hover:border-primary/50 hover:shadow-[0_0_15px_rgba(232,88,122,0.15)]", color: "from-[#F2D4D8] to-[#E8B8C4] dark:from-[#3D1520] dark:to-[#4D1A2A]" },
            { label: "Letters", href: "/letters", emoji: "💌", colorClass: "hover:border-secondary/50 hover:shadow-[0_0_15px_rgba(184,169,201,0.15)]", color: "from-[#E8D4EC] to-[#D4B8E0] dark:from-[#2A1840] dark:to-[#361E52]" },
            { label: "Comfort", href: "/comfort", emoji: "🫂", colorClass: "hover:border-accent/50 hover:shadow-[0_0_15px_rgba(212,165,116,0.15)]", color: "from-[#F0DCC8] to-[#E8C8A0] dark:from-[#3A2010] dark:to-[#4A2A18]" },
            { label: "Lounge", href: "/lounge", emoji: "🎵", colorClass: "hover:border-success/50 hover:shadow-[0_0_15px_rgba(88,168,112,0.15)]", color: "from-[#D8E8D0] to-[#C0D8B8] dark:from-[#1A2E1A] dark:to-[#244024]" },
          ].map((action, idx) => (
            <Link
              key={idx}
              href={action.href}
              onClick={() => playSound("tap")}
              className={cn(
                "flex flex-col items-center justify-center p-4 rounded-2xl bg-card dark:bg-card border border-border hover:bg-card hover:shadow-sm transition-all duration-300 text-center group cursor-pointer active:scale-95 shadow-sm",
                action.colorClass
              )}
            >
              <div className={cn(
                "w-12 h-12 rounded-2xl bg-gradient-to-br flex items-center justify-center text-xl mb-3 shadow-inner transition-all duration-300 group-hover:scale-110 group-hover:rotate-3",
                action.color
              )}>
                {action.emoji}
              </div>
              <span className="text-xs font-extrabold text-foreground/80 leading-none group-hover:text-primary transition-colors">
                {action.label}
              </span>
            </Link>
          ))}
        </motion.div>

        {/* ── Cards Grid ── */}
        <motion.div
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
        >
          {/* Together Counter */}
          {profileFailed ? (
            <LoadError message="Couldn't load your journey." onRetry={() => refetchProfile()} />
          ) : profilePending ? (
            <Loading label="Loading your journey" shape="card" itemClassName="min-h-[212px]" />
          ) : (
          <motion.div className="card-cozy p-6 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
                  <Heart className="w-4 h-4 text-primary fill-primary" />
                  <span className="font-bold uppercase tracking-wider text-xs">Our Journey</span>
                </div>
                <p className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground mt-2">
                  {formatNumber(togetherDays)}
                  <span className="text-sm font-bold text-muted-foreground ml-2 block sm:inline">
                    Days Together
                  </span>
                </p>
              </div>
              <button
                type="button"
                aria-label="Play a heartbeat"
                className="flex h-12 w-12 items-center justify-center text-4xl select-none cursor-pointer"
                onClick={() => playSound("heartbeat")}
              >
                ❤️
              </button>
            </div>

            {/* Side-by-Side Avatars */}
            <div className="flex items-center justify-center gap-2.5 mt-6 pt-4 border-t border-border/40">
              {/* My Avatar */}
              <div className="relative group">
                <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-primary bg-primary/10 shadow-md transition-transform duration-350 group-hover:scale-105">
                  {profile?.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img decoding="async" src={sized(profile.avatar, 128)} alt={profile?.name} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center font-black text-primary text-xs">
                      {profile?.name?.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>
                <span className="absolute -bottom-1 -right-1 bg-primary text-primary-foreground text-xs font-black px-1.5 py-0.5 rounded-full border border-background uppercase tracking-widest leading-none scale-90 shadow-sm">Me</span>
              </div>

              {/* Connector */}
              <div className="flex items-center gap-1.5 relative px-2">
                <div className="w-8 h-[2px] bg-gradient-to-r from-primary/30 via-primary/50 to-secondary/30" />
                <div className="relative shrink-0 flex items-center justify-center">
                  <Heart className="w-5 h-5 text-primary fill-primary" />
                </div>
                <div className="w-8 h-[2px] bg-gradient-to-r from-secondary/30 via-secondary/50 to-primary/30" />
              </div>

              {/* Partner Avatar */}
              {partner ? (
                <div className="relative group">
                  <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-secondary bg-secondary/10 shadow-md transition-transform duration-350 group-hover:scale-105">
                    {partner.avatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img decoding="async" src={sized(partner.avatar, 128)} alt={partner.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center font-black text-secondary-foreground text-xs">
                        {partner.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <span className="absolute -bottom-1 -right-1 bg-secondary text-secondary-foreground text-xs font-black px-1.5 py-0.5 rounded-full border border-background uppercase tracking-widest leading-none scale-90 shadow-sm">Love</span>
                </div>
              ) : (
                <Link
                  href="/settings"
                  onClick={() => playSound("tap")}
                  aria-label="Invite your partner"
                  className="w-12 h-12 rounded-full border-2 border-dashed border-border flex items-center justify-center text-xs text-muted-foreground hover:border-primary transition-colors cursor-pointer"
                >
                  +
                </Link>
              )}
            </div>
          </motion.div>
          )}

          {/* Dynamic Next Countdown Card */}
          <motion.div className="card-cozy p-6 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground mb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-primary" />
                <span className="font-bold uppercase tracking-wider text-xs truncate max-w-[140px]">
                  {nearestCountdown ? nearestCountdown.title : "Next Hug"}
                </span>
              </div>
              {nearestCountdown && (
                <Link
                  href="/dreams"
                  onClick={() => playSound("tap")}
                  className="-my-3 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end text-sm font-bold text-primary hover:underline"
                >
                  All <ArrowRight className="w-2.5 h-2.5 ml-0.5" />
                </Link>
              )}
            </div>
            
            {countdownsPending ? (
              <Loading label="Loading countdowns" shape="block" count={3} className="grid grid-cols-3 gap-2" itemClassName="h-16 rounded-2xl" />
            ) : countdownsFailed ? (
              <LoadError bare message="Couldn't load countdowns." onRetry={() => refetchCountdowns()} />
            ) : nearestCountdown ? (
              countdownTimer.isExpired ? (
                <p className="text-xl font-bold text-success ">It&apos;s time! 🎉</p>
              ) : (
                <div className="flex gap-2">
                  <TimeBlock value={countdownTimer.days} label="days" />
                  <TimeBlock value={countdownTimer.hours} label="hours" />
                  <TimeBlock value={countdownTimer.minutes} label="min" />
                </div>
              )
            ) : (
              <div className="flex flex-col justify-center min-h-14">
                <p className="text-sm text-muted-foreground italic">No countdowns set.</p>
                <Link
                  href="/dreams"
                  onClick={() => playSound("tap")}
                  className="inline-flex min-h-[44px] items-center self-start text-sm font-bold text-primary hover:underline"
                >
                  Create one now ⏰
                </Link>
              </div>
            )}
          </motion.div>

          {/* Live Distance Card */}
          <motion.div className="card-cozy p-6 flex flex-col justify-between group">
            <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground mb-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-primary" />
                <span className="font-bold uppercase tracking-wider text-xs">Our Distance</span>
              </div>
              <Link
                href="/profile"
                onClick={() => playSound("tap")}
                className="-my-3 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end text-sm font-bold text-primary hover:underline"
              >
                Profile <ArrowRight className="w-2.5 h-2.5 ml-0.5" />
              </Link>
            </div>
            
            {location.isLoadingError ? (
              <LoadError bare message="Couldn't load your distance." onRetry={() => location.refetch()} />
            ) : !location.data ? (
              <Loading label="Loading distance" shape="counter" />
            ) : location.distance !== null ? (
              <div className="flex flex-col justify-center min-h-14">
                <div className="flex items-baseline gap-1.5">
                  <p className="text-3xl font-black text-foreground tabular-nums">{location.distance.toFixed(1)}</p>
                  <span className="text-xs font-bold text-muted-foreground">km apart</span>
                </div>
                <p className="text-sm text-primary font-bold mt-1">Just a heartbeat away ❤️</p>
              </div>
            ) : (
              <div className="flex flex-col justify-center min-h-14">
                <p className="text-sm text-muted-foreground italic">
                  {!location.data.sharing
                    ? "Your location sharing is off."
                    : location.data.noPartner
                      ? "No partner connected yet."
                      : !location.data.partnerSharing
                        ? `${location.data.partnerName} has location sharing off.`
                        : location.denied
                          ? "This device didn't give a location."
                          : "Waiting for both locations."}
                </p>
                {!location.data.sharing && (
                  <Link
                    href="/profile#location"
                    onClick={() => playSound("tap")}
                    className="inline-flex min-h-[44px] items-center self-start text-sm font-bold text-primary hover:underline"
                  >
                    Turn it on in Profile 📍
                  </Link>
                )}
              </div>
            )}
          </motion.div>

          {/* Today's Surprise (Collapsible Reveal Animation) */}
          {surprisePending ? (
            <Loading label="Loading surprise" shape="card" itemClassName="min-h-[212px]" />
          ) : surpriseFailed ? (
            <LoadError message="Couldn't load today's surprise." onRetry={() => refetchSurprise()} />
          ) : (
          <motion.div className="card-cozy p-6 group flex flex-col justify-between">
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-3">
              <Gift className="w-4 h-4 text-primary" />
              <span className="font-bold uppercase tracking-wider text-xs">Today&apos;s Surprise</span>
            </div>
            
            {/* Both faces share one cell, so the card keeps its height when the gift opens. */}
            <div className="grid flex-1 items-center">
              {(!revealSurprise || justOpened) && (
                <button
                  type="button"
                  onClick={handleOpenSurprise}
                  disabled={revealSurprise || !surpriseResponse}
                  aria-hidden={revealSurprise}
                  className={cn("[grid-area:1/1] flex w-full flex-col items-center justify-center rounded-xl py-4 cursor-pointer", revealSurprise && "gift-out pointer-events-none")}
                >
                  <span className="text-4xl filter drop-shadow-md" aria-hidden="true">🎁</span>
                  <span className="mt-3 text-sm font-bold text-muted-foreground group-hover:text-primary">{surpriseResponse ? "Tap to open" : "Wrapping it up…"}</span>
                </button>
              )}
              <div className={cn("[grid-area:1/1] relative space-y-2 py-1 text-center", !revealSurprise && "invisible", justOpened && "rise-in")}>
                {justOpened && SPARKS.map(([x, y]) => (
                  <span key={x + y} aria-hidden="true" className="spark" style={{ "--x": x, "--y": y } as React.CSSProperties} />
                ))}
                  <span className="text-xl">✨</span>
                  <h4 className="text-xs font-black text-foreground truncate">
                    {surpriseResponse?.title || "Daily Surprise"}
                  </h4>
                  <p className="text-sm text-muted-foreground line-clamp-2 italic">
                    {surpriseResponse ? surpriseResponse.detail || "Click to see what was prepared!" : "Loading…"}
                  </p>
                  <Link
                    href={surpriseResponse?.link || "/"}
                    // Nowhere to go until the surprise has arrived.
                    style={surpriseResponse ? undefined : { visibility: "hidden" }}
                    className="inline-flex min-h-[44px] items-center text-sm font-bold text-primary hover:underline bg-primary/10 px-4 rounded-full"
                    onClick={(e) => {
                      e.stopPropagation();
                      playSound("tap");
                    }}
                  >
                    View details →
                  </Link>
              </div>
            </div>
          </motion.div>
          )}

          {/* Memory of the Day */}
          <motion.div className="card-cozy p-6 cursor-pointer group flex flex-col justify-between">
            {memoriesLoading ? (
              <Loading label="Loading memories" shape="block" itemClassName="h-[140px] rounded-xl" />
            ) : memoriesFailed ? (
              <LoadError bare message="Couldn't load your memories." onRetry={() => refetchMemories()} />
            ) : memoryOfTheDay ? (
              <Link
                href={`/scrapbook/${memoryOfTheDay._id}`}
                onClick={() => playSound("tap")}
                className="flex flex-col h-full justify-between"
              >
                <div className="flex items-center gap-2 text-sm text-muted-foreground mb-3">
                  <Camera className="w-4 h-4 text-primary" />
                  <span className="font-bold uppercase tracking-wider text-xs">Memory of the Day</span>
                </div>
                <div className="relative rounded-xl bg-muted/50 p-6 text-center overflow-hidden border border-border/20 group-hover:border-primary/20 transition-all duration-300">
                  <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-secondary/10" />
                  <div className="relative">
                    <Sparkles className="w-8 h-8 text-primary/40 mx-auto mb-2 group-hover:rotate-12 transition-transform" />
                    <p className="font-extrabold text-foreground text-sm truncate">{memoryOfTheDay.title}</p>
                    <p className="text-sm text-muted-foreground mt-1">
                      {memoryOfTheDay.date
                        ? format(new Date(memoryOfTheDay.date), "MMM yyyy")
                        : "A saved memory"}
                    </p>
                  </div>
                </div>
              </Link>
            ) : (
              <div className="flex flex-col h-full justify-between">
                <div className="flex items-center gap-2 text-sm text-muted-foreground mb-3">
                  <Camera className="w-4 h-4 text-primary" />
                  <span className="font-bold uppercase tracking-wider text-xs">Memory of the Day</span>
                </div>
                <div className="relative rounded-xl bg-muted/50 p-6 text-center overflow-hidden border border-border/20">
                  <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-secondary/10" />
                  <div className="relative">
                    <Sparkles className="w-8 h-8 text-primary/40 mx-auto mb-2" />
                    <p className="font-extrabold text-foreground text-sm">No memories yet</p>
                    <p className="text-sm text-muted-foreground mt-1">Save your first moment in the scrapbook.</p>
                    <Link
                      href="/scrapbook"
                      onClick={() => playSound("tap")}
                      className="inline-flex min-h-[44px] items-center mt-3 text-sm font-bold text-primary hover:underline bg-primary/10 px-4 rounded-full"
                    >
                      Open scrapbook →
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </motion.div>

          {/* Dynamic Weather Widget */}
          <motion.div className="card-cozy p-6 flex flex-col justify-between">
            <div className="flex items-center gap-2 text-sm text-muted-foreground mb-3">
              <CloudSun className="w-4 h-4 text-primary" />
              <span className="font-bold uppercase tracking-wider text-xs">Weather</span>
            </div>
            
            {weatherLoading && !weather ? (
              <Loading label="Loading weather" shape="counter" />
            ) : weather ? (
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-3xl font-black text-foreground">{weather.temp}°C</p>
                  <p className="text-xs text-muted-foreground">{weather.text}</p>
                </div>
                <span className="text-4xl filter drop-shadow-sm">{weather.emoji}</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={loadWeather}
                className="min-h-14 self-start text-sm font-bold text-primary hover:underline cursor-pointer text-left"
              >
                Show my weather
                <span className="block text-sm font-normal text-muted-foreground">
                  Uses your location on this device only for the forecast.
                </span>
              </button>
            )}
            <p className="text-muted-foreground mt-3 handwritten text-sm">
              We&apos;re under the same sky ✨
            </p>
          </motion.div>


        </motion.div>
      </div>
    </>
  );
}

/* ── Helper Components ── */
function TimeBlock({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex flex-col items-center flex-1 p-2 rounded-2xl bg-muted/60 dark:bg-muted/40 border border-border/50 shadow-inner min-w-[64px]">
      <span className="text-2xl sm:text-3xl font-black text-primary tabular-nums tracking-tight">
        {String(value).padStart(2, "0")}
      </span>
      <span className="text-xs uppercase tracking-widest text-muted-foreground font-black mt-1 leading-none">
        {label}
      </span>
    </div>
  );
}
