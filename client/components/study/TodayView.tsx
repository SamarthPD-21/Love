"use client";

import Link from "next/link";
import { daysInWords, daysUntil, errorText, useStudyGoals, useStudyToday, whoseDeadline } from "@/lib/study";
import { useAuthStore } from "@/stores/useAuthStore";
import { CarryPrompt } from "./CarryPrompt";
import { CheckinCard } from "./CheckinCard";
import { FocusCard } from "./FocusCard";
import { MyList } from "./MyList";
import { PartnerList } from "./PartnerList";
import { ProgressCard } from "./ProgressCard";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import { formatDay, meta } from "./styles";

const SOON_DAYS = 14;

/** One quiet line for the nearest deadline that is close. */
function NextDeadline() {
  const { data, isPending } = useStudyGoals();
  if (isPending) return <Loading label="Loading deadlines" shape="block" className="block py-3" itemClassName="h-5 w-1/2 rounded-full" />;
  const next = data?.deadlines.find((d) => daysUntil(d.day, data.today) >= 0);
  if (!data || !next || daysUntil(next.day, data.today) > SOON_DAYS) return null;
  return (
    <Link href="/study?tab=goals" className={`${meta} flex min-h-[44px] items-center`}>
      <span className="min-w-0 break-words">
        {daysInWords(next.day, data.today, next.isEstimate)}: {next.title} · {whoseDeadline(next, data)}
      </span>
    </Link>
  );
}

export function TodayView() {
  const { data, error, isError, refetch } = useStudyToday();
  // The deadline line is asked for along with the day, not after it.
  useStudyGoals();
  const name = useAuthStore((s) => s.user?.name) ?? "You";
  const uid = useAuthStore((s) => s.user?._id);

  if (!data) {
    return isError ? (
      <LoadError message={errorText(error, "Couldn't load today's tasks.")} onRetry={() => void refetch()} />
    ) : (
      <Loading label="Loading today's tasks" shape="card" count={2} className="grid gap-3 pt-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" itemClassName="h-56" />
    );
  }

  return (
    <div className="space-y-3">
      <p className={meta}>{formatDay(data.today)}</p>
      <NextDeadline />
      {isError ? <StaleNote onRetry={() => void refetch()} /> : null}
      {/* Source order is the phone order: your list, your partner, then what was left over. */}
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-3 lg:col-start-1">
          <MyList day={data} name={name} />
          {uid ? <FocusCard key={uid} uid={uid} day={data} /> : null}
        </div>
        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <PartnerList partner={data.partner} />
        </div>
        <div className="min-w-0 empty:hidden lg:col-start-1">
          <CarryPrompt key={data.today} tasks={data.me.carry} today={data.today} />
        </div>
      </div>
      <CheckinCard day={data} />
      <ProgressCard paired={!!data.partner} />
    </div>
  );
}
