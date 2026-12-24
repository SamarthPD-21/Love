import { Fragment, type ReactNode } from "react";
import { fresh } from "@/lib/chat";
import { cn } from "@/lib/utils";

/** Web addresses become links; everything else stays text. */
function linked(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"']+)/gi).map((part, i) => {
    if (i % 2 === 0) return part;
    const url = part.replace(/[.,!?;:)\]}]+$/, "");
    return (
      <Fragment key={i}>
        <a href={url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
          {url}
        </a>
        {part.slice(url.length)}
      </Fragment>
    );
  });
}

export function Bubble({
  id,
  mine,
  text,
  failed,
  onSelect,
  open,
}: {
  id: string;
  mine: boolean;
  text: string;
  failed?: boolean;
  onSelect?: () => void;
  /** Whether the actions for this message are showing. */
  open?: boolean;
}) {
  return (
    <div
      data-bubble={id}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("a") && !window.getSelection()?.toString()) onSelect?.();
      }}
      onAnimationEnd={() => fresh.delete(id)}
      className={cn(
        "max-w-[82%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-base leading-6 [overflow-wrap:anywhere]",
        mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-muted text-foreground",
        onSelect &&
          "cursor-pointer has-[>button:focus-visible]:outline-2 has-[>button:focus-visible]:outline-offset-2 has-[>button:focus-visible]:outline-primary",
        failed && "opacity-70",
        fresh.has(id) && "msg-enter",
      )}
    >
      <span className="sr-only">{mine ? "You: " : "Partner: "}</span>
      {linked(text)}
      {onSelect ? (
        // The keyboard and screen-reader way in; a tap anywhere on the bubble does the same.
        <button type="button" className="sr-only" aria-expanded={!!open}
          aria-label={`Actions for message: ${text.slice(0, 60)}`}
          onClick={(e) => {
            e.stopPropagation();
            onSelect();
          }} />
      ) : null}
    </div>
  );
}
