"use client";

import { errorText, useStudyToday } from "@/lib/study";
import { useAuthStore } from "@/stores/useAuthStore";
import { CarryPrompt } from "./CarryPrompt";
import { MyList } from "./MyList";
import { PartnerList } from "./PartnerList";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import { formatDay, meta } from "./styles";

export function TodayView() {
  const { data, error, isError, refetch } = useStudyToday();
  const name = useAuthStore((s) => s.user?.name) ?? "You";

  if (!data) {
    return isError ? (
      <LoadError message={errorText(error, "Couldn't load today's tasks.")} onRetry={() => void refetch()} />
    ) : (
      <Loading label="Loading today's tasks" />
    );
  }

  return (
    <div className="space-y-3">
      <p className={meta}>{formatDay(data.today)}</p>
      {isError ? <StaleNote onRetry={() => void refetch()} /> : null}
      {/* Source order is the phone order: your list, your partner, then what was left over. */}
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 lg:col-start-1">
          <MyList day={data} name={name} />
        </div>
        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <PartnerList partner={data.partner} />
        </div>
        <div className="min-w-0 empty:hidden lg:col-start-1">
          <CarryPrompt key={data.today} tasks={data.me.carry} today={data.today} />
        </div>
      </div>
    </div>
  );
}
