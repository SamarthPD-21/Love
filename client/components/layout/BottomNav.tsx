"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { duration, ease } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useSoundEffects } from "@/hooks/useSoundEffects";
import { bottomNavItems, isActivePath } from "@/lib/navigation";
import { useUnreadMessages } from "@/lib/chat";
import { warmOn } from "@/lib/rooms";

interface BottomNavProps {
  onMenuOpen: () => void;
  menuOpen: boolean;
}

export function BottomNav({ onMenuOpen, menuOpen }: BottomNavProps) {
  const pathname = usePathname();
  const { playSound } = useSoundEffects();
  const unread = useUnreadMessages();
  // The indicator moves on the tap, without waiting for the next page to be ready.
  const [tapped, setTapped] = useState<string | null>(null);
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) {
    setSeen(pathname);
    setTapped(null);
  }
  // Going back before that page arrived leaves the path as it was.
  useEffect(() => {
    const reset = () => setTapped(null);
    window.addEventListener("popstate", reset);
    return () => window.removeEventListener("popstate", reset);
  }, []);
  const shown = tapped ?? pathname;

  const isMoreActive = !bottomNavItems.some(
    (item) => isActivePath(shown, item.href)
  );

  return (
    <nav
      className={cn(
        "fixed bottom-0 left-0 right-0 z-50 lg:hidden",
        "bg-card backdrop-blur-xl border-t border-border",
        "shadow-[0_-1px_20px_rgb(var(--shadow-ink)/8%)]",
        "pb-[env(safe-area-inset-bottom)]"
      )}
    >
      <div className="flex items-center justify-around h-[68px] px-1">
        {bottomNavItems.map((item) => {
          const isActive = isActivePath(shown, item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              {...warmOn(item.href)}
              aria-current={isActive ? "page" : undefined}
              onClick={() => {
                playSound("tap");
                // Tapping the current page changes no path, so there is nothing to wait for.
                if (item.href !== pathname) setTapped(item.href);
              }}
              className={cn(
                "relative flex flex-col items-center justify-center gap-0.5 flex-1 py-1.5",
                "transition-all duration-200 cursor-pointer active:scale-[0.98]",
                isActive ? "text-primary" : "text-muted-foreground",
              )}
            >
              {/* Active pill background */}
              {isActive && (
                <motion.div
                  layoutId="bottom-nav-pill"
                  className="absolute -top-0.5 left-3 right-3 h-1.5 rounded-full bg-primary"
                  transition={{ duration: duration.normal, ease: ease.out }}
                />
              )}

              <span className={cn(
                "text-[22px] leading-none transition-transform duration-200",
                isActive && "scale-110"
              )}>
                {item.emoji}
              </span>
              {item.href === "/comfort" && unread > 0 && (
                <span className="absolute left-1/2 top-0.5 ml-2 min-w-5 rounded-full bg-primary px-1 text-center text-xs font-bold leading-5 text-primary-foreground ring-2 ring-card">
                  {unread > 99 ? "99+" : unread}
                  <span className="sr-only"> unread messages</span>
                </span>
              )}
              <span className={cn(
                "text-xs font-semibold leading-none",
                isActive && "font-bold"
              )}>
                {item.label}
              </span>
            </Link>
          );
        })}

        {/* More button */}
        <button
          aria-expanded={menuOpen}
          aria-haspopup="dialog"
          onClick={() => {
            playSound("pop");
            onMenuOpen();
          }}
          className={cn(
            "relative flex flex-col items-center justify-center gap-0.5 flex-1 py-1.5 min-h-[44px]",
            "transition-all duration-200 cursor-pointer active:scale-[0.98]",
            isMoreActive ? "text-primary" : "text-muted-foreground"
          )}
        >
          {isMoreActive && (
            <motion.div
              layoutId="bottom-nav-pill"
              className="absolute -top-0.5 left-3 right-3 h-1.5 rounded-full bg-primary"
              transition={{ duration: duration.normal, ease: ease.out }}
            />
          )}
          <span className="text-[22px] leading-none">⋯</span>
          <span className="text-xs font-semibold leading-none">More</span>
        </button>
      </div>
    </nav>
  );
}
