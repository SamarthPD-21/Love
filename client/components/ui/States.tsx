"use client";

import { useState } from "react";
import { button, card, meta } from "@/components/study/styles";

export function Loading({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-16 rounded-2xl border border-border bg-muted motion-safe:animate-pulse" />
      ))}
    </div>
  );
}

/** A failed first load. `bare` drops the card when it already sits inside one. */
export function LoadError({ message, onRetry, bare }: { message: string; onRetry: () => void; bare?: boolean }) {
  return (
    <div role="alert" className={`${bare ? "" : card} flex flex-wrap items-center justify-between gap-3`}>
      <p className="text-[16px] text-foreground">{message}</p>
      <button type="button" className={button} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/** A failed refresh: the content already on screen stays. */
export function StaleNote({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-3">
      <p className={meta}>Couldn&apos;t refresh. This may be out of date.</p>
      <button type="button" className={button} onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

/** For pages that fetch by hand: the same two failure flags React Query gives. */
export function useLoadStatus() {
  const [s, set] = useState({ loaded: false, failed: false });
  return {
    isLoadingError: s.failed && !s.loaded,
    isRefetchError: s.failed && s.loaded,
    ok: () => set({ loaded: true, failed: false }),
    fail: () => set((p) => ({ ...p, failed: true })),
  };
}
