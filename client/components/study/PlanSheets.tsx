"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import {
  errorText, useWeekChange, type Block, type BlockKind, type ClassSlot, type StudyWeek,
} from "@/lib/study";
import { ConfirmDelete } from "./ConfirmDelete";
import { Fields } from "@/components/ui/Fields";
import { checkbox, field, label, meta, primaryButton, trackLabel } from "./styles";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const KINDS: [BlockKind, string][] = [["focus", "Focus"], ["dsa", "DSA"], ["class", "Class"], ["other", "Other"]];
const pair = "grid grid-cols-1 gap-3 min-[420px]:grid-cols-2";

/** Saving, deleting and the form's values; only changed fields are sent. */
function usePlanForm<T extends Record<string, string | number | boolean>>(
  url: string, id: string | undefined, initial: () => T, onClose: () => void,
) {
  const [was] = useState(initial);
  const [form, setForm] = useState(was);
  const save = useWeekChange();
  const remove = useWeekChange();
  const set = (patch: Partial<T>) => setForm((old) => ({ ...old, ...patch }));
  function submit(body: (value: Record<string, unknown>) => object = (value) => value) {
    if (save.isPending || remove.isPending) return;
    const keys = Object.keys(form).filter((key) => !id || form[key] !== was[key]);
    if (keys.length === 0) return onClose();
    const sent = body(Object.fromEntries(keys.map((key) => [key, form[key]])));
    save.mutate(
      id ? { method: "patch", url: `${url}/${id}`, body: sent } : { method: "post", url, body: sent },
      { onSuccess: onClose },
    );
  }
  return {
    form, set, submit,
    busy: save.isPending || remove.isPending,
    saving: save.isPending,
    failure: save.error ?? remove.error,
    remove: () => remove.mutate({ method: "delete", url: `${url}/${id}` }, { onSuccess: onClose }),
  };
}

