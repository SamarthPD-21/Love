"use client";

import { useState } from "react";
import { useUpdateTask, type Task } from "@/lib/study";
import { button, card, formatDay, heading, linkButton, meta } from "./styles";

const storageKey = (today: string) => `study-left:${today}`;

function readLeft(today: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(today)) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** Unfinished tasks from earlier days. "Leave" hides one on this device until tomorrow. */
export function CarryPrompt({ tasks, today }: { tasks: Task[]; today: string }) {
  const [left, setLeft] = useState(() => readLeft(today));
  const [moving, setMoving] = useState(false);
  const update = useUpdateTask();
  const waiting = tasks.filter((t) => !t.done && !left.includes(t._id));
  if (waiting.length === 0) return null;

  function leave(ids: string[]) {
    const next = [...left, ...ids];
    setLeft(next);
    try {
      localStorage.setItem(storageKey(today), JSON.stringify(next));
    } catch {
      // Storage can be unavailable; the choice then lasts for this visit only.
    }
  }

  async function move(list: Task[]) {
    setMoving(true);
    for (const task of list) {
      // A failure is already reported by the mutation; carry on with the rest.
      await update.mutateAsync({ id: task._id, patch: { date: "today" } }).catch(() => undefined);
    }
    setMoving(false);
  }

  return (
    <section aria-label="Unfinished from earlier" className={card}>
      <h2 className={heading}>Unfinished from earlier ({waiting.length})</h2>
      <ul className="mt-2">
        {waiting.map((task) => (
          <li key={task._id} className="flex flex-wrap items-center gap-x-2 border-t border-border py-2">
            <div className="min-w-[160px] flex-1">
              <p className="break-words text-[16px] text-foreground">{task.title}</p>
              <p className={meta}>{formatDay(task.date)}</p>
            </div>
            <div className="ml-auto flex gap-1">
              <button type="button" className={linkButton} disabled={moving} onClick={() => void move([task])}>
                Move<span className="sr-only"> {task.title} to today</span>
              </button>
              <button type="button" className={`${linkButton} text-muted-foreground!`} disabled={moving}
                onClick={() => leave([task._id])}>
                Leave<span className="sr-only"> {task.title}</span>
              </button>
            </div>
          </li>
        ))}
      </ul>
      {waiting.length > 1 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={button} disabled={moving} onClick={() => void move(waiting)}>
            Move all to today
          </button>
          <button type="button" className={button} disabled={moving} onClick={() => leave(waiting.map((t) => t._id))}>
            Leave all
          </button>
        </div>
      ) : null}
    </section>
  );
}
