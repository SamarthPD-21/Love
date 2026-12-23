"use client";

import { useState } from "react";
import { errorText, useSaveHandle, useSaveTarget, type Platform, type PracticePerson } from "@/lib/study";
import { Sheet } from "./Sheet";
import { field, label, meta, platformName, primaryButton } from "./styles";

const PLATFORMS: Platform[] = ["leetcode", "codeforces", "codechef"];

export function PracticeSettingsSheet({ me, onClose }: { me: PracticePerson; onClose: () => void }) {
  const [initial] = useState(() => {
    const of = (p: Platform) => me.handles.find((h) => h.platform === p)?.handle ?? "";
    return { leetcode: of("leetcode"), codeforces: of("codeforces"), codechef: of("codechef") };
  });
  const [handles, setHandles] = useState<Record<Platform, string>>(initial);
  const [target, setTarget] = useState(String(me.target));
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const saveHandle = useSaveHandle();
  const saveTarget = useSaveTarget();
  const failure = saveHandle.error ?? saveTarget.error;

  const changed = PLATFORMS.filter((p) => handles[p].trim() !== initial[p]);
  const replaced = changed.filter((p) => initial[p] !== "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    // Changing or removing a handle throws away its history, so ask first.
    if (replaced.length > 0 && !confirming) {
      setConfirming(true);
      return;
    }
    saveHandle.reset();
    saveTarget.reset();
    setBusy(true);
    try {
      for (const platform of changed) {
        await saveHandle.mutateAsync({ platform, handle: handles[platform].trim() });
      }
      if (Number(target) !== me.target) await saveTarget.mutateAsync(Number(target));
      onClose();
    } catch {
      // The error is shown below and the sheet stays open with what was typed.
      setBusy(false);
    }
  }

  return (
    <Sheet title="Handles and target" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <div>
          <label className={label} htmlFor="daily-target">Daily target (1 to 20)</label>
          <input id="daily-target" type="number" min={1} max={20} step={1} required className={field}
            value={target} onChange={(e) => setTarget(e.target.value)} />
        </div>
        {PLATFORMS.map((p) => (
          <div key={p}>
            <label className={label} htmlFor={`handle-${p}`}>{platformName[p]} handle</label>
            <input id={`handle-${p}`} type="text" className={field} value={handles[p]} maxLength={40}
              autoCapitalize="none" autoCorrect="off" spellCheck={false}
              onChange={(e) => {
                setConfirming(false);
                setHandles((h) => ({ ...h, [p]: e.target.value }));
              }} />
          </div>
        ))}
        <p className={meta}>Leave a handle empty to disconnect it.</p>
        {confirming && replaced.length > 0 ? (
          <p role="alert" className="text-[14px] text-destructive">
            This deletes the synced history for {replaced.map((p) => platformName[p]).join(" and ")}. It
            can&apos;t be undone.
          </p>
        ) : null}
        {failure ? <p role="alert" className="text-[14px] text-destructive">{errorText(failure)}</p> : null}
        <div className="flex justify-end">
          <button type="submit" className={primaryButton} disabled={busy}>
            {busy ? "Saving…" : confirming && replaced.length > 0 ? "Delete history and save" : "Save"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
