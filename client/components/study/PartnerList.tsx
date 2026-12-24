import { useEffect, useRef, useState } from "react";
import { CheerSheet } from "./CheerSheet";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Circle } from "lucide-react";
import { duration, ease } from "@/lib/motion";
import { doneTasks, liveJustNow, openTasks, type StudyPartner } from "@/lib/study";
import { focusText } from "@/lib/focus";
import { card, heading, linkButton, meta, person, trackLabel } from "./styles";

/** What the partner has just added or finished, while the change is still news. */
function useLiveChanges(partner: StudyPartner | null) {
  const seen = useRef<Map<string, boolean> | null>(null);
  const [news, setNews] = useState<{ ids: string[]; message: string }>({ ids: [], message: "" });
  useEffect(() => {
    if (!partner) return;
    const before = seen.current;
    seen.current = new Map(partner.tasks.map((t) => [t._id, t.done]));
    if (!before || !liveJustNow()) return;
    const added = partner.tasks.filter((t) => !before.has(t._id));
    const finished = partner.tasks.filter((t) => t.done && before.get(t._id) === false);
    const changed = [...finished, ...added];
    if (changed.length === 0) return;
    const message =
      changed.length > 1
        ? `${partner.name} updated ${changed.length} tasks.`
        : `${partner.name} ${finished.length ? "finished" : "added"} ${changed[0].title}.`;
    void Promise.resolve().then(() => setNews({ ids: changed.map((t) => t._id), message }));
  }, [partner]);
  useEffect(() => {
    if (news.ids.length === 0) return;
    const timer = setTimeout(() => setNews((n) => ({ ...n, ids: [] })), 500);
    return () => clearTimeout(timer);
  }, [news]);
  return news;
}

export function PartnerList({ partner }: { partner: StudyPartner | null }) {
  const news = useLiveChanges(partner);
  const [cheering, setCheering] = useState(false);
  if (!partner) {
    return (
      <section className={card}>
        <h2 className={heading}>Studying together</h2>
        <p className="mt-1 text-base text-muted-foreground">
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
      <p role="status" className="sr-only">{news.message}</p>
      <h2 id="partner-tasks" tabIndex={-1} className={`${heading} scroll-mt-20 break-words`}>
        <span className={person.partner.text}>{partner.name}</span>
        {partner.checkedIn ? <span className={`${meta} ml-2 font-normal`}>Checked in</span> : null}
      </h2>
      {partner.focusMinutes ? (
        <p className={`${meta} break-words`}>{partner.name} · {focusText(partner.focusMinutes)} focused today</p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <p className={meta}>{total === 0 ? "No tasks planned" : `${done} of ${total} done`}</p>
        <button type="button" className={linkButton} onClick={() => setCheering(true)}>
          Send a cheer
        </button>
      </div>
      {cheering ? <CheerSheet name={partner.name} onClose={() => setCheering(false)} /> : null}
      {total > 0 ? (
        <div aria-hidden="true" className="my-2 h-2 overflow-hidden rounded-full bg-muted">
          <div className={`h-full w-full origin-left transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${person.partner.fill}`}
            style={{ transform: `scaleX(${done / total})` }} />
        </div>
      ) : null}
      <ul>
        <AnimatePresence initial={false}>
        {tasks.map((task) => {
          const track = partner.tracks.find((t) => t._id === task.trackId);
          const Mark = task.done ? Check : Circle;
          return (
            <motion.li
              key={task._id}
              layout="position"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              transition={{ duration: duration.normal, ease: ease.out }}
              className={`flex gap-3 border-t border-border py-2 first:border-t-0 ${news.ids.includes(task._id) ? "live-flash" : ""}`}
            >
              <Mark aria-hidden="true" className={`mt-1 h-4 w-4 shrink-0 text-muted-foreground ${news.ids.includes(task._id) && task.done ? "pop-in" : ""}`} />
              <div className="min-w-0">
                <p className={`break-words text-base leading-6 ${task.done ? "text-muted-foreground line-through" : "text-foreground"}`}>
                  <span className="sr-only">{task.done ? "Done: " : "Open: "}</span>
                  {task.title}
                </p>
                <p className={meta}>
                  {[`${task.estMinutes} min`, track ? trackLabel(track) : null].filter(Boolean).join(" · ")}
                </p>
              </div>
            </motion.li>
          );
        })}
        </AnimatePresence>
      </ul>
    </section>
  );
}
