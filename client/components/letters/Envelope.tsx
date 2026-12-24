"use client";

import Link from "next/link";
import { Heart } from "lucide-react";
import { cn } from "@/lib/utils";

interface EnvelopeProps {
  title: string;
  sender: string;
  date: string;
  isLocked?: boolean;
  unlockInfo?: string;
  href: string;
  className?: string;
}

export function Envelope({
  title,
  sender,
  date,
  isLocked = false,
  unlockInfo,
  href,
  className,
}: EnvelopeProps) {
  return (
    <Link
      href={href}
      className={cn(
        "block relative w-full max-w-sm aspect-[1.6] rounded-xl bg-transparent group perspective-[1000px]",
        className
      )}
    >
      <div className="relative w-full h-full preserve-3d transition-transform duration-[80ms] group-hover:scale-[1.02] group-active:scale-[0.98]">
        {/* Envelope Back & Bottom Folds */}
        <div className="absolute inset-0 bg-[#E3D5C8] dark:bg-[#4A4159] rounded-xl shadow-md border border-[#C4B5A6] dark:border-[#7A6D92] overflow-hidden">
          {/* Left Fold */}
          <div className="absolute left-0 bottom-0 top-0 w-1/2 bg-gradient-to-tr from-[#D6C6B7] to-[#E6D9CD] dark:from-[#40384F] dark:to-[#51476A] [clip-path:polygon(0_0,_100%_50%,_0_100%)]" />
          {/* Right Fold */}
          <div className="absolute right-0 bottom-0 top-0 w-1/2 bg-gradient-to-tl from-[#D6C6B7] to-[#E6D9CD] dark:from-[#40384F] dark:to-[#51476A] [clip-path:polygon(100%_0,_0_50%,_100%_100%)]" />
          {/* Bottom Fold */}
          <div className="absolute left-0 right-0 bottom-0 h-3/5 bg-gradient-to-t from-[#D0BFAF] to-[#DCCDBF] dark:from-[#3A3348] dark:to-[#473E5A] [clip-path:polygon(0_100%,_50%_0,_100%_100%)]" />
        </div>

        {/* Envelope Top Flap */}
        <div className="absolute left-0 right-0 top-0 h-1/2 bg-[#D3C2B2] dark:bg-[#5B5073] [clip-path:polygon(0_0,_50%_100%,_100%_0)] rounded-t-xl">
          {/* Lock Badge */}
          {isLocked && (
            <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-rose-500 text-white rounded-full p-1.5 shadow-md flex items-center justify-center">
              <span role="img" aria-label="Sealed" className="text-xs font-bold">🔒</span>
            </div>
          )}
        </div>

        {/* The address label sits on top of the folds, below the flap's point. */}
        <div className="absolute inset-x-3 bottom-3 rounded-lg border border-border bg-card px-3 py-2 shadow-sm">
          <h4 className="font-bold text-sm text-foreground line-clamp-1">{title}</h4>
          <p className="flex justify-between gap-2 text-xs text-muted-foreground">
            <span className="truncate">From {sender}</span>
            <span className="shrink-0">{date}</span>
          </p>
        </div>

        {/* Heart Seal (Sticker) */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white dark:bg-zinc-800 rounded-full w-8 h-8 flex items-center justify-center shadow-md border border-zinc-200/40">
            <Heart
              className={cn(
                "w-4 h-4",
                isLocked ? "text-muted-foreground" : "text-rose-500 fill-rose-500"
              )}
            />
        </div>
      </div>

      {/* Lock Criteria message under envelope */}
      {isLocked && unlockInfo && (
        <div className="absolute inset-x-0 -bottom-8 text-center">
          <p className="text-xs text-primary font-semibold bg-rose-50 dark:bg-rose-950/20 py-0.5 px-2 rounded-full inline-block">
            {unlockInfo}
          </p>
        </div>
      )}
    </Link>
  );
}
