"use client";

import { useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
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
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const value = title.trim();
        // The Add button disables itself while sending, so typing carries on from the field.
        input.current?.focus();
        if (!value || create.isPending) return;
        // No date is sent: the server files it under its own today.
        create.mutate(
          { title: value },
          { onSuccess: () => setTitle((current) => (current.trim() === value ? "" : current)) },
        );
      }}
    >
      <label className="sr-only" htmlFor={ADD_ID}>Add a task</label>
      <input ref={input} id={ADD_ID} type="text" className={field} placeholder="Add a task" maxLength={200}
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
  const client = useQueryClient();
  // Counts the times the last open task was finished here; loading a finished day is not one.
  const [finishes, setFinishes] = useState(0);
  const allDone = tasks.length > 0 && open.length === 0;

  function onToggle(task: Task) {
    // Keep keyboard focus in the list when this row is about to leave it.
    const box = document.activeElement;
    if (box instanceof HTMLInputElement && box.hasAttribute("data-task-check")) {
      const boxes = [...(box.closest("ul")?.querySelectorAll<HTMLInputElement>("[data-task-check]:enabled") ?? [])];
      const at = boxes.indexOf(box);
      const next = boxes[at + 1] ?? boxes[at - 1];
      if (next) next.focus();
      else document.getElementById("my-tasks")?.focus();
    }
    toggle.mutate(task, {
      onSuccess: () => {
        const now = client.getQueryData<StudyToday>(["study", "today"])?.me.tasks ?? [];
        if (!task.done && now.length > 0 && now.every((t) => t.done)) setFinishes((n) => n + 1);
      },
    });
  }

  const rows = (list: Task[]) => (
    <ul>
      <AnimatePresence initial={false} custom={tasks}>
        {list.map((task) => (
          <TaskRow key={task._id} task={task} tracks={tracks} today={day.today} onToggle={onToggle}
            onOpen={setEditing} />
        ))}
      </AnimatePresence>
    </ul>
  );

  return (
    <div className="min-w-0 space-y-3">
      <CarryPrompt key={day.today} tasks={carry} today={day.today} />
      <section aria-labelledby="my-tasks" className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 id="my-tasks" tabIndex={-1} className={`${heading} break-words`}>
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
        {rows(open)}
        <div role="status" className="empty:hidden">
          {open.length > 0 ? null : allDone ? (
            <p className="flex items-center gap-3 py-2 text-[16px] text-foreground">
              <span key={finishes} className={`relative flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 ${finishes ? "done-pop" : ""}`}>
                <Check aria-hidden="true" className="h-4 w-4 text-primary" />
                {finishes > 0 &&
                  [["-12px", "-12px"], ["12px", "-10px"], ["2px", "14px"]].map(([x, y]) => (
                    <span key={x} aria-hidden="true" className="spark" style={{ "--x": x, "--y": y } as React.CSSProperties} />
                  ))}
              </span>
              All done for today
            </p>
          ) : (
            <p className="py-2 text-[16px] text-muted-foreground">Nothing planned yet. Start with one small task.</p>
          )}
        </div>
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
