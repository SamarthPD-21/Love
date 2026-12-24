import { useLayoutEffect, useRef } from "react";
import { Send } from "lucide-react";
import { MAX_MESSAGE, QUICK_CHEERS, sendMessage } from "@/lib/chat";
import { useChatStore } from "@/stores/useChatStore";

export const chip =
  "h-[44px] shrink-0 whitespace-nowrap rounded-full border border-border bg-card px-4 text-sm font-semibold text-foreground";

export function Composer() {
  const draft = useChatStore((s) => s.draft);
  const ref = useRef<HTMLTextAreaElement>(null);
  const setDraft = (value: string) => useChatStore.setState({ draft: value });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 2, 132)}px`;
  }, [draft]);

  const send = () => {
    if (!draft.trim()) return;
    void sendMessage(draft);
    setDraft("");
    ref.current?.focus();
  };

  return (
    <div className="shrink-0 space-y-2 border-t border-border p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:pb-2">
      {!draft && (
        <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Quick cheers">
          {QUICK_CHEERS.map((cheer) => (
            <button key={cheer} type="button" className={chip} onClick={() => void sendMessage(cheer)}>
              {cheer}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label htmlFor="chat-message" className="sr-only">
          Message
        </label>
        <textarea
          id="chat-message"
          ref={ref}
          rows={1}
          value={draft}
          maxLength={MAX_MESSAGE}
          placeholder="Write a message"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // With a mouse and keyboard Enter sends; on a touch screen it starts a new line.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
            e.preventDefault();
            send();
          }}
          className="min-h-[44px] min-w-0 flex-1 resize-none rounded-2xl border border-border bg-card px-3.5 py-2.5 text-base leading-6 text-foreground"
        />
        <button
          type="submit"
          aria-label="Send"
          disabled={!draft.trim()}
          // Keeps the keyboard open on a phone.
          onPointerDown={(e) => e.preventDefault()}
          className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"
        >
          <Send aria-hidden="true" className="h-5 w-5" />
        </button>
      </form>
    </div>
  );
}
