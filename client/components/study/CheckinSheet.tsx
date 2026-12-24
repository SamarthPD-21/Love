"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { errorText, useSaveCheckin, type Checkin } from "@/lib/study";
import { Fields } from "@/components/ui/Fields";
import { button, field, label, meta, primaryButton } from "./styles";

const SCALES = [
  { key: "energy", title: "Energy", words: ["Drained", "Low", "Okay", "Good", "Full"] },
  { key: "mood", title: "Mood", words: ["Rough", "Low", "Okay", "Good", "Great"] },
] as const;
const NOTES = [
  { key: "wins", title: "What went well" },
  { key: "blockers", title: "What got in the way" },
  { key: "tomorrow", title: "For tomorrow" },
] as const;

const fieldsOf = (c: Checkin | null) => ({
  energy: c?.energy ?? null,
  mood: c?.mood ?? null,
  hours: c?.hours?.toString() ?? "",
  wins: c?.wins ?? "",
  blockers: c?.blockers ?? "",
  tomorrow: c?.tomorrow ?? "",
});

export function CheckinSheet({
  date, title, checkin, doneMinutes, focusMinutes, partner, onClose,
}: {
  date: string;
  title: string;
  checkin: Checkin | null;
  /** Hours offered: focus time when there is any, else the time of finished tasks. */
  doneMinutes: number;
  focusMinutes: number;
  partner: string | null;
  onClose: () => void;
}) {
  const [was] = useState(() => fieldsOf(checkin));
  const [form, setForm] = useState(was);
  const save = useSaveCheckin(date);
  const set = (patch: Partial<typeof was>) => setForm((old) => ({ ...old, ...patch }));
  // The field reads as empty when what is in it is not a number: that is not a request to clear it.
  const [junk, setJunk] = useState(false);
  // Only what changed here is sent, so words saved from another device survive.
  const changed = (Object.keys(was) as (keyof typeof was)[]).filter((key) => form[key] !== was[key]);
  const hours = form.hours === "" ? null : Number(form.hours);
  const badHours = junk || (hours !== null && !(hours >= 0 && hours <= 24));
  const suggestion = Math.min(24, Math.round(((focusMinutes || doneMinutes) / 60) * 4) / 4);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (save.isPending || badHours) return;
    if (changed.length === 0) return onClose();
    const body = Object.fromEntries(changed.map((key) => [key, key === "hours" ? hours : form[key]]));
    save.mutate(body, { onSuccess: onClose });
  }

  return (
    <Sheet title={title} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Fields saving={save.isPending} className="space-y-4">
        <p className={meta}>
          {partner ? `Only you can see this. ${partner} sees that you checked in.` : "Only you can see this."}
        </p>
        {SCALES.map((scale) => (
          <fieldset key={scale.key}>
            <legend className={label}>{scale.title}</legend>
            <div className="grid grid-cols-5 gap-1">
              {scale.words.map((word, i) => (
                <label key={word}
                  className="flex min-h-[56px] min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-border px-0.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:checked]:font-bold">
                  <input type="radio" name={scale.key} className="h-4 w-4 accent-[var(--primary)]"
                    checked={form[scale.key] === i + 1} onChange={() => set({ [scale.key]: i + 1 })} />
                  {word}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <div>
          <label className={label} htmlFor="checkin-hours">Study hours</label>
          <div className="flex flex-wrap items-center gap-2">
            <input id="checkin-hours" type="number" inputMode="decimal" min={0} max={24} step="any"
              className={`${field} w-28!`} value={form.hours} aria-invalid={badHours}
              onChange={(e) => { setJunk(e.target.validity.badInput); set({ hours: e.target.value }); }} />
            {suggestion > 0 && form.hours !== String(suggestion) ? (
              <button type="button" className={button} onClick={() => { setJunk(false); set({ hours: String(suggestion) }); }}>
                Use {suggestion} h from {focusMinutes ? "focus time" : "finished tasks"}
              </button>
            ) : null}
          </div>
          {badHours ? <p role="alert" className="text-sm text-destructive">Between 0 and 24.</p> : null}
        </div>
        {NOTES.map((note) => (
          <div key={note.key}>
            <label className={label} htmlFor={`checkin-${note.key}`}>{note.title}</label>
            <textarea id={`checkin-${note.key}`} rows={2} maxLength={2000} className={`${field} py-2`}
              value={form[note.key]} onChange={(e) => set({ [note.key]: e.target.value })} />
          </div>
        ))}
        {save.error ? (
          <p role="alert" className="text-sm text-destructive">
            {errorText(save.error, "Couldn't save your check-in.")} What you typed is still here.
          </p>
        ) : null}
        <div className="flex justify-end">
          <button type="submit" className={primaryButton}
            disabled={save.isPending || badHours || (!checkin && changed.length === 0)}>
            {save.isPending ? "Saving…" : "Save check-in"}
          </button>
        </div>
        </Fields>
      </form>
    </Sheet>
  );
}
