import { Check, Circle } from "lucide-react";
import { doneTasks, openTasks, type StudyPartner } from "@/lib/study";
import { card, heading, meta, person, trackLabel } from "./styles";

export function PartnerList({ partner }: { partner: StudyPartner | null }) {
  if (!partner) {
    return (
      <section className={card}>
        <h2 className={heading}>Studying together</h2>
        <p className="mt-1 text-[16px] text-muted-foreground">
          Once your partner joins your home, their list shows up here.
        </p>
      </section>
    );
  }
  const total = partner.tasks.length;
  const done = doneTasks(partner.tasks).length;
  const tasks = [...openTasks(partner.tasks), ...doneTasks(partner.tasks)];

  return (
    <section aria-labelledby="partner-tasks" className={`${card} min-w-0`}>
      <h2 id="partner-tasks" className={`${heading} break-words`}>
        <span className={person.partner.text}>{partner.name}</span>
      </h2>
      <p className={meta}>{total === 0 ? "Nothing planned yet." : `${done} of ${total} done`}</p>
      {total > 0 ? (
        <div aria-hidden="true" className="my-2 h-2 overflow-hidden rounded-full bg-muted">
          <div className={`h-full ${person.partner.fill}`} style={{ width: `${(done / total) * 100}%` }} />
        </div>
      ) : null}
      <ul>
        {tasks.map((task) => {
          const track = partner.tracks.find((t) => t._id === task.trackId);
          const Mark = task.done ? Check : Circle;
          return (
            <li key={task._id} className="flex gap-3 border-t border-border py-2 first:border-t-0">
              <Mark aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className={`break-words text-[16px] leading-6 ${task.done ? "text-muted-foreground line-through" : "text-foreground"}`}>
                  <span className="sr-only">{task.done ? "Done: " : "Open: "}</span>
                  {task.title}
                </p>
                <p className={meta}>
                  {[`${task.estMinutes} min`, track ? trackLabel(track) : null].filter(Boolean).join(" · ")}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
