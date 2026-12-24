"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { errorText, useSaveHandle, useSaveTarget, type Platform, type PracticePerson, type StudyPractice } from "@/lib/study";
import { Sheet } from "@/components/ui/Sheet";
import { Fields } from "@/components/ui/Fields";
import { field, label, meta, platformName, primaryButton } from "./styles";

const PLATFORMS: Platform[] = ["leetcode", "codeforces", "codechef"];

function handlesOf(me: PracticePerson): Record<Platform, string> {
  const of = (p: Platform) => me.handles.find((h) => h.platform === p)?.handle ?? "";
  return { leetcode: of("leetcode"), codeforces: of("codeforces"), codechef: of("codechef") };
}

export function PracticeSettingsSheet({ me, onClose }: { me: PracticePerson; onClose: () => void }) {
  // The handles the form is working from; a save is refused if they have changed since.
  const [initial, setInitial] = useState(() => handlesOf(me));
  const client = useQueryClient();
  const [handles, setHandles] = useState<Record<Platform, string>>(initial);
  // What the target was on opening: a newer one set elsewhere is only replaced if it was changed here.
  const [initialTarget] = useState(me.target);
  const [target, setTarget] = useState(String(initialTarget));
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
    saveHandle.reset();
    saveTarget.reset();
    // Changing or removing a handle throws away its history, so ask first.
    if (replaced.length > 0 && !confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    let saving: Platform | null = null;
    try {
      for (const platform of changed) {
        saving = platform;
        await saveHandle.mutateAsync({ platform, handle: handles[platform].trim(), expected: initial[platform] });
      }
      saving = null;
      if (Number(target) !== initialTarget) await saveTarget.mutateAsync(Number(target));
      onClose();
    } catch {
      // The error is shown below and the sheet stays open. The handles have been fetched
      // again, so show the current ones where nothing else was typed or the save failed.
      const latest = client.getQueryData<StudyPractice>(["study", "practice"]);
      if (latest) {
        const current = handlesOf(latest.me);
        // Only a box that now shows the stored handle takes it as its starting point.
        const fresh = PLATFORMS.filter(
          (p) => p === saving || handles[p].trim() === initial[p] || handles[p].trim() === current[p],
        );
        const only = (from: Record<Platform, string>) => ({ ...from, ...Object.fromEntries(fresh.map((p) => [p, current[p]])) });
        setHandles(only(handles));
        setInitial(only(initial));
      }
      setConfirming(false);
      setBusy(false);
    }
  }

  return (
    <Sheet title="Accounts and daily goal" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <Fields saving={busy} className="space-y-3">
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
          <p role="alert" className="text-sm text-destructive">
            This deletes the synced history for {replaced.map((p) => platformName[p]).join(" and ")}. It
            can&apos;t be undone.
          </p>
        ) : null}
        {failure ? <p role="alert" className="text-sm text-destructive">{errorText(failure)}</p> : null}
        <div className="flex justify-end">
          <button type="submit" className={primaryButton} disabled={busy}>
            {busy ? "Saving…" : confirming && replaced.length > 0 ? "Delete history and save" : "Save"}
          </button>
        </div>
        </Fields>
      </form>
    </Sheet>
  );
}
