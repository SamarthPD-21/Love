"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { doneTasks, openTasks, useStudyLive, useStudyPractice, useStudyToday } from "@/lib/study";
import { LoadError } from "@/components/ui/States";
import { card, heading, meta, person } from "./styles";

export function StudyCard() {
  useStudyLive();
  const today = useStudyToday();
  const practice = useStudyPractice();

  if ((today.isError && !today.data) || (practice.isError && !practice.data)) {
    const retry = () => {
      void today.refetch();
      void practice.refetch();
    };
    return <LoadError message="Couldn't load Study." onRetry={retry} />;
  }

  if (!today.data || !practice.data) {
    return (
      <div role="status" className={`${card} h-[132px]`}>
        <span className="sr-only">Loading Study</span>
      </div>
    );
  }

  const { tasks } = today.data.me;
  const next = openTasks(tasks)[0];
  const { me, partner } = practice.data;

  return (
    <Link href="/study" className={`${card} block motion-reduce:transition-none! motion-reduce:active:transform-none!`}>
      <span className="flex items-center justify-between gap-3">
        <span className={heading}>Study</span>
        <span className={`flex items-center gap-1 ${meta}`}>
          {tasks.length === 0 ? "No tasks planned" : `${doneTasks(tasks).length} of ${tasks.length} done`}
          <ChevronRight aria-hidden="true" className="h-4 w-4" />
        </span>
      </span>
      <span className="mt-1 block truncate text-[16px] text-foreground">
        {next ? `Next: ${next.title}` : tasks.length === 0 ? "Plan your first task." : "All done for today."}
      </span>
      <span className={`mt-2 flex flex-wrap gap-x-4 ${meta}`}>
        <span>Practice today</span>
        <span>
          <span className={`font-semibold ${person.me.text}`}>You</span> {me.todayCount}/{me.target}
        </span>
        {partner ? (
          <span>
            <span className={`font-semibold ${person.partner.text}`}>{partner.name}</span> {partner.todayCount}/
            {partner.target}
          </span>
        ) : null}
      </span>
    </Link>
  );
}
