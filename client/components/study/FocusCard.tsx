"use client";

import { useState } from "react";
import {
  addByHand, breakMinutes, discardFocus, focusText, pauseFocus, resumeFocus, retrySave, ROUND, saveTimer, setOffer,
  startFocus, useElapsed, useFocusStore, useSaveState, clockText, isUp,
  type FocusTimer, type Offer, type Problem, type Slot, type Unsaved,
} from "@/lib/focus";
import { Sheet } from "@/components/ui/Sheet";
import { openTasks, useDeleteFocus, type FocusEntry, type StudyToday, type Task, type Track } from "@/lib/study";
import { button, card, checkbox, field, formatDay, heading, label, linkButton, meta, primaryButton, trackLabel } from "./styles";

export const FOCUS_ID = "focus-card";
const ADD_ID = "focus-add";

/** When the button just pressed is gone, focus stays with the card. */
function keepFocus() {
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) document.getElementById(FOCUS_ID)?.focus({ preventScroll: true });
  });
}
const then = (act: () => unknown) => () => {
  void Promise.resolve(act()).then(keepFocus);
  keepFocus();
};

/** A button that asks before it throws something away. */
function Discard({ question, yes, onYes, word = "Discard" }: { question: string; yes: string; onYes: () => void; word?: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button type="button" className={`${button} text-destructive!`} onClick={() => { setAsking(true); }}>
        {word}
      </button>
    );
  }
  return (
    <div role="group" aria-label="Confirm" className="flex flex-wrap items-center justify-center gap-2">
      <span className="text-sm">{question}</span>
      <button type="button" className={`${button} text-destructive!`} onClick={then(onYes)}>{yes}</button>
      <button type="button" className={button} autoFocus onClick={() => { setAsking(false); keepFocus(); }}>
        Keep it
      </button>
    </div>
  );
}

const PROBLEMS: Record<Problem, string> = {
  failed: "Couldn't save. Check your connection and try again.",
  conflict: "A different entry is already saved from this one. Save yours as a new entry, or discard it.",
  task: "That task was deleted. Save without it?",
  track: "That track was deleted. Save without it?",
  rejected: "This time can't be saved. You can discard it.",
  short: "Focus for at least a minute before saving.",
};
const RETRY: Partial<Record<Problem, string>> = {
  conflict: "Save as new entry", task: "Save without the task", track: "Save without the track",
};

function UnsavedEntry({ uid, slot, entry }: { uid: string; slot: Slot; entry: Unsaved }) {
  const { busy, problem } = useSaveState(uid, slot);
  return (
    <div className="space-y-2">
      <p className="text-base text-foreground">
        {busy ? "Saving " : ""}{focusText(entry.minutes)} for {formatDay(entry.date)}{busy ? "…" : " is not saved yet."}
      </p>
      {entry.note ? <p className={`${meta} break-words`}>{entry.note}</p> : null}
      {problem ? <p role="alert" className="text-sm text-destructive">{PROBLEMS[problem]}</p> : null}
      <div className="flex flex-wrap gap-2">
        {problem === "rejected" ? null : (
          <button type="button" className={primaryButton} aria-disabled={busy} onClick={then(() => retrySave(uid, slot))}>
            {(problem && RETRY[problem]) || "Try again"}
          </button>
        )}
        {busy ? null : (
          <Discard question="Discard this time?" yes="Yes, discard" onYes={() => discardFocus(uid, slot)} />
        )}
      </div>
    </div>
  );
}

/** Two half circles that turn, so only transforms move. The colours are inline: a global rule sets borders. */
function Ring({ progress }: { progress: number }) {
  const half = "absolute inset-y-0 w-[200%] rounded-full border-[10px] transition-transform duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";
  return (
    <div aria-hidden="true" className="absolute inset-0 rounded-full border-[10px]" style={{ borderColor: "var(--muted)" }}>
      <div className="absolute -inset-[10px]">
        <div className="absolute inset-y-0 right-0 w-1/2 overflow-hidden">
          <div className={`${half} right-0 [clip-path:inset(0_50%_0_0)]`}
            style={{ transform: `rotate(${Math.min(progress, 0.5) * 360}deg)`, borderColor: "var(--primary)" }} />
        </div>
        <div className="absolute inset-y-0 left-0 w-1/2 overflow-hidden">
          <div className={`${half} left-0 [clip-path:inset(0_0_0_50%)]`}
            style={{ transform: `rotate(${Math.max(0, progress - 0.5) * 360}deg)`, borderColor: "var(--primary)" }} />
        </div>
      </div>
    </div>
  );
}

