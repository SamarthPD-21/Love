"use client";

import { useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { errorText, useGoalChange, type Deadline, type StudyGoals } from "@/lib/study";
import { ConfirmDelete } from "./ConfirmDelete";
import { Fields } from "@/components/ui/Fields";
import { checkbox, field, label, primaryButton } from "./styles";

export function DeadlineSheet({
  deadline, data, onClose, fallbackFocusId,
}: {
  deadline?: Deadline;
  data: StudyGoals;
  onClose: () => void;
  fallbackFocusId: string;
}) {
  const [was] = useState(() => ({
    title: deadline?.title ?? "", day: deadline?.day ?? "", who: deadline?.who ?? "",
    note: deadline?.note ?? "", isEstimate: deadline?.isEstimate ?? false,
  }));
  const [form, setForm] = useState(was);
  const save = useGoalChange();
  const remove = useGoalChange();
  const busy = save.isPending || remove.isPending;
  const failure = save.error ?? remove.error;
  const changed = (Object.keys(was) as (keyof typeof was)[]).filter((key) => form[key] !== was[key]);
  const set = (patch: Partial<typeof was>) => setForm((old) => ({ ...old, ...patch }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim() || !form.day || busy) return;
    if (deadline && changed.length === 0) return onClose();
    const value = { ...form, title: form.title.trim(), who: form.who || null };
    // Only changed fields are sent, so edits made elsewhere are not overwritten.
    const body = deadline ? Object.fromEntries(changed.map((key) => [key, value[key]])) : value;
    save.mutate(
      deadline
        ? { method: "patch", url: `/deadlines/${deadline._id}`, body }
        : { method: "post", url: "/deadlines", body },
      { onSuccess: onClose },
    );
  }

  return (
    <Sheet title={deadline ? "Edit deadline" : "New deadline"} onClose={onClose} fallbackFocusId={fallbackFocusId}>
      <form onSubmit={submit}>
        <Fields saving={busy} className="space-y-3">
        <div>
          <label className={label} htmlFor="deadline-title">What is due</label>
          <input id="deadline-title" type="text" className={field} value={form.title} maxLength={200} required
            onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <div>
            <label className={label} htmlFor="deadline-day">Day</label>
            <input id="deadline-day" type="date" className={field} value={form.day} required
              onChange={(e) => set({ day: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="deadline-who">For</label>
            <select id="deadline-who" className={field} value={form.who} onChange={(e) => set({ who: e.target.value })}>
              <option value="">Both of you</option>
              <option value={data.me._id}>{data.me.name}</option>
            </select>
          </div>
        </div>
        <label className="flex min-h-[44px] items-center gap-3 text-base">
          <input type="checkbox" className={checkbox} checked={form.isEstimate}
            onChange={(e) => set({ isEstimate: e.target.checked })} />
          The day is an estimate
        </label>
        <div>
          <label className={label} htmlFor="deadline-note">Note (optional)</label>
          <textarea id="deadline-note" className={`${field} py-2`} rows={2} maxLength={2000} value={form.note}
            onChange={(e) => set({ note: e.target.value })} />
        </div>
        {failure ? <p role="alert" className="text-sm text-destructive">{errorText(failure)}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {deadline ? (
            <ConfirmDelete what="deadline" busy={busy}
              onDelete={() => remove.mutate({ method: "delete", url: `/deadlines/${deadline._id}` }, { onSuccess: onClose })} />
          ) : null}
          <button type="submit" className={`${primaryButton} ml-auto`} disabled={busy || !form.title.trim() || !form.day}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </div>
        </Fields>
      </form>
    </Sheet>
  );
}