function Times({ form, set }: { form: { start: string; end: string }; set: (p: { start?: string; end?: string }) => void }) {
  return (
    <>
      <div className={pair}>
        <div>
          <label className={label} htmlFor="plan-start">Starts</label>
          <input id="plan-start" type="time" className={field} value={form.start} required
            onChange={(e) => set({ start: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="plan-end">Ends</label>
          <input id="plan-end" type="time" className={field} value={form.end} required
            onChange={(e) => set({ end: e.target.value })} />
        </div>
      </div>
      {form.start && form.end && form.end <= form.start ? (
        <p role="alert" className="text-sm text-destructive">The end must be after the start.</p>
      ) : null}
    </>
  );
}

function Footer({ what, editing, ready, plan }: {
  what: string; editing: boolean; ready: boolean;
  plan: { busy: boolean; saving: boolean; failure: unknown; remove: () => void };
}) {
  return (
    <>
      {plan.failure ? <p role="alert" className="text-sm text-destructive">{errorText(plan.failure)}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {editing ? <ConfirmDelete what={what} busy={plan.busy} onDelete={plan.remove} /> : null}
        <button type="submit" className={`${primaryButton} ml-auto`} disabled={plan.busy || !ready}>
          {plan.saving ? "Saving…" : "Save"}
        </button>
      </div>
    </>
  );
}

const timed = (f: { title: string; start: string; end: string }) =>
  Boolean(f.title.trim() && f.start && f.end && f.end > f.start);

export function ClassSheet({ slot, weekday, data, onClose }: {
  slot?: ClassSlot; weekday: number; data: StudyWeek; onClose: () => void;
}) {
  const plan = usePlanForm("/classes", slot?._id, () => ({
    title: slot?.title ?? "", weekday: slot?.weekday ?? weekday, start: slot?.start ?? "09:00",
    end: slot?.end ?? "10:00", place: slot?.place ?? "", who: slot ? (slot.who ?? "") : data.me._id,
    note: slot?.note ?? "",
  }), onClose);
  const { form, set } = plan;
  return (
    <Sheet title={slot ? "Edit class" : "Add class"} onClose={onClose}>
      <form noValidate onSubmit={(e) => {
        e.preventDefault();
        if (timed(form)) plan.submit((v) => ("who" in v ? { ...v, who: v.who || null } : v));
      }}>
        <Fields saving={plan.busy} className="space-y-3">
        <p className={meta}>Repeats every week.{slot ? " Changes apply to the whole series." : ""}</p>
        <div>
          <label className={label} htmlFor="class-title">Class</label>
          <input id="class-title" type="text" className={field} value={form.title} maxLength={200} required
            onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className={pair}>
          <div>
            <label className={label} htmlFor="class-weekday">Weekday</label>
            <select id="class-weekday" className={field} value={form.weekday}
              onChange={(e) => set({ weekday: Number(e.target.value) })}>
              {WEEKDAYS.map((day, i) => <option key={day} value={i + 1}>{day}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="class-who">For</label>
            <select id="class-who" className={field} value={form.who} onChange={(e) => set({ who: e.target.value })}>
              <option value={data.me._id}>{data.me.name}</option>
              <option value="">Both of you</option>
            </select>
          </div>
        </div>
        <Times form={form} set={set} />
        <div>
          <label className={label} htmlFor="class-place">Place (optional)</label>
          <input id="class-place" type="text" className={field} value={form.place} maxLength={200}
            onChange={(e) => set({ place: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="class-note">Note (optional)</label>
          <textarea id="class-note" rows={2} maxLength={2000} className={`${field} py-2`} value={form.note}
            onChange={(e) => set({ note: e.target.value })} />
        </div>
        <Footer what="class" editing={!!slot} ready={timed(form)} plan={plan} />
        </Fields>
      </form>
    </Sheet>
  );
}

export function BlockSheet({ block, date, data, onClose }: {
  block?: Block; date: string; data: StudyWeek; onClose: () => void;
}) {
  const plan = usePlanForm("/blocks", block?._id, () => ({
    title: block?.title ?? "", date: block?.date ?? date, start: block?.start ?? "18:00",
    end: block?.end ?? "19:00", kind: block?.kind ?? "focus", trackId: block?.trackId ?? "",
    ...(block && { done: block.done }),
  }), onClose);
  const { form, set } = plan;
  const ready = timed(form) && !!form.date;
  const later = form.date > data.today;
  return (
    <Sheet title={block ? "Edit block" : "Add block"} onClose={onClose}>
      <form noValidate onSubmit={(e) => {
        e.preventDefault();
        if (ready) plan.submit((v) => ("trackId" in v ? { ...v, trackId: v.trackId || null } : v));
      }}>
        <Fields saving={plan.busy} className="space-y-3">
        <div>
          <label className={label} htmlFor="block-title">What you will do</label>
          <input id="block-title" type="text" className={field} value={form.title} maxLength={200} required
            onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="block-date">Day</label>
          <input id="block-date" type="date" className={field} value={form.date} required
            onChange={(e) => set({ date: e.target.value })} />
        </div>
        <Times form={form} set={set} />
        <div className={pair}>
          <div>
            <label className={label} htmlFor="block-kind">Kind</label>
            <select id="block-kind" className={field} value={form.kind}
              onChange={(e) => set({ kind: e.target.value as BlockKind })}>
              {KINDS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="block-track">Track</label>
            <select id="block-track" className={field} value={form.trackId}
              onChange={(e) => set({ trackId: e.target.value })}>
              <option value="">No track</option>
              {data.tracks.filter((t) => t.userId === data.me._id).map((t) => (
                <option key={t._id} value={t._id}>{trackLabel(t)}</option>
              ))}
            </select>
          </div>
        </div>
        {block ? (
          <label className="flex min-h-[44px] items-center gap-3 text-base">
            <input type="checkbox" className={checkbox} checked={!!form.done && !later} disabled={later}
              onChange={(e) => set({ done: e.target.checked })} />
            Done
          </label>
        ) : null}
        <Footer what="block" editing={!!block} ready={ready} plan={plan} />
        </Fields>
      </form>
    </Sheet>
  );
}
