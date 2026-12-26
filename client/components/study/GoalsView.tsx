"use client";

import { useMutationState, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronRight } from "lucide-react";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import { duration, ease } from "@/lib/motion";
import {
  daysInWords, dueInWords, errorText, goalsKey, useGoalChange, useStudyGoals, useTickStep, whoseDeadline,
  type Deadline, type Goal, type StudyGoals,
} from "@/lib/study";
import { DeadlineSheet } from "./DeadlineSheet";
import { GoalSheet, StepAdd } from "./GoalSheet";
import { button, card, checkbox, formatDay, heading, linkButton, meta, person, trackLabel, type Who } from "./styles";

const NEXT_FEW = 4;
const ADD_DEADLINE = "add-deadline";
const ADD_GOAL = "add-goal";

function Fold({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 text-sm font-semibold text-muted-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="h-4 w-4 group-open:rotate-90" />
        {label}
      </summary>
      {children}
    </details>
  );
}

function Deadlines({ data }: { data: StudyGoals }) {
  // null is closed, "new" adds one.
  const [editing, setEditing] = useState<Deadline | "new" | null>(null);
  const upcoming = data.deadlines.filter((d) => d.day >= data.today);
  const past = data.deadlines.filter((d) => d.day < data.today).reverse();

  const rows = (list: Deadline[]) => (
    <ul>
      {list.map((d) => {
        const body = (
          <>
            <span className="block break-words text-base leading-6 text-foreground">{d.title}</span>
            <span className={`block break-words ${meta}`}>
              <span className="font-semibold">{daysInWords(d.day, data.today, d.isEstimate)}</span>
              {` · ${d.isEstimate ? "about " : ""}${formatDay(d.day)} · ${whoseDeadline(d, data)}`}
            </span>
            {d.note ? <span className={`block break-words ${meta}`}>{d.note}</span> : null}
          </>
        );
        return (
          <li key={d._id} className="border-t border-border py-1 first:border-t-0">
            {d.canEdit ? (
              <button type="button" id={`deadline-${d._id}`} className="-mx-2 block min-h-[44px] w-[calc(100%+16px)] rounded-lg px-2 py-1 text-left hover:bg-muted/60"
                onClick={() => setEditing(d)}>
                {body}
                <span className="sr-only">Edit deadline</span>
              </button>
            ) : (
              <div className="py-1">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <section aria-labelledby="deadlines" className={`${card} min-w-0 space-y-2`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="deadlines" className={heading}>Deadlines</h2>
        <button type="button" id={ADD_DEADLINE} className={button} onClick={() => setEditing("new")}>
          Add deadline
        </button>
      </div>
      {upcoming.length ? rows(upcoming.slice(0, NEXT_FEW)) : <p className="text-base text-muted-foreground">Nothing coming up.</p>}
      {upcoming.length > NEXT_FEW ? <Fold label={`Later (${upcoming.length - NEXT_FEW})`}>{rows(upcoming.slice(NEXT_FEW))}</Fold> : null}
      {past.length ? <Fold label={`Past (${past.length})`}>{rows(past)}</Fold> : null}
      {editing ? (
        <DeadlineSheet key={editing === "new" ? "new" : editing._id} deadline={editing === "new" ? undefined : editing}
          data={data} fallbackFocusId={ADD_DEADLINE} onClose={() => setEditing(null)} />
      ) : null}
    </section>
  );
}

function GoalCard({
  goal, data, who, onEdit, onFinish,
}: {
  goal: Goal;
  data: StudyGoals;
  who: Who;
  onEdit?: () => void;
  onFinish?: () => void;
}) {
  const tick = useTickStep();
  const reducedMotion = useReducedMotion();
  const track = data.tracks.find((t) => t._id === goal.trackId);
  const steps = goal.milestones;
  const done = steps.filter((s) => s.done).length;
  const [blocked, setBlocked] = useState(false);
  // Finishing moves the card away, so nothing new is typed in it until it has moved or that has failed.
  // Read from what was sent, so it also holds for the goal's sheet and after a visit to another tab.
  const shownAt = useQueryClient().getQueryState(goalsKey)?.dataUpdatedAt ?? 0;
  const lastSent = useMutationState({
    filters: {
      predicate: ({ state }) => {
        const sent = state.variables as { url?: string; body?: { done?: boolean } } | undefined;
        return sent?.url === `/goals/${goal._id}` && typeof sent.body?.done === "boolean";
      },
    },
    select: ({ state }) => ({
      done: (state.variables as { body: { done: boolean } }).body.done,
      status: state.status,
      at: state.submittedAt,
    }),
  }).at(-1);
  // A saved one stops counting after a minute: by then the goal was opened again somewhere else.
  const finishing =
    !!lastSent?.done && (lastSent.status === "pending" || (lastSent.status === "success" && shownAt < lastSent.at + 60_000));
  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: reducedMotion ? 0 : duration.fast } }}
      transition={{ duration: duration.normal, ease: ease.out }}
      className="border-t border-border py-3 first:border-t-0"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-semibold leading-6 text-foreground">{goal.title}</h3>
          <p className={`break-words ${meta}`}>
            {[
              track ? trackLabel(track) : null,
              !goal.done && goal.targetDay ? dueInWords(goal.targetDay, data.today) : null,
              goal.targetDay ? `By ${formatDay(goal.targetDay)}` : null,
              steps.length ? `${done} of ${steps.length} steps` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {goal.description ? <p className={`break-words ${meta}`}>{goal.description}</p> : null}
        </div>
        {onEdit ? (
          <button type="button" id={`goal-${goal._id}`} className={`${linkButton} -mr-2`} onClick={onEdit}>
            Edit<span className="sr-only"> {goal.title}</span>
          </button>
        ) : null}
      </div>
      {steps.length ? (
        <div aria-hidden="true" className="my-2 h-2 overflow-hidden rounded-full bg-muted">
          <div className={`h-full w-full origin-left transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${person[who].fill}`}
            style={{ transform: `scaleX(${done / steps.length})` }} />
        </div>
      ) : null}
      <ul>
        {steps.map((step) => {
          const words = (
            <span className={`min-w-0 break-words text-base leading-6 ${step.done ? "text-muted-foreground line-through" : "text-foreground"}`}>
              {step.title}
            </span>
          );
          return (
            <li key={step._id}>
              {onEdit ? (
                <label className="flex min-h-[44px] cursor-pointer items-center gap-3">
                  <input type="checkbox" className={`${checkbox} pop-in`} checked={step.done} onChange={() => tick(goal, step)} />
                  {words}
                </label>
              ) : (
                <p className="flex items-start gap-3 py-1">
                  <Check aria-hidden="true" className={`mt-1 h-4 w-4 shrink-0 ${step.done ? "text-muted-foreground" : "invisible"}`} />
                  <span className="sr-only">{step.done ? "Done: " : "Open: "}</span>
                  {words}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {onEdit && !goal.done ? (
        <fieldset disabled={finishing} className="min-w-0" onInput={() => setBlocked(false)} onSubmit={() => setBlocked(false)}>
          <StepAdd goalId={goal._id} goalTitle={goal.title} />
        </fieldset>
      ) : null}
      {onFinish && !goal.done && steps.length > 0 && done === steps.length ? (
        <div role="status" className="panel-enter mt-2 flex flex-wrap items-center gap-3">
          <p className="text-base text-foreground">Every step is done.</p>
          <button type="button" className={button} onClick={(e) => {
            // Finishing moves the card away, which would lose a step still being typed.
            const unfinished = e.currentTarget.closest("li")?.querySelector<HTMLInputElement>('[data-unsaved="true"] input');
            if (!unfinished) {
              if (!finishing) onFinish();
              return;
            }
            unfinished.focus();
            setBlocked(true);
          }}>
            Mark goal as done
          </button>
          {blocked ? (
            <p role="alert" className="w-full text-sm text-destructive">
              A step is not saved yet. Press Add or clear it, then mark the goal as done.
            </p>
          ) : null}
        </div>
      ) : null}
    </motion.li>
  );
}

function Goals({ data }: { data: StudyGoals }) {
  const [editing, setEditing] = useState<Goal | "new" | null>(null);
  // Counts goals finished here; opening a finished one is not an occasion.
  const [finishes, setFinishes] = useState(0);
  const change = useGoalChange();
  const mine = data.goals.filter((g) => g.userId === data.me._id);
  const theirs = data.goals.filter((g) => g.userId === data.partner?._id);
  // The goal in the sheet as it is now, so its steps stay current. Deleted elsewhere, the sheet keeps what is typed.
  const open = editing && editing !== "new" ? (mine.find((g) => g._id === editing._id) ?? editing) : undefined;

  function finish(goal: Goal) {
    document.getElementById("my-goals")?.focus({ preventScroll: true });
    change.mutate(
      { method: "patch", url: `/goals/${goal._id}`, body: { done: true } },
      { onSuccess: () => setFinishes((n) => n + 1) },
    );
  }

  const list = (goals: Goal[], who: Who) => {
    const own = who === "me";
    const card = (goal: Goal) => (
      <GoalCard key={goal._id} goal={goal} data={data} who={who}
        onEdit={own ? () => setEditing(goal) : undefined} onFinish={own ? () => finish(goal) : undefined} />
    );
    const active = goals.filter((g) => !g.done);
    const finished = goals.filter((g) => g.done);
    return (
      <>
        <ul>
          <AnimatePresence initial={false}>{active.map(card)}</AnimatePresence>
        </ul>
        {active.length === 0 ? <p className="text-base text-muted-foreground">No goals in progress.</p> : null}
        {finished.length ? (
          <Fold label={`Finished (${finished.length})`}>
            <ul>{finished.map(card)}</ul>
          </Fold>
        ) : null}
      </>
    );
  };

  return (
    <div className="grid items-start gap-3 lg:grid-cols-2">
      <section aria-labelledby="my-goals" className={`${card} min-w-0 space-y-2`}>
        <div className="flex items-center justify-between gap-2">
          <h2 id="my-goals" tabIndex={-1} className={`${heading} min-w-0 break-words`}>
            <span className={person.me.text}>{data.me.name}</span>&apos;s goals
          </h2>
          <button type="button" id={ADD_GOAL} className={button} onClick={() => setEditing("new")}>
            Add goal
          </button>
        </div>
        <div role="status" className="empty:hidden">
          {finishes > 0 ? (
            <p className="flex min-h-[44px] items-center gap-3 text-base text-foreground">
              <span key={finishes} className="done-pop relative flex h-7 w-7 items-center justify-center rounded-full bg-primary/10">
                <Check aria-hidden="true" className="h-4 w-4 text-primary" />
                {[["-12px", "-12px"], ["12px", "-10px"], ["2px", "14px"]].map(([x, y]) => (
                  <span key={x} aria-hidden="true" className="spark" style={{ "--x": x, "--y": y } as React.CSSProperties} />
                ))}
              </span>
              Goal finished
            </p>
          ) : null}
        </div>
        {list(mine, "me")}
      </section>
      {data.partner ? (
        <section aria-labelledby="their-goals" className={`${card} min-w-0 space-y-2`}>
          <h2 id="their-goals" className={`${heading} break-words`}>
            <span className={person.partner.text}>{data.partner.name}</span>&apos;s goals
          </h2>
          {list(theirs, "partner")}
        </section>
      ) : null}
      {editing === "new" || open ? (
        <GoalSheet key={open?._id ?? "new"} goal={open} tracks={data.tracks.filter((t) => t.userId === data.me._id)}
          fallbackFocusId={ADD_GOAL} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
}

export function GoalsView() {
  const { data, error, isError, refetch } = useStudyGoals();
  if (!data) {
    return isError ? (
      <LoadError message={errorText(error, "Couldn't load your goals.")} onRetry={() => void refetch()} />
    ) : (
      <Loading label="Loading goals" shape="card" count={2} className="grid gap-3 lg:grid-cols-2" itemClassName="h-56" />
    );
  }
  if (!data.joined) {
    return <p className={card}>Goals and deadlines open once your home is set up.</p>;
  }
  return (
    <div className="space-y-3">
      {isError ? <StaleNote onRetry={() => void refetch()} /> : null}
      <Deadlines data={data} />
      <Goals data={data} />
    </div>
  );
}
