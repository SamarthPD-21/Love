import { BusySpinner } from "@/components/ui/States";
import { useState } from "react";
import { button } from "./styles";

export function ConfirmDelete({ what, busy, onDelete }: { what: string; busy: boolean; onDelete: () => void }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" className={`${button} text-destructive!`} onClick={() => setConfirming(true)}>
        Delete {what}
      </button>
    );
  }
  return (
    <div role="group" aria-label="Confirm delete" className="flex flex-wrap items-center gap-2">
      <span className="text-sm">Delete this {what}?</span>
      <button type="button" className={`${button} text-destructive!`} disabled={busy} onClick={onDelete}>
        {busy && <BusySpinner label="Deleting" />} Yes, delete
      </button>
      <button type="button" className={button} autoFocus onClick={() => setConfirming(false)}>
        Keep it
      </button>
    </div>
  );
}