function Clock({ timer }: { timer: FocusTimer }) {
  const elapsed = useElapsed(timer);
  // Counting up, the ring goes round once every 25 minutes.
  const lap = ROUND.focus * 60;
  const progress = timer.goal === null ? (elapsed % lap) / lap : elapsed / timer.goal;
  return (
    <div className="relative mx-auto flex h-44 w-44 items-center justify-center">
      <Ring key={timer.goal === null ? Math.floor(elapsed / lap) : 0} progress={progress} />
      <p role="timer" aria-live="off" className="relative text-4xl font-semibold text-foreground tabular-nums">
        {clockText(timer, elapsed)}
      </p>
    </div>
  );
}

function Running({ uid, timer, about, today }: { uid: string; timer: FocusTimer; about: string; today: string }) {
  const { problem } = useSaveState(uid, "pending");
  const paused = timer.since === null;
  const up = paused && isUp(timer);
  const name = timer.rest ? "Break" : timer.round ? `Round ${timer.round}` : "Focus";
  const next = (timer.round ?? 0) + 1;
  return (
    <div className="space-y-3 text-center">
      <p className={`${meta} break-words`}>{[name, about].filter(Boolean).join(" · ")}</p>
      <Clock timer={timer} />
      <p role="status" className="text-base text-foreground empty:hidden">
        {up ? (timer.rest ? "Break's over. Ready when you are." : "Time's up. Nicely done.") : paused ? "Paused" : ""}
      </p>
      {problem === "short" ? <p role="alert" className="text-sm text-destructive">{PROBLEMS.short}</p> : null}
      <div className="flex flex-wrap items-center justify-center gap-2 max-[420px]:[&>button]:px-2.5!">
        {up ? null : (
          <button type="button" className={primaryButton}
            onClick={() => (paused ? resumeFocus(uid) : pauseFocus(uid))}>
            {paused ? "Resume" : "Pause"}
          </button>
        )}
        {timer.rest ? (
          <>
            {up ? (
              <button type="button" className={primaryButton} onClick={then(() => {
                const { trackId, taskId } = timer;
                discardFocus(uid);
                startFocus(uid, { date: today, trackId, taskId, goal: ROUND.focus * 60, round: next });
              })}>
                Start round {next}
              </button>
            ) : null}
            <button type="button" className={button} onClick={then(() => discardFocus(uid))}>
              {up ? "End rounds" : "End break"}
            </button>
          </>
        ) : (
          <>
            <button type="button" className={up ? primaryButton : button} onClick={then(() => saveTimer(uid))}>
              {up ? "Save" : "Finish and save"}
            </button>
            <Discard question="Discard this session?" yes="Yes, discard" onYes={() => discardFocus(uid)} />
          </>
        )}
      </div>
    </div>
  );
}

function RoundOffer({ uid, offer, today }: { uid: string; offer: Offer; today: string }) {
  const rest = breakMinutes(offer.rounds);
  const { trackId, taskId, rounds } = offer;
  const links = { date: today, trackId, taskId };
  return (
    <div className="space-y-2">
      <p role="status" className="text-base text-foreground">
        {offer.next === "break" ? `Round ${rounds} saved. Take a breather?` : `Ready for round ${rounds + 1}?`}
      </p>
      <div className="flex flex-wrap gap-2">
        {offer.next === "break" ? (
          <button type="button" className={primaryButton}
            onClick={then(() => startFocus(uid, { ...links, goal: rest * 60, round: rounds, rest: true }))}>
            Start {rest} min break
          </button>
        ) : null}
        <button type="button" className={offer.next === "break" ? button : primaryButton}
          onClick={then(() => startFocus(uid, { ...links, goal: ROUND.focus * 60, round: rounds + 1 }))}>
          Start round {rounds + 1}
        </button>
        <button type="button" className={button} onClick={then(() => setOffer(uid, null))}>End rounds</button>
      </div>
    </div>
  );
}

const LENGTHS = [["25", "25 min"], ["50", "50 min"], ["own", "Own"], ["up", "Count up"]] as const;

