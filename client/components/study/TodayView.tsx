"use client";

import { errorText, useStudyToday } from "@/lib/study";
import { useAuthStore } from "@/stores/useAuthStore";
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
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <MyList day={data} name={name} />
        <PartnerList partner={data.partner} />
      </div>
    </div>
  );
}
