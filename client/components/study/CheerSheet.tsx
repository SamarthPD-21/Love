import { useState } from "react";
import { chip } from "@/components/chat/Composer";
import { Sheet } from "@/components/ui/Sheet";
import { QUICK_CHEERS, sendMessage } from "@/lib/chat";
import { useToastStore } from "@/stores/useToastStore";
import { field, label, primaryButton } from "./styles";

/** A cheer from Study. It lands in the chat. */
export function CheerSheet({ name, onClose }: { name: string; onClose: () => void }) {
  const [text, setText] = useState("");
  const showToast = useToastStore((s) => s.showToast);
  const send = (cheer: string, close = true) => {
    // A quick cheer leaves the sheet up while something of your own is half written.
    if (close) onClose();
    void sendMessage(cheer).then((sent) =>
      showToast(sent ? "Cheer sent" : "Cheer not sent. It's waiting in Chat.", sent ? "success" : "error"),
    );
  };
  return (
    <Sheet title={`Cheer ${name} on`} onClose={onClose}>
      <div className="flex flex-wrap gap-2">
        {QUICK_CHEERS.map((cheer) => (
          <button key={cheer} type="button" className={chip} onClick={() => send(cheer, !text.trim())}>
            {cheer}
          </button>
        ))}
      </div>
      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) send(text);
        }}
      >
        <label htmlFor="cheer-text" className={label}>
          Or in your own words
        </label>
        <div className="flex gap-2">
          <input id="cheer-text" className={field} value={text} maxLength={200} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className={primaryButton} disabled={!text.trim()}>
            Send
          </button>
        </div>
      </form>
    </Sheet>
  );
}
