"use client";

import { AsyncButton } from "@/components/ui/States";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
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

/** Unfinished tasks from earlier days. "Hide for today" hides one on this device until tomorrow. */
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
    <details className={`${card} group py-2`}>
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground group-open:rotate-90" />
        <span className={heading}>
          {waiting.length} unfinished task{waiting.length === 1 ? "" : "s"}
        </span>
      </summary>
      <ul className="mt-2">
        {waiting.map((task) => (
          <li key={task._id} className="flex flex-wrap items-center gap-x-2 border-t border-border py-2">
            <div className="min-w-[160px] flex-1">
              <p className="break-words text-base text-foreground">{task.title}</p>
              <p className={meta}>{formatDay(task.date)}</p>
            </div>
            <div className="ml-auto flex gap-1">
              <AsyncButton busyLabel="Moving task" type="button" className={linkButton} disabled={moving} onClick={() => move([task])}>
                Move to today<span className="sr-only">: {task.title}</span>
              </AsyncButton>
              <button type="button" className={`${linkButton} text-muted-foreground!`} disabled={moving}
                onClick={() => leave([task._id])}>
                Hide for today<span className="sr-only">: {task.title}</span>
              </button>
            </div>
          </li>
        ))}
      </ul>
      {waiting.length > 1 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <AsyncButton busyLabel="Moving tasks" type="button" className={button} disabled={moving} onClick={() => move(waiting)}>
            Move all to today
          </AsyncButton>
          <button type="button" className={button} disabled={moving} onClick={() => leave(waiting.map((t) => t._id))}>
            Hide all for today
          </button>
        </div>
      ) : null}
    </details>
  );
}
