"use client";

import { useEffect, useState } from "react";
import axios from "axios";
import { RefreshCw, Settings2 } from "lucide-react";
import { errorText, useStudyPractice, useSyncPractice } from "@/lib/study";
import { ContestList } from "./ContestList";
import { PersonCard, PlatformDetails } from "./PersonCard";
import { PracticeSettingsSheet } from "./PracticeSettingsSheet";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import { button, card, heading, meta, primaryButton } from "./styles";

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
      <Loading label="Loading practice" shape="card" count={2} className="grid gap-3 md:grid-cols-2" itemClassName="h-56" />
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

  const people = data.partner ? [data.me, data.partner] : [data.me];
  const connected = people.some((p) => p.handles.length > 0);
  const accounts = (className: string, label: string) => (
    <button type="button" className={className} onClick={() => setSettings(true)}>
      <Settings2 aria-hidden="true" className="h-4 w-4" /> {label}
    </button>
  );

  return (
    <div className="space-y-3">
      {isError ? <StaleNote onRetry={() => void refetch()} /> : null}
      <div className="grid items-start gap-3 md:grid-cols-2">
        <PersonCard data={data.me} />
        {data.partner ? (
          <PersonCard data={data.partner} />
        ) : (
          <p className={`${card} text-base text-muted-foreground`}>
            Once your partner joins your home, their practice shows up here.
          </p>
        )}
      </div>
      {data.me.handles.length === 0 ? (
        <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
          <p className={`${meta} max-w-sm`}>Connect your accounts and your solves are counted automatically.</p>
          {accounts(primaryButton, "Connect accounts")}
        </div>
      ) : null}
      <ContestList contests={data.contests} me={data.me} partner={data.partner} />
      {connected ? (
        <details className={card}>
          <summary className={`${heading} flex min-h-[44px] cursor-pointer items-center`}>Platform details</summary>
          <div className="mt-2 grid items-start gap-4 md:grid-cols-2">
            {people.map((p) => (
              <PlatformDetails key={p._id} data={p} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {accounts(button, "Accounts and daily goal")}
            <button type="button" className={button} disabled={syncing || cooling} onClick={startSync}>
              <RefreshCw aria-hidden="true" className={`h-4 w-4 ${syncing ? "motion-safe:animate-spin" : ""}`} /> Sync
            </button>
            <p role="status" className={meta}>
              {syncing ? "Syncing…" : cooling ? "Synced recently. Try again in a minute." : ""}
            </p>
          </div>
        </details>
      ) : data.me.handles.length === 0 ? null : (
        accounts(button, "Accounts and daily goal")
      )}
      {settings ? <PracticeSettingsSheet me={data.me} onClose={() => setSettings(false)} /> : null}
    </div>
  );
}
