"use client";

import { useState } from "react";
import {
  errorText,
  useDeleteTask,
  useUpdateTask,
  type Priority,
  type Task,
  type TaskInput,
  type Track,
} from "@/lib/study";
import { Sheet } from "@/components/ui/Sheet";
import { button, checkbox, field, label, primaryButton, trackLabel } from "./styles";

export function TaskEditSheet({
  task,
  tracks,
  today,
  onClose,
  fallbackFocusId,
}: {
  task: Task;
  tracks: Track[];
  today: string;
  onClose: () => void;
  fallbackFocusId: string;
}) {
  const [title, setTitle] = useState(task.title);
  const [date, setDate] = useState(task.date);
  const [minutes, setMinutes] = useState(String(task.estMinutes));
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [trackId, setTrackId] = useState(task.trackId ?? "");
  const [pinned, setPinned] = useState(task.pinned);
  const [confirming, setConfirming] = useState(false);
  const update = useUpdateTask();
  const remove = useDeleteTask();
  const busy = update.isPending || remove.isPending;
  const failure = update.error ?? remove.error;
  // A finished task can't be moved to a later day.
  const tooLate = task.done && date > today && date !== task.date;
  // Earlier days are not shown anywhere, so a task can only keep one, not move to one.
  const tooEarly = date < today && date !== task.date;

  function save(e: React.FormEvent) {
    e.preventDefault();
    const name = title.trim();
    if (!name || !date || busy || tooLate || tooEarly) return;
    const estMinutes = Math.min(1440, Math.max(1, Math.round(Number(minutes)) || task.estMinutes));
    const nextTrack = trackId || null;
    // Only changed fields are sent, so edits made elsewhere are not overwritten.
    const patch: Partial<TaskInput> = {
      ...(name !== task.title && { title: name }),
      ...(date !== task.date && { date }),
      ...(estMinutes !== task.estMinutes && { estMinutes }),
      ...(priority !== task.priority && { priority }),
      ...(nextTrack !== task.trackId && { trackId: nextTrack }),
      ...(!task.done && pinned !== task.pinned && { pinned }),
    };
    if (Object.keys(patch).length === 0) onClose();
    else update.mutate({ id: task._id, patch }, { onSuccess: onClose });
  }

  return (
    <Sheet title="Edit task" onClose={onClose} fallbackFocusId={fallbackFocusId}>
      {/* The browser's own check would refuse an unchanged earlier date, which is below min. */}
      <form onSubmit={save} noValidate className="space-y-3">
        <div>
          <label className={label} htmlFor="edit-title">Title</label>
          <input id="edit-title" type="text" className={field} value={title} maxLength={200} required
            onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <div>
            <label className={label} htmlFor="edit-date">Date</label>
            <input id="edit-date" type="date" className={field} value={date} required
              min={today} max={task.done ? today : undefined} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="edit-minutes">Minutes</label>
            <input id="edit-minutes" type="number" min={1} max={1440} step={1} className={field} value={minutes}
              onChange={(e) => setMinutes(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="edit-priority">Priority</label>
            <select id="edit-priority" className={field} value={priority}
              onChange={(e) => setPriority(Number(e.target.value) as Priority)}>
              <option value={1}>High</option>
              <option value={2}>Normal</option>
              <option value={3}>Low</option>
            </select>
          </div>
          <div>
            <label className={label} htmlFor="edit-track">Track</label>
            <select id="edit-track" className={field} value={trackId} onChange={(e) => setTrackId(e.target.value)}>
              <option value="">No track</option>
              {tracks.map((t) => (
                <option key={t._id} value={t._id}>{trackLabel(t)}</option>
              ))}
            </select>
          </div>
        </div>
        {task.done ? null : (
          <label className="flex min-h-[44px] items-center gap-3 text-[16px]">
            <input type="checkbox" className={checkbox} checked={pinned}
              onChange={(e) => setPinned(e.target.checked)} />
            Pin to the top
          </label>
        )}
        {tooLate ? (
          <p role="alert" className="text-[14px] text-destructive">
            A finished task can&apos;t move to a later day. Mark it as not done first.
          </p>
        ) : null}
        {tooEarly ? (
          <p role="alert" className="text-[14px] text-destructive">Pick today or a later day.</p>
        ) : null}
        {failure ? <p role="alert" className="text-[14px] text-destructive">{errorText(failure)}</p> : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {confirming ? (
            <div role="group" aria-label="Confirm delete" className="flex flex-wrap items-center gap-2">
              <span className="text-[14px]">Delete this task?</span>
              <button type="button" className={`${button} text-destructive!`} disabled={busy}
                onClick={() => remove.mutate(task._id, { onSuccess: onClose })}>
                Yes, delete
              </button>
              <button type="button" className={button} autoFocus onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </div>
          ) : (
            <button type="button" className={`${button} text-destructive!`} onClick={() => setConfirming(true)}>
              Delete
            </button>
          )}
          <button type="submit" className={`${primaryButton} ml-auto`} disabled={busy || !date || tooLate || tooEarly || !title.trim()}>
            {update.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
