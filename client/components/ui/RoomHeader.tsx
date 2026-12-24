"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface RoomHeaderProps {
  title: string;
  subtitle: string;
  emoji: string;
  badge?: string;
  gradientClass?: string;
  actionButton?: React.ReactNode;
}

export function RoomHeader({
  title,
  subtitle,
  emoji,
  badge,
  gradientClass = "bg-primary/5 dark:bg-primary/10",
  actionButton,
}: RoomHeaderProps) {
  return (
    <motion.div
      className={cn(
        "relative w-full rounded-3xl p-6 sm:p-8 mb-8 border border-border/50 shadow-sm overflow-hidden flex flex-col md:flex-row md:items-center justify-between gap-6",
        gradientClass,
        "backdrop-blur-sm"
      )}
    >
      <div className="relative z-10 flex items-center gap-4 sm:gap-6">
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-card/60 border border-border/50 flex items-center justify-center text-4xl sm:text-5xl shadow-inner shrink-0 rotate-3">
          {emoji}
        </div>
        
        <div>
          {badge && (
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-primary/15 text-primary text-[10px] font-bold uppercase tracking-widest mb-2 border border-primary/20">
              {badge}
            </span>
          )}
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight">
            {title}
          </h1>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm">
            {subtitle}
          </p>
        </div>
      </div>

      {actionButton && (
        <div className="relative z-10 shrink-0 self-start md:self-center">
          {actionButton}
        </div>
      )}
    </motion.div>
  );
}
