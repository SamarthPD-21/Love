"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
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
            className={`flex min-h-[44px] items-center rounded-full border px-5 text-[15px] font-semibold motion-reduce:transition-none! motion-reduce:active:transform-none! ${
              tab === t.id ? "border-border bg-card text-foreground" : "border-transparent text-muted-foreground"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {tab === "practice" ? <PracticeView /> : <TodayView />}
    </div>
  );
}
