"use client";

import { BusySpinner } from "@/components/ui/States";
import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { errorText, useGoalChange, type Goal, type Milestone, type Track } from "@/lib/study";
import { ConfirmDelete } from "./ConfirmDelete";
import { Fields } from "@/components/ui/Fields";
import { button, checkbox, field, label, linkButton, primaryButton, trackLabel } from "./styles";

/** The one-line "add a step" box, on the card and in the sheet. */
export function StepAdd({ goalId, goalTitle, id }: { goalId: string; goalTitle: string; id?: string }) {
  const [title, setTitle] = useState("");
  const add = useGoalChange();
  return (
    <form
      className="mt-1 flex gap-2"
      data-unsaved={!!title}
      onSubmit={(e) => {
        e.preventDefault();
        // Typing carries on from the field.
        e.currentTarget.querySelector("input")?.focus();
        const value = title.trim();
        if (!value || add.isPending) return;
        add.mutate(
          { method: "post", url: `/goals/${goalId}/milestones`, body: { title: value } },
          { onSuccess: () => setTitle((current) => (current.trim() === value ? "" : current)) },
        );
      }}
    >
      <input id={id} type="text" className={field} aria-label={`Add a step to ${goalTitle}`} placeholder="Add a step"
        maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      <button type="submit" className={button} disabled={!title.trim() || add.isPending}>
        {add.isPending && <BusySpinner label="Adding step" />} Add
      </button>
    </form>
  );
}

const NEW_STEP_ID = "goal-new-step";

function Steps({ goal }: { goal: Goal }) {
  const change = useGoalChange();
  const base = `/goals/${goal._id}/milestones`;

  function move(at: number, by: -1 | 1) {
    const ids = goal.milestones.map((s) => s._id);
    [ids[at], ids[at + by]] = [ids[at + by], ids[at]];
    change.mutate({ method: "put", url: `${base}/order`, body: { ids } });
  }

  return (
    <fieldset className="border-t border-border pt-2">
      <legend className={label}>Steps</legend>
      <ul className="space-y-2">
        {goal.milestones.map((step, i) => (
          <StepRow key={step._id} step={step} url={`${base}/${step._id}`}
            onUp={i > 0 ? () => move(i, -1) : undefined}
            onDown={i < goal.milestones.length - 1 ? () => move(i, 1) : undefined} />
        ))}
      </ul>
      <StepAdd id={NEW_STEP_ID} goalId={goal._id} goalTitle={goal.title} />
    </fieldset>
  );
}

function StepRow({ step, url, onUp, onDown }: { step: Milestone; url: string; onUp?: () => void; onDown?: () => void }) {
  // Null until something is typed, so a rename made elsewhere shows and is not undone. "was" is where editing began.
  const [edit, setEdit] = useState<{ title: string; was: string } | null>(null);
  const change = useGoalChange();
  const title = edit?.title ?? step.title;
  const changed = !!edit && title.trim() !== edit.was;
  const icon = `${linkButton} disabled:cursor-default`;
  return (
    <li>
      <form
        data-unsaved={changed}
        className="flex flex-wrap items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const value = title.trim();
          if (!value || !changed) return;
          change.mutate(
            { method: "patch", url, body: { title: value } },
            { onSuccess: () => setEdit((now) => (now && now.title.trim() !== value ? { ...now, was: value } : null)) },
          );
        }}
      >
        <input type="text" className={`${field} basis-full min-[480px]:basis-0 min-[480px]:flex-1`} aria-label={`Step ${step.title}`}
          maxLength={200} value={title}
          onChange={(e) => setEdit((now) => ({ title: e.target.value, was: now?.was ?? step.title }))} />
        {changed ? (
          <button type="submit" className={button} disabled={!title.trim() || change.isPending}>
            {change.isPending && <BusySpinner label="Saving step" />} Save step
          </button>
        ) : null}
        {/* aria-disabled, so focus stays when a step reaches an end. */}
        <button type="button" className={`${icon} ml-auto aria-disabled:opacity-40`} aria-disabled={!onUp} onClick={onUp}
          aria-label={`Move ${step.title} up`}>
          <ArrowUp aria-hidden="true" className="h-4 w-4" />
        </button>
        <button type="button" className={`${icon} aria-disabled:opacity-40`} aria-disabled={!onDown} onClick={onDown}
          aria-label={`Move ${step.title} down`}>
          <ArrowDown aria-hidden="true" className="h-4 w-4" />
        </button>
        <button type="button" className={`${icon} text-destructive!`} aria-label={`Delete step ${step.title}`}
          onClick={() => {
            // This row is about to go, so move focus somewhere that stays.
            document.getElementById(NEW_STEP_ID)?.focus();
            change.mutate({ method: "delete", url });
          }}>
          <Trash2 aria-hidden="true" className="h-4 w-4" />
        </button>
      </form>
    </li>
  );
}

