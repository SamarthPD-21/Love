"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { button, card, meta } from "@/components/study/styles";

type LoadingProps = {
  label: string;
  shape?: "row" | "block" | "card" | "photo" | "envelope" | "movie" | "chat" | "letter" | "counter" | "form";
  count?: number;
  className?: string;
  itemClassName?: string;
};

function LoadingItem({ shape, itemClassName = "", index }: Pick<LoadingProps, "shape" | "itemClassName"> & { index: number }) {
  const lines = (
    <span className="block w-full space-y-2">
      <span className="loading-shape h-4 w-3/5 rounded-full" />
      <span className="loading-shape h-3 w-4/5 rounded-full" />
    </span>
  );

  switch (shape) {
    case "block":
      return <span className={`loading-shape ${itemClassName}`} />;
    case "chat":
      return <span className={`loading-shape rounded-2xl ${index % 2 ? "ml-auto h-11 w-2/5 rounded-br-sm" : "h-16 w-3/5 rounded-bl-sm"}`} />;
    case "envelope":
      return (
        <span className="loading-shape aspect-[1.6] w-full max-w-sm rounded-xl">
          <span className="block h-1/2 bg-primary/5 [clip-path:polygon(0_0,50%_100%,100%_0)]" />
        </span>
      );
    case "photo":
      return (
        <span className={`block rounded-sm border border-border bg-card p-3 ${itemClassName}`}>
          <span className="loading-shape mb-3 aspect-[4/3] rounded-sm" />
          {lines}
        </span>
      );
    case "movie":
      return (
        <span className="flex flex-col overflow-hidden rounded-2xl border border-border sm:flex-row">
          <span className="loading-shape aspect-[2/3] shrink-0 sm:w-40" />
          <span className="flex min-h-44 flex-1 items-center p-5">{lines}</span>
        </span>
      );
    case "letter":
      return (
        <span className="block space-y-6 rounded-2xl border border-border bg-card p-6 sm:p-10">
          {lines}
          {[0, 1, 2].map((i) => (
            <span key={i} className="block space-y-4">
              <span className="loading-shape h-3 rounded-full" />
              <span className="loading-shape h-3 rounded-full" />
              <span className="loading-shape h-3 w-2/3 rounded-full" />
            </span>
          ))}
        </span>
      );
    case "counter":
      return (
        <span className="flex h-14 flex-col justify-center gap-2">
          <span className="loading-shape h-7 w-20 rounded-lg" />
          <span className="loading-shape h-3 w-32 max-w-full rounded-full" />
        </span>
      );
    case "form":
      return (
        <span className={`flex flex-col justify-between gap-6 rounded-2xl border border-border bg-card p-5 ${itemClassName}`}>
          {lines}
          {[0, 1].map((i) => (
            <span key={i} className="block space-y-2">
              <span className="loading-shape h-3 w-1/3 rounded-full" />
              <span className="loading-shape h-11 rounded-xl" />
            </span>
          ))}
          <span className="loading-shape h-11 rounded-xl" />
        </span>
      );
    case "card":
      return (
        <span className={`flex flex-col justify-between gap-4 rounded-2xl border border-border bg-card p-5 ${itemClassName}`}>
          {lines}
          <span className="loading-shape h-3 w-1/3 rounded-full" />
        </span>
      );
    default:
      return (
        <span className={`flex min-h-16 items-center gap-3 rounded-2xl border border-border p-3 ${itemClassName}`}>
          <span className="loading-shape size-10 shrink-0 rounded-full" />
          {lines}
        </span>
      );
  }
}

export function Loading({ label, shape = "row", count = shape === "row" ? 3 : 1, className = "block space-y-3", itemClassName }: LoadingProps) {
  return (
    <span role="status" className="loading-area block min-w-0">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" className={className}>
        {Array.from({ length: count }, (_, index) => (
          <LoadingItem key={index} index={index} shape={shape} itemClassName={itemClassName} />
        ))}
      </span>
    </span>
  );
}

export function BusySpinner({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex shrink-0 align-middle">
      <span className="sr-only">{label}</span>
      <Loader2 aria-hidden="true" className="size-4 animate-spin" />
    </span>
  );
}

type AsyncButtonProps = Omit<React.ComponentProps<"button">, "onClick"> & {
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => Promise<void>;
  busyLabel: string;
};

/** Keep pending feedback local to the clicked row. */
export function AsyncButton({ onClick, busyLabel, children, className, ...props }: AsyncButtonProps) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      {...props}
      disabled={busy || props.disabled}
      className={`relative ${className ?? ""} disabled:opacity-50 disabled:cursor-wait`}
      onClick={async (event) => {
        setBusy(true);
        try {
          await onClick(event);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? (
        <>
          <span className="invisible" aria-hidden="true">{children}</span>
          <span className="absolute inset-0 flex items-center justify-center">
            <BusySpinner label={busyLabel} />
          </span>
        </>
      ) : children}
    </button>
  );
}

/** A failed first load. `bare` drops the card when it already sits inside one. */
export function LoadError({ message, onRetry, bare }: { message: string; onRetry: () => void; bare?: boolean }) {
  return (
    <div role="alert" className={`${bare ? "" : card} flex flex-wrap items-center justify-between gap-3`}>
      <p className="text-base text-foreground">{message}</p>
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
    initial: !s.loaded,
    isLoadingError: s.failed && !s.loaded,
    isRefetchError: s.failed && s.loaded,
    ok: () => set({ loaded: true, failed: false }),
    fail: () => set((p) => ({ ...p, failed: true })),
  };
}
