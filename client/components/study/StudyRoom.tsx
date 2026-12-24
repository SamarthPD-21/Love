"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { spring } from "@/lib/motion";
import { useStudyLive } from "@/lib/study";
import { PracticeView } from "./PracticeView";
import { TodayView } from "./TodayView";

const TABS = [
  { id: "today", label: "Today", href: "/study" },
  { id: "practice", label: "Practice", href: "/study?tab=practice" },
] as const;

export function StudyRoom() {
  const tab = useSearchParams().get("tab") === "practice" ? "practice" : "today";
  useStudyLive();

  return (
    <div className="space-y-4">
      <header>
        <h1 className="font-display text-[32px] leading-10 text-foreground">Study</h1>
        <p className="text-[14px] text-muted-foreground">Side by side, one task at a time.</p>
      </header>
      <nav aria-label="Study sections" className="flex w-fit gap-1 rounded-full border border-border bg-muted p-1">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            scroll={false}
            aria-current={tab === t.id ? "page" : undefined}
            className={`relative flex min-h-[44px] items-center rounded-full border border-transparent px-5 text-[15px] font-semibold motion-reduce:transition-none! motion-reduce:active:transform-none! ${
              tab === t.id ? "text-foreground" : "text-foreground/75"
            }`}
          >
            {tab === t.id ? (
              <motion.span layoutId="study-tab" transition={spring.control}
                className="absolute -inset-px rounded-full border border-border bg-card" />
            ) : null}
            <span className="relative">{t.label}</span>
          </Link>
        ))}
      </nav>
      <div key={tab} className="panel-enter">
        {tab === "practice" ? <PracticeView /> : <TodayView />}
      </div>
    </div>
  );
}
