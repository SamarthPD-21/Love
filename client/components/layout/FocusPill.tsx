"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Timer } from "lucide-react";
import { useSoundEffects } from "@/hooks/useSoundEffects";
import { clockText, isUp, settleFocus, useElapsed, useFocusStore, type FocusTimer } from "@/lib/focus";

function Time({ timer }: { timer: FocusTimer }) {
  const elapsed = useElapsed(timer);
  if (timer.since === null && isUp(timer)) return <>Time&apos;s up</>;
  return (
    <>
      {timer.rest ? "Break " : timer.since === null ? "Paused " : ""}
      {clockText(timer, elapsed)}
    </>
  );
}

/**
 * Always mounted: it stops the timer at zero from whichever room is open, and outside
 * Study it shows the time in the header, where it covers nothing.
 */
export function FocusPill({ uid }: { uid: string }) {
  const { timer, pending, manual } = useFocusStore(uid);
  const pathname = usePathname();
  const { playSound } = useSoundEffects();

  useEffect(() => {
    if (!timer || timer.since === null || timer.goal === null) return;
    const ring = () => {
      if (settleFocus(uid)) playSound("chime");
    };
    // Held a moment, so a second tab whose alarm fires at the same time stays quiet.
    const check = () => {
      if (!navigator.locks) return ring();
      void navigator.locks.request(`love.focus.${uid}`, { ifAvailable: true }, async (lock) => {
        if (!lock || !isUp(timer)) return;
        ring();
        await new Promise((done) => setTimeout(done, 2000));
      });
    };
    const left = timer.goal * 1000 - timer.banked - (Date.now() - timer.since);
    const alarm = setTimeout(check, Math.max(0, left) + 50);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(alarm);
      document.removeEventListener("visibilitychange", check);
    };
  }, [uid, timer, playSound]);

  if (pathname === "/study" || !(timer || pending || manual)) return null;
  const unsaved = pending || manual;
  return (
    <Link href="/study" aria-label={unsaved ? "Focus time not saved. Open Study" : "Focus timer. Open Study"}
      className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-3 text-sm font-semibold text-foreground tabular-nums">
      <Timer aria-hidden="true" className="h-4 w-4 text-primary" />
      {unsaved ? "Not saved" : timer ? <Time timer={timer} /> : null}
    </Link>
  );
}
