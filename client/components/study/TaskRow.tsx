import { Pin } from "lucide-react";
import type { Task, Track } from "@/lib/study";
import { checkbox, meta, trackLabel } from "./styles";

function details(task: Task, tracks: Track[]): string {
  const track = tracks.find((t) => t._id === task.trackId);
  return [
    task.pinned ? "Pinned" : null,
    task.priority === 1 ? "High" : task.priority === 3 ? "Low" : null,
    `${task.estMinutes} min`,
    track ? trackLabel(track) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function TaskRow({
  task,
  tracks,
  today,
  onToggle,
  onOpen,
}: {
  task: Task;
  tracks: Track[];
  today: string;
  onToggle: (task: Task) => void;
  onOpen: (task: Task) => void;
}) {
  // A task planned for a later day can't be finished yet.
  const locked = !task.done && task.date > today;
  return (
    <li className="flex items-start gap-1 border-t border-border py-1 first:border-t-0">
      <label className="flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center">
        <span className="sr-only">
          Mark {task.title} as {task.done ? "not done" : "done"}
        </span>
        <input type="checkbox" className={checkbox} checked={task.done} disabled={locked}
          onChange={() => onToggle(task)} />
      </label>
      <button
        type="button"
        className="min-h-[44px] min-w-0 flex-1 py-2 text-left motion-reduce:active:transform-none!"
        onClick={() => onOpen(task)}
      >
        <span
          className={`block break-words text-[16px] leading-6 ${task.done ? "text-muted-foreground line-through" : "text-foreground"}`}
        >
          {task.pinned ? <Pin aria-hidden="true" className="mr-1 inline h-4 w-4 text-primary" /> : null}
          {task.title}
        </span>
        <span className={`block ${meta}`}>{details(task, tracks)}</span>
        <span className="sr-only">Edit task</span>
      </button>
    </li>
  );
}
