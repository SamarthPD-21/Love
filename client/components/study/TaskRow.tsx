import { motion, useIsPresent, usePresenceData, useReducedMotion } from "framer-motion";
import { Pin } from "lucide-react";
import { duration, ease } from "@/lib/motion";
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
  // A row on its way out still holds its old task; show what it has just become.
  const present = useIsPresent();
  const reducedMotion = useReducedMotion();
  const latest = usePresenceData() as Task[];
  const done = present ? task.done : (latest.find((t) => t._id === task._id)?.done ?? task.done);
  return (
    <motion.li
      layout="position"
      data-task-id={task._id}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      // The check is seen first, then the row goes and its neighbours close up.
      exit={{ opacity: 0, transition: { duration: reducedMotion ? 0 : 0.1, delay: reducedMotion ? 0 : 0.09 } }}
      transition={{ duration: duration.normal, ease: ease.out }}
      inert={!present}
      className="flex items-start gap-1 border-t border-border py-1 first:border-t-0"
    >
      <label className="-ml-[11px] flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center">
        <span className="sr-only">
          Mark {task.title} as {task.done ? "not done" : "done"}
        </span>
        <input type="checkbox" data-task-check className={`${checkbox} ${present ? "" : "pop-in"}`} checked={done}
          disabled={locked}
          onChange={() => onToggle(task)} />
      </label>
      <button
        type="button"
        className="-mx-2 min-h-[44px] min-w-0 flex-1 rounded-lg px-2 py-2 text-left hover:bg-muted/60 motion-reduce:active:transform-none!"
        onClick={() => onOpen(task)}
      >
        <span
          className={`block break-words text-base leading-6 ${done ? "text-muted-foreground line-through" : "text-foreground"}`}
        >
          {task.pinned ? <Pin aria-hidden="true" className="mr-1 inline h-4 w-4 text-primary" /> : null}
          {task.title}
        </span>
        <span className={`block ${meta}`}>{details(task, tracks)}</span>
        <span className="sr-only">Edit task</span>
      </button>
    </motion.li>
  );
}
