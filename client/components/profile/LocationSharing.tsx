"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BusySpinner, LoadError, Loading } from "@/components/ui/States";
import { sendLocation, useLocationStatus } from "@/hooks/useDistance";
import api from "@/lib/api";
import { cn } from "@/lib/utils";

export function LocationSharing() {
  const queryClient = useQueryClient();
  const { data, isLoadingError, refetch } = useLocationStatus();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const on = data?.sharing === true;

  const toggle = async () => {
    setBusy(true);
    setProblem("");
    try {
      await api.put("/location/sharing", { enabled: !on });
      await queryClient.resetQueries({ queryKey: ["location"] });
      // Ask the browser now, while the person knows why it is asking.
      if (!on) sendLocation(setProblem);
    } catch {
      setProblem("Couldn't change location sharing. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="location" className="mt-8 pt-4 border-t border-border/40 scroll-mt-24">
      {isLoadingError ? (
        <LoadError bare message="Couldn't load location sharing." onRetry={() => refetch()} />
      ) : !data && !busy ? (
        <Loading label="Loading location sharing" shape="row" count={1} itemClassName="min-h-24" />
      ) : (
        <button
          type="button"
          role="switch"
          aria-checked={on}
          disabled={!data || busy}
          onClick={toggle}
          className="flex w-full min-h-[44px] items-center justify-between gap-4 text-left cursor-pointer disabled:opacity-50"
        >
          <span>
            <span className="block text-sm font-bold text-foreground">Share my location</span>
            <span className="block text-xs text-muted-foreground mt-0.5">
              Your partner can see how far away you are while Our Space is open. Your location is sent when you open
              Home, and the last one is kept until you turn this off.
            </span>
          </span>
          {busy && <BusySpinner label="Updating location sharing" />}
          <span className={cn("relative h-6 w-11 shrink-0 rounded-full border border-border", on ? "bg-primary" : "bg-muted")}>
            <span
              className={cn(
                "absolute left-0.5 top-0.5 h-[18px] w-[18px] rounded-full bg-white shadow transition-transform duration-[180ms] motion-reduce:transition-none",
                on && "translate-x-5"
              )}
            />
          </span>
        </button>
      )}
      {problem && <p role="alert" className="text-xs text-destructive mt-2">{problem}</p>}
    </div>
  );
}