function StartForm({ uid, day }: { uid: string; day: StudyToday }) {
  const [length, setLength] = useState<(typeof LENGTHS)[number][0]>("25");
  const [own, setOwn] = useState("40");
  const [taskId, setTaskId] = useState("");
  const [trackId, setTrackId] = useState("");
  const [rounds, setRounds] = useState(false);
  const tasks = openTasks(day.me.tasks);
  const minutes = Number(length === "own" ? own : length);
  const bad = !rounds && length === "own" && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440);

  return (
    <form className="space-y-3" noValidate onSubmit={(e) => {
      e.preventDefault();
      if (bad) return;
      startFocus(uid, {
        date: day.today,
        taskId: tasks.some((t) => t._id === taskId) ? taskId : null,
        trackId: trackId || null,
        goal: rounds ? ROUND.focus * 60 : length === "up" ? null : minutes * 60,
        ...(rounds && { round: 1 }),
      });
      keepFocus();
    }}>
      {rounds ? null : (
        <fieldset>
          <legend className="sr-only">How long</legend>
          <div className="grid grid-cols-4 gap-1">
            {LENGTHS.map(([value, words]) => (
              <label key={value}
                className="flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center rounded-xl border border-border px-1 text-center text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/10 has-[:checked]:font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary">
                <input type="radio" name="focus-length" className="sr-only" checked={length === value}
                  onChange={() => setLength(value)} />
                {words}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {!rounds && length === "own" ? (
        <div>
          <label className={label} htmlFor="focus-own">Minutes</label>
          <input id="focus-own" type="number" inputMode="numeric" min={1} max={1440} className={`${field} w-28!`}
            value={own} aria-invalid={bad} onChange={(e) => setOwn(e.target.value)} />
          {bad ? <p role="alert" className="text-sm text-destructive">A whole number from 1 to 1440.</p> : null}
        </div>
      ) : null}
      <details>
        <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-muted-foreground">
          Task, track and rounds
        </summary>
        <div className="space-y-3">
          <div>
            <label className={label} htmlFor="focus-task">Task</label>
            <select id="focus-task" className={field} value={taskId} onChange={(e) => {
              setTaskId(e.target.value);
              setTrackId(tasks.find((t) => t._id === e.target.value)?.trackId ?? trackId);
            }}>
              <option value="">No task</option>
              {tasks.map((t) => <option key={t._id} value={t._id}>{t.title}</option>)}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="focus-track">Track</label>
            <select id="focus-track" className={field} value={trackId} onChange={(e) => setTrackId(e.target.value)}>
              <option value="">No track</option>
              {day.me.tracks.map((t) => <option key={t._id} value={t._id}>{trackLabel(t)}</option>)}
            </select>
          </div>
          <label className="flex min-h-[44px] items-center gap-3 text-base">
            <input type="checkbox" className={checkbox} checked={rounds} onChange={(e) => setRounds(e.target.checked)} />
            25 min rounds with 5 min breaks
          </label>
        </div>
      </details>
      <button type="submit" className={`${primaryButton} w-full`} disabled={bad}>Start</button>
    </form>
  );
}

function ByHandSheet({ uid, day, onClose }: { uid: string; day: StudyToday; onClose: () => void }) {
  const [date, setDate] = useState(day.today);
  const [minutes, setMinutes] = useState("25");
  const [trackId, setTrackId] = useState("");
  const [note, setNote] = useState("");
  const [taken, setTaken] = useState(false);
  const count = Number(minutes);
  const badMinutes = !(Number.isInteger(count) && count >= 1 && count <= 1440);
  const badDate = !date || date > day.today;
  return (
    <Sheet title="Add time by hand" onClose={onClose} fallbackFocusId={ADD_ID}>
      <form noValidate className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        if (badMinutes || badDate) return;
        // The card shows it saving, and keeps it if that fails.
        const entry = { date, minutes: count, trackId: trackId || null, taskId: null, note: note.trim() };
        if (addByHand(uid, entry)) onClose();
        else setTaken(true);
      }}>
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <div>
            <label className={label} htmlFor="hand-date">Date</label>
            <input id="hand-date" type="date" className={field} value={date} max={day.today} aria-invalid={badDate}
              onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="hand-minutes">Minutes</label>
            <input id="hand-minutes" type="number" inputMode="numeric" min={1} max={1440} className={field}
              value={minutes} aria-invalid={badMinutes} onChange={(e) => setMinutes(e.target.value)} />
          </div>
        </div>
        <div>
          <label className={label} htmlFor="hand-track">Track</label>
          <select id="hand-track" className={field} value={trackId} onChange={(e) => setTrackId(e.target.value)}>
            <option value="">No track</option>
            {day.me.tracks.map((t) => <option key={t._id} value={t._id}>{trackLabel(t)}</option>)}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="hand-note">Note, only you see it</label>
          <textarea id="hand-note" rows={2} maxLength={1000} className={`${field} py-2`} value={note}
            onChange={(e) => setNote(e.target.value)} />
        </div>
        {badDate ? <p role="alert" className="text-sm text-destructive">Pick today or an earlier day.</p> : null}
        {badMinutes ? <p role="alert" className="text-sm text-destructive">Minutes: a whole number from 1 to 1440.</p> : null}
        {taken ? (
          <p role="alert" className="text-sm text-destructive">
            Not added: time added earlier is still waiting to be saved. Yours is still here. Try again in a moment,
            or retry or discard the earlier one on the Focus card.
          </p>
        ) : null}
        <div className="flex justify-end">
          <button type="submit" className={primaryButton} disabled={badMinutes || badDate}>Add</button>
        </div>
      </form>
    </Sheet>
  );
}

/** My saved sessions, each of which can be removed. */
export function EntryList({ entries, tasks, tracks }: {
  entries: FocusEntry[]; tasks: Task[]; tracks: Track[];
}) {
  const remove = useDeleteFocus();
  return (
    <ul>
      {entries.map((entry) => {
        const track = tracks.find((t) => t._id === entry.trackId);
        const about = [tasks.find((t) => t._id === entry.taskId)?.title, track && trackLabel(track)]
          .filter(Boolean).join(" · ");
        return (
          <li key={entry._id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-1">
            <div className="min-w-0 flex-1">
              <p className="break-words text-base text-foreground">{[focusText(entry.minutes), about].filter(Boolean).join(" · ")}</p>
              {entry.note ? <p className={`${meta} break-words`}>{entry.note}</p> : null}
            </div>
            <Discard word="Remove" question="Remove this time?" yes="Yes, remove" onYes={() => remove.mutate(entry._id)} />
          </li>
        );
      })}
    </ul>
  );
}

function Entries({ day }: { day: StudyToday }) {
  if (!day.me.focus.length) return null;
  return (
    <details>
      <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-muted-foreground">
        Today&apos;s sessions ({day.me.focus.length})
      </summary>
      <EntryList entries={day.me.focus} tasks={[...day.me.tasks, ...day.me.carry]} tracks={day.me.tracks} />
    </details>
  );
}

export function FocusCard({ uid, day }: { uid: string; day: StudyToday }) {
  const { timer, pending, manual, offer } = useFocusStore(uid);
  const [adding, setAdding] = useState(false);
  const task = [...day.me.tasks, ...day.me.carry].find((t) => t._id === timer?.taskId);
  const track = day.me.tracks.find((t) => t._id === timer?.trackId);
  const about = [task?.title, track && trackLabel(track)].filter(Boolean).join(" · ");

  return (
    <section aria-labelledby={FOCUS_ID} className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id={FOCUS_ID} tabIndex={-1} className={`${heading} scroll-mt-20`}>Focus</h2>
        {day.me.focusMinutes ? <p className={meta}>{focusText(day.me.focusMinutes)} today</p> : null}
      </div>
      {pending ? <UnsavedEntry uid={uid} slot="pending" entry={pending} />
        : timer ? <Running uid={uid} timer={timer} about={about} today={day.today} />
        : offer ? <RoundOffer uid={uid} offer={offer} today={day.today} />
        : <StartForm uid={uid} day={day} />}
      {manual ? <UnsavedEntry uid={uid} slot="manual" entry={manual} /> : null}
      <Entries day={day} />
      <button id={ADD_ID} type="button" className={`${linkButton} justify-start! px-0!`} disabled={!!manual}
        onClick={() => setAdding(true)}>
        Add time by hand
      </button>
      {adding ? <ByHandSheet uid={uid} day={day} onClose={() => setAdding(false)} /> : null}
    </section>
  );
}