export function GoalSheet({
  goal, tracks, onClose, fallbackFocusId,
}: {
  goal?: Goal;
  tracks: Track[];
  onClose: () => void;
  fallbackFocusId: string;
}) {
  // What the form started from, so steps changing underneath don't count as edits.
  const [was] = useState(() => ({
    title: goal?.title ?? "", description: goal?.description ?? "", trackId: goal?.trackId ?? "",
    targetDay: goal?.targetDay ?? "", done: goal?.done ?? false,
  }));
  const [form, setForm] = useState(was);
  const save = useGoalChange();
  const remove = useGoalChange();
  const busy = save.isPending || remove.isPending;
  const failure = save.error ?? remove.error;
  const changed = (Object.keys(was) as (keyof typeof was)[]).filter((key) => form[key] !== was[key]);
  const set = (patch: Partial<typeof was>) => setForm((old) => ({ ...old, ...patch }));
  const steps = useRef<HTMLDivElement>(null);
  const [blocked, setBlocked] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim() || busy) return;
    // Saving closes the sheet, which would lose a step still being typed.
    const unfinished = steps.current?.querySelector<HTMLInputElement>('[data-unsaved="true"] input');
    if (unfinished) {
      unfinished.focus();
      return setBlocked("A step is not saved yet. Press Add or Save step, or clear it, then save the goal.");
    }
    // Finishing also moves the goal's card away, with whatever is typed in its step box.
    const card = goal && form.done && !was.done ? document.getElementById(`goal-${goal._id}`)?.closest("li") : null;
    if (card?.querySelector('[data-unsaved="true"]')) {
      return setBlocked("A step typed on this goal's card is not added yet. Untick Finished to save, or close this and add or clear the step first.");
    }
    const value = { ...form, title: form.title.trim(), trackId: form.trackId || null, targetDay: form.targetDay || null };
    if (goal && changed.length === 0) return onClose();
    // Only changed fields are sent, so edits made elsewhere are not overwritten.
    const body = goal
      ? Object.fromEntries(changed.map((key) => [key, value[key]]))
      : { title: value.title, description: value.description, trackId: value.trackId, targetDay: value.targetDay };
    save.mutate(
      goal ? { method: "patch", url: `/goals/${goal._id}`, body } : { method: "post", url: "/goals", body },
      { onSuccess: onClose },
    );
  }

  return (
    <Sheet title={goal ? "Edit goal" : "New goal"} onClose={onClose} fallbackFocusId={fallbackFocusId}>
      <Fields saving={save.isPending}>
      <form id="goal-form" onSubmit={submit} data-unsaved={changed.length > 0} className="space-y-3">
        <div>
          <label className={label} htmlFor="goal-title">Goal</label>
          <input id="goal-title" type="text" className={field} value={form.title} maxLength={200} required
            onChange={(e) => set({ title: e.target.value })} />
        </div>
        <div>
          <label className={label} htmlFor="goal-about">Notes (optional)</label>
          <textarea id="goal-about" className={`${field} py-2`} rows={2} maxLength={2000} value={form.description}
            onChange={(e) => set({ description: e.target.value })} />
        </div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <div>
            <label className={label} htmlFor="goal-day">Target day (optional)</label>
            <input id="goal-day" type="date" className={field} value={form.targetDay}
              onChange={(e) => set({ targetDay: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="goal-track">Track</label>
            <select id="goal-track" className={field} value={form.trackId} onChange={(e) => set({ trackId: e.target.value })}>
              <option value="">No track</option>
              {tracks.map((t) => (
                <option key={t._id} value={t._id}>{trackLabel(t)}</option>
              ))}
            </select>
          </div>
        </div>
        {goal ? (
          <label className="flex min-h-[44px] items-center gap-3 text-base">
            <input type="checkbox" className={checkbox} checked={form.done} onChange={(e) => set({ done: e.target.checked })} />
            Finished
          </label>
        ) : null}
      </form>
      {goal ? (
        <div ref={steps} className="mt-3" onInput={() => setBlocked(null)} onSubmit={() => setBlocked(null)}>
          <Steps goal={goal} />
        </div>
      ) : null}
      {blocked ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {blocked}
        </p>
      ) : null}
      {failure ? <p role="alert" className="mt-2 text-sm text-destructive">{errorText(failure)}</p> : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {goal ? (
          <ConfirmDelete what="goal" busy={busy}
            onDelete={() => remove.mutate({ method: "delete", url: `/goals/${goal._id}` }, { onSuccess: onClose })} />
        ) : null}
        <button type="submit" form="goal-form" className={`${primaryButton} ml-auto`} disabled={busy || !form.title.trim()}>
          {save.isPending ? "Saving…" : "Save"}
        </button>
      </div>
      </Fields>
    </Sheet>
  );
}
