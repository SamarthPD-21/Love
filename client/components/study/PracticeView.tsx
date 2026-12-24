"use client";

import { useEffect, useState } from "react";
import axios from "axios";
import { RefreshCw, Settings2 } from "lucide-react";
import { errorText, useStudyPractice, useSyncPractice } from "@/lib/study";
import { ContestList } from "./ContestList";
import { PersonCard } from "./PersonCard";
import { PracticeSettingsSheet } from "./PracticeSettingsSheet";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import { button, card, meta } from "./styles";

export function PracticeView() {
  const { data, error, isError, refetch } = useStudyPractice();
  const [settings, setSettings] = useState(false);
  const [cooling, setCooling] = useState(false);
  const sync = useSyncPractice();

  useEffect(() => {
    if (!cooling) return;
    const timer = setTimeout(() => setCooling(false), 60_000);
    return () => clearTimeout(timer);
  }, [cooling]);

  if (!data) {
    return isError ? (
      <LoadError message={errorText(error, "Couldn't load practice.")} onRetry={() => void refetch()} />
    ) : (
      <Loading label="Loading practice" />
    );
  }

  const syncing = sync.isPending || data.syncing;

  function startSync() {
    sync.mutate(undefined, {
      onError: (failure) => {
        if (axios.isAxiosError(failure) && failure.response?.status === 429) setCooling(true);
      },
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <p role="status" className={`${meta} mr-auto`}>
          {syncing ? "Syncing…" : cooling ? "Synced recently. Try again in a minute." : ""}
        </p>
        <button type="button" className={button} onClick={() => setSettings(true)}>
          <Settings2 aria-hidden="true" className="h-4 w-4" /> Handles and target
        </button>
        <button type="button" className={button} disabled={syncing || cooling} onClick={startSync}>
          <RefreshCw aria-hidden="true" className={`h-4 w-4 ${syncing ? "motion-safe:animate-spin" : ""}`} /> Sync
        </button>
      </div>
      {isError ? <StaleNote onRetry={() => void refetch()} /> : null}
      <div className="grid items-start gap-3 md:grid-cols-2">
        <PersonCard data={data.me} who="me" />
        {data.partner ? (
          <PersonCard data={data.partner} who="partner" />
        ) : (
          <p className={`${card} text-[16px] text-muted-foreground`}>
            Once your partner joins your home, their practice shows up here.
          </p>
        )}
      </div>
      <ContestList contests={data.contests} me={data.me} partner={data.partner} />
      {settings ? <PracticeSettingsSheet me={data.me} onClose={() => setSettings(false)} /> : null}
    </div>
  );
}
