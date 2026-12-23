import { button, card, meta } from "./styles";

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

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className={`${card} flex flex-wrap items-center justify-between gap-3`}>
      <p className="text-[16px] text-foreground">{message}</p>
      <button type="button" className={button} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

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
