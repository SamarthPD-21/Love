"use client";

import { Loading } from "@/components/ui/States";
import Link from "next/link";
import { warmOn } from "@/lib/rooms";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { duration, ease } from "@/lib/motion";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn, daysBetween, sized } from "@/lib/utils";
import api from "@/lib/api";
import { useSoundEffects } from "@/hooks/useSoundEffects";
import { useToastStore } from "@/stores/useToastStore";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Logo } from "@/components/ui/Logo";
import { sidebarNavItems, isActivePath } from "@/lib/navigation";
import { useUnreadMessages } from "@/lib/chat";
import { usePartnerPresence } from "@/hooks/usePartnerPresence";
import {
  X,
  User,
  Sun,
  Moon,
  RefreshCw,
} from "lucide-react";

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export function Sidebar({ isOpen, onClose }: SidebarProps) {
  const pathname = usePathname();
  const unread = useUnreadMessages();
  const { playSound } = useSoundEffects();
  const partnerOnline = usePartnerPresence();

  const { data: profile, isPending } = useQuery({
    queryKey: ["user-me"],
    queryFn: async () => {
      const res = await api.get("/users/me");
      return res.data.user;
    },
  });

  const partner = profile?.partnerId;
  const relationship = profile?.relationshipId;
  const relationshipStart = relationship?.startDate || profile?.createdAt;
  const togetherDays = relationshipStart ? daysBetween(new Date(relationshipStart), new Date()) : 0;

  return (
    <>
      {/* Backdrop for mobile */}
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/30 backdrop-blur-sm z-40 lg:hidden"
          onClick={onClose}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed top-0 left-0 h-full w-[280px] z-50 flex flex-col",
          "bg-card/95 backdrop-blur-xl border-r border-border",
          // Off screen on a phone, so out of the tab order too.
          !isOpen && "max-lg:invisible",
          "transition-transform duration-300 ease-in-out",
          isOpen ? "translate-x-0 flex" : "-translate-x-full hidden lg:flex",
          "lg:translate-x-0 lg:relative lg:h-svh lg:z-auto"
        )}
      >
        {/* Logo */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-border">
          <Link
            href="/"
            className="flex min-h-[44px] items-center gap-2.5 group"
            onClick={() => {
              playSound("tap");
              onClose();
            }}
          >
            <Logo className="h-9 w-9 shrink-0" />
            <span className="text-xl font-black tracking-tight text-foreground">
              Our Space
            </span>
          </Link>
          <button
            onClick={onClose}
            aria-label="Close menu"
            className="lg:hidden flex h-[44px] w-[44px] items-center justify-center rounded-lg hover:bg-muted transition-colors"
          >
            <X className="w-5 h-5 text-muted-foreground" />
          </button>
        </div>

        {/* Partner Profile Card */}
        <div className="px-4 py-4 border-b border-border bg-muted/20">
          {partner ? (
            <Link
              href="/profile"
              {...warmOn("/profile")}
              onClick={() => {
                playSound("tap");
                onClose();
              }}
              className="flex items-center gap-3 p-3 rounded-2xl bg-card/40 backdrop-blur-md border border-border hover:bg-card hover:border-primary/20 transition-all duration-300 group cursor-pointer shadow-sm active:scale-[0.98]"
            >
              {/* Partner Avatar */}
              <div className="relative shrink-0">
                <div className="w-12 h-12 rounded-xl overflow-hidden bg-gradient-to-br from-primary/20 to-secondary/20 flex items-center justify-center border border-primary/10">
                {partner.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    decoding="async" src={sized(partner.avatar, 128)}
                    alt={partner.name}
                    className="w-full h-full object-cover transition-transform duration-350 group-hover:scale-105"
                  />
                ) : (
                  <span className="text-lg font-black text-foreground uppercase">
                    {partner.name.slice(0, 2)}
                  </span>
                )}
                </div>
                {/* Presence indicator */}
                <span
                  className={cn(
                    "absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-background",
                    partnerOnline ? "bg-emerald-400" : "bg-muted-foreground/50"
                  )}
                  role="img"
                  aria-label={partnerOnline ? "Online" : "Offline"}
                  title={partnerOnline ? "Online" : "Offline"}
                />
              </div>

              {/* Partner Details */}
              <div className="flex-1 min-w-0">
                <p className="text-xs text-muted-foreground uppercase tracking-widest font-black">
                  My Partner
                </p>
                <h4 className="text-sm font-extrabold text-foreground truncate group-hover:text-primary transition-colors">
                  {partner.name}
                </h4>
                <p className="text-xs text-primary font-bold flex items-center gap-1 mt-0.5">
                  💕 Together {togetherDays} Days
                </p>
              </div>
            </Link>
          ) : isPending ? (
            <Loading label="Loading partner" shape="row" count={1} itemClassName="h-[74px]" />
          ) : !profile ? (
            <div className="h-[74px]" />
          ) : (
            <Link
              href="/settings"
              {...warmOn("/settings")}
              onClick={() => {
                playSound("tap");
                onClose();
              }}
              className="flex flex-col gap-2 p-3 rounded-2xl border border-dashed border-border hover:border-primary/50 transition-all duration-200 cursor-pointer group bg-card/20"
            >
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0 text-primary">
                  <User className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs font-bold text-foreground truncate">
                    No partner connected
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Connect in settings
                  </p>
                </div>
              </div>
            </Link>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-1">
          {sidebarNavItems.map((item) => {
            const isActive = isActivePath(pathname, item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                {...warmOn(item.href)}
                aria-current={isActive ? "page" : undefined}
                onClick={() => {
                  playSound("tap");
                  onClose();
                }}
                className={cn(
                  "relative flex min-h-[44px] items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-bold transition-all duration-300 cursor-pointer group active:scale-[0.98]",
                  isActive
                    ? "bg-gradient-to-r from-primary/[0.08] to-accent/[0.04] text-primary border border-primary/20 shadow-sm shadow-primary/5"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/40 hover:translate-x-0.5",
                )}
              >
                {isActive && (
                  <motion.div
                    layoutId="sidebar-indicator"
                    className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-5 rounded-r-full bg-gradient-to-b from-primary to-accent"
                    transition={{ duration: duration.normal, ease: ease.out }}
                  />
                )}
                <span className="text-base group-hover:scale-110 transition-transform duration-200">{item.emoji}</span>
                <span>{item.label}</span>
                {item.href === "/comfort" && unread > 0 && (
                  <span className="ml-auto min-w-5 rounded-full bg-primary px-1 text-center text-xs font-bold leading-5 text-primary-foreground">
                    {unread > 99 ? "99+" : unread}
                    <span className="sr-only"> unread messages</span>
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="p-4 border-t border-border flex flex-col items-center gap-3 w-full">
          <GlobalRefreshButton />
          <ThemeToggle />
          <p className="text-xs text-muted-foreground text-center">
            Made with love ♥
          </p>
        </div>
      </aside>
    </>
  );
}

function GlobalRefreshButton() {
  const queryClient = useQueryClient();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { playSound } = useSoundEffects();
  const showToast = useToastStore((s) => s.showToast);

  const handleRefresh = async () => {
    playSound("whoosh");
    setIsRefreshing(true);
    try {
      await queryClient.invalidateQueries();
      showToast("Space synchronized!", "success");
    } catch (err) {
      console.error(err);
    } finally {
      setTimeout(() => setIsRefreshing(false), 800);
    }
  };

  return (
    <button
      onClick={handleRefresh}
      disabled={isRefreshing}
      className={cn(
        "flex items-center justify-between w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-border/50",
        "bg-muted/40 hover:bg-muted/80 transition-all duration-300",
        "text-sm font-medium text-foreground cursor-pointer group active:scale-[0.98] disabled:opacity-85"
      )}
      aria-label="Synchronize Space"
    >
      <span className="flex items-center gap-2">
        <RefreshCw className={cn("w-4 h-4 text-primary", isRefreshing ? "animate-spin" : "group-hover:rotate-180 transition-transform duration-500")} />
        <span>Sync Space</span>
      </span>
    </button>
  );
}

function ThemeToggle() {
  const { setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    Promise.resolve().then(() => setMounted(true));
  }, []);

  if (!mounted) {
    return <div className="h-11 w-full bg-muted/20 rounded-xl" />;
  }

  const toggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  };

  return (
    <button
      onClick={toggleTheme}
      className={cn(
        "flex items-center justify-between w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-border/50",
        "bg-muted/40 hover:bg-muted/80 transition-all duration-300",
        "text-sm font-medium text-foreground cursor-pointer group active:scale-[0.98]"
      )}
      aria-label="Toggle Theme"
    >
      <span className="flex items-center gap-2">
        {resolvedTheme === "dark" ? (
          <Sun className="w-4 h-4 text-amber-400 group-hover:rotate-45 transition-transform duration-500" />
        ) : (
          <Moon className="w-4 h-4 text-purple-500 group-hover:-rotate-12 transition-transform duration-500" />
        )}
        <span>{resolvedTheme === "dark" ? "Light Mode" : "Dark Mode"}</span>
      </span>
    </button>
  );
}
