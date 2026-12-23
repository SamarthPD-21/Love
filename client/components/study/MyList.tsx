"use client";

import { useState } from "react";
import { doneTasks, openTasks, useCreateTask, useToggleDone, type StudyToday, type Task } from "@/lib/study";
import { CarryPrompt } from "./CarryPrompt";
import { TaskEditSheet } from "./TaskEditSheet";
import { TaskRow } from "./TaskRow";
import { TracksSheet } from "./TracksSheet";
import { card, field, heading, linkButton, meta, person, primaryButton } from "./styles";

const ADD_ID = "study-new-task";

function QuickAdd() {
  const [title, setTitle] = useState("");
  const create = useCreateTask();
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const value = title.trim();
        if (!value || create.isPending) return;
        // No date is sent: the server files it under its own today.
        create.mutate(
          { title: value },
          { onSuccess: () => setTitle((current) => (current.trim() === value ? "" : current)) },
        );
      }}
    >
      <label className="sr-only" htmlFor={ADD_ID}>Add a task</label>
      <input id={ADD_ID} type="text" className={field} placeholder="Add a task" maxLength={200}
        value={title} onChange={(e) => setTitle(e.target.value)} />
      <button type="submit" className={primaryButton} disabled={!title.trim() || create.isPending}>
        Add
      </button>
    </form>
  );
}

export function MyList({ day, name }: { day: StudyToday; name: string }) {
  const [editing, setEditing] = useState<Task | null>(null);
  const [tracksOpen, setTracksOpen] = useState(false);
  const toggle = useToggleDone();
  const { tasks, tracks, carry } = day.me;
  const open = openTasks(tasks);
  const done = doneTasks(tasks);

  const rows = (list: Task[]) => (
    <ul>
      {list.map((task) => (
        <TaskRow key={task._id} task={task} tracks={tracks} today={day.today} onToggle={toggle.mutate}
          onOpen={setEditing} />
      ))}
    </ul>
  );

  return (
    <div className="min-w-0 space-y-3">
      <CarryPrompt key={day.today} tasks={carry} today={day.today} />
      <section aria-labelledby="my-tasks" className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 id="my-tasks" className={`${heading} break-words`}>
              <span className={person.me.text}>{name}</span>
            </h2>
            <p className={meta}>
              {done.length} of {tasks.length} done
            </p>
          </div>
          <button type="button" className={linkButton} onClick={() => setTracksOpen(true)}>
            Tracks
          </button>
        </div>
        <QuickAdd />
        {open.length > 0 ? (
          rows(open)
        ) : (
          <p className="py-2 text-[16px] text-muted-foreground">
            {tasks.length === 0 ? "Nothing planned yet. Start with one small task." : "All done for today."}
          </p>
        )}
        {done.length > 0 ? (
          <details>
            <summary className="flex min-h-[44px] cursor-pointer items-center text-[14px] font-semibold text-muted-foreground">
              Done ({done.length})
            </summary>
            {rows(done)}
          </details>
        ) : null}
      </section>
      {editing ? (
        <TaskEditSheet key={editing._id} task={editing} tracks={tracks} today={day.today}
          fallbackFocusId={ADD_ID} onClose={() => setEditing(null)} />
      ) : null}
      {tracksOpen ? <TracksSheet tracks={tracks} onClose={() => setTracksOpen(false)} /> : null}
    </div>
  );
}
