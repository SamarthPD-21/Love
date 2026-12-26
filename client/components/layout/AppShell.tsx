"use client";

import { Loading } from "@/components/ui/States";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { Sidebar } from "./Sidebar";
import { BottomNav } from "./BottomNav";
import { BottomSheet } from "./BottomSheet";
import { FocusPill } from "./FocusPill";
import { Confetti } from "@/components/animations/Confetti";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { useTimeOfDay } from "@/hooks/useTimeOfDay";
import { useLiveNotifications } from "@/hooks/useNotifications";
import { usePartnerPresence } from "@/hooks/usePartnerPresence";
import { cn, sized } from "@/lib/utils";
import api from "@/lib/api";
import { useChatLive } from "@/lib/chat";
import { useRoomsLive } from "@/lib/rooms";
import { useStudyLive } from "@/lib/study";
import { startHugSync } from "@/lib/hugs";
import { useAuthStore } from "@/stores/useAuthStore";
import { useSoundEffects } from "@/hooks/useSoundEffects";
import PersistentPlayer from "@/components/music/PersistentPlayer";
import { Heart } from "lucide-react";

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { timeOfDay } = useTimeOfDay();
  const { playSound } = useSoundEffects();
  const pathname = usePathname();
  const partnerOnline = usePartnerPresence();

  // Live notification listener (socket.io) + unread polling
  useLiveNotifications();
  useChatLive();
  // Listening everywhere, so a kept page knows it changed while it was closed.
  useStudyLive();
  useRoomsLive();

  // Hugs still waiting from earlier go out from whichever page is open.
  const userId = useAuthStore((s) => s.user?._id);
  useEffect(() => (userId ? startHugSync(userId) : undefined), [userId]);

  const { data: profile, isPending } = useQuery({
    queryKey: ["user-me"],
    queryFn: async () => {
      const res = await api.get("/users/me");
      return res.data.user;
    },
  });

  const partner = profile?.partnerId;
  const getTimeEmoji = () => {
    switch (timeOfDay) {
      case "morning":
        return "🌅";
      case "afternoon":
        return "☀️";
      case "evening":
        return "🌇";
      default:
        return "🌙";
    }
  };

  const handleMenuOpen = () => {
    setSidebarOpen(false);
    setSheetOpen(true);
  };

  return (
    <div className="flex min-h-dvh lg:h-screen lg:overflow-hidden">
      {/* Global confetti layer */}
      <Confetti />

      {/* Sidebar — always visible on lg, drawer on mobile */}
      <AnimatePresence>
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      </AnimatePresence>

      {/* Main content */}
      <main
        className={cn(
          "flex-1 min-w-0 flex flex-col min-h-dvh lg:h-screen lg:overflow-y-auto relative z-10",
          "pb-[80px] lg:pb-0", // Bottom nav padding on mobile (matches 68px bar + safe area)
        )}
      >
        {/* Header Bar — visible on all viewports, aligns to top-right on desktop */}
        <header className="sticky top-0 z-30 flex items-center justify-between px-4 py-3 sm:px-6 lg:px-8 lg:py-4 bg-background/75 border-b border-border/10 backdrop-blur-md lg:justify-end">
          {partner ? (
            <Link
              href="/profile"
              onClick={() => playSound("tap")}
              className="flex lg:hidden min-h-[44px] items-center gap-2.5 group cursor-pointer hover:opacity-85 active:scale-95 transition-all"
            >
              <div className="relative shrink-0">
                <div className="w-9 h-9 rounded-xl overflow-hidden bg-primary/15 flex items-center justify-center border border-primary/10">
                {partner.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    decoding="async" src={sized(partner.avatar, 128)}
                    alt={partner.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xs font-bold text-foreground uppercase">
                    {partner.name.slice(0, 2)}
                  </span>
                )}
                </div>
                <span
                  className={cn(
                    "absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-zinc-950",
                    partnerOnline ? "bg-emerald-500" : "bg-muted-foreground/50"
                  )}
                  role="img"
                  aria-label={partnerOnline ? "Online" : "Offline"}
                  title={partnerOnline ? "Online" : "Offline"}
                />
              </div>
              <div className="min-w-0">
                <span className="text-xs text-muted-foreground uppercase tracking-wider font-bold block leading-none group-hover:text-primary transition-colors">
                  Partner
                </span>
                <span className="text-sm font-extrabold text-foreground leading-none mt-0.5 group-hover:text-primary transition-colors block">
                  {partner.name}
                </span>
              </div>
            </Link>
          ) : isPending ? (
            <Loading label="Loading partner" shape="block" itemClassName="h-9 w-24 rounded-full" />
          ) : !profile ? (
            <span />
          ) : (
            <div className="flex lg:hidden items-center gap-1.5 text-xs font-bold text-muted-foreground">
              <Heart className="w-4 h-4 text-primary fill-primary/20" />
              <span>Our Space</span>
            </div>
          )}

          {/* Controls — only time emoji + notification bell */}
          <div className="flex items-center gap-2.5">
            {userId ? <FocusPill key={userId} uid={userId} /> : null}
            <span className="text-sm cursor-help" title={`It's ${timeOfDay}!`}>
              {getTimeEmoji()}
            </span>
            <NotificationBell />
          </div>
        </header>

        <div className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-4 lg:py-6">
          {/* The shell stays; only the page inside it arrives. */}
          <div key={pathname} className="page-enter">
            {children}
          </div>
        </div>
      </main>

      {/* Bottom nav — mobile only */}
      <BottomNav onMenuOpen={handleMenuOpen} menuOpen={sheetOpen} />

      {/* Bottom sheet — secondary nav + quick actions (mobile only) */}
      <BottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />

      {/* Persistent global music player */}
      <PersistentPlayer />
    </div>
  );
}
