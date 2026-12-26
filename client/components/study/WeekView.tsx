"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import { duration, ease } from "@/lib/motion";
import {
  addDays, errorText, mondayFrom, useStudyToday, useStudyWeek, type Block, type ClassSlot, type StudyWeek, type WeekDay,
} from "@/lib/study";
import { focusText } from "@/lib/focus";
import { CheckinSheet } from "./CheckinSheet";
import { EntryList } from "./FocusCard";
import { noteOf, useNotes } from "@/lib/notes";
import { AllNotes, NotesSection } from "./Notes";
import { BlockSheet, ClassSheet } from "./PlanSheets";
import { button, card, formatDay, heading, linkButton, meta, person } from "./styles";

type Item = {
  key: string;
  start: string;
  end: string;
  kind: string;
  title: string;
  owners: string[];
  detail?: string;
  done?: boolean;
  href?: string;
  open?: () => void;
};
type Editing = { block?: Block } | { slot?: ClassSlot; weekday: number } | { checkin: WeekDay } | { focus: string };

const long = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const short = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const noon = (day: string) => new Date(`${day}T12:00:00Z`);
const hoursText = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${Math.round((minutes / 60) * 10) / 10} h`;

/** Everything on a day in time order; what has no time of day comes first. */
function itemsOf(day: WeekDay, data: StudyWeek, edit: (e: Editing) => void): Item[] {
  const both = data.partner ? [data.me._id, data.partner._id] : [data.me._id];
  const owners = (who: string | null) => (who === null ? both : [who]);
  const items: Item[] = [
    ...day.deadlines.map((d) => ({
      key: `d${d._id}`, start: "", end: "", kind: d.isEstimate ? "Deadline, about" : "Deadline",
      title: d.title, owners: owners(d.who), href: "/study?tab=goals",
    })),
    ...day.goals.map((g) => ({
      key: `g${g._id}`, start: "", end: "", kind: "Goal target", title: g.title, owners: [g.userId],
      done: g.done, href: "/study?tab=goals",
    })),
    ...day.classes.map((c) => ({
      key: `c${c._id}`, start: c.start, end: c.end, kind: "Class", title: c.title, owners: owners(c.who),
      detail: [c.place, c.note].filter(Boolean).join(" · "),
      open: c.canEdit ? () => edit({ slot: c, weekday: c.weekday }) : undefined,
    })),
    ...day.blocks.map((b) => {
      const track = data.tracks.find((t) => t._id === b.trackId);
      return {
        key: `b${b._id}`, start: b.start, end: b.end, kind: "Block", title: b.title, owners: [b.userId],
        detail: track?.name, done: b.done, open: b.canEdit ? () => edit({ block: b }) : undefined,
      };
    }),
    ...day.contests.map((c) => ({
      key: `x${c._id}`, start: c.start, end: c.end, kind: "Contest", title: c.name, owners: c.going,
      href: "/study?tab=practice",
    })),
  ];
  return items.sort((a, b) => a.start.localeCompare(b.start) || a.key.localeCompare(b.key));
}

/** Pine for me and clay for the partner, always with the name. */
function Owners({ ids, data }: { ids: string[]; data: StudyWeek }) {
  return (
    <>
      {ids.map((id, i) => (
        <span key={id}>
          {i > 0 ? " and " : ""}
          <span className={`font-semibold ${id === data.me._id ? person.me.text : person.partner.text}`}>
            {id === data.me._id ? data.me.name : (data.partner?.name ?? "Partner")}
          </span>
        </span>
      ))}
    </>
  );
}

function Agenda({ items, data, compact }: { items: Item[]; data: StudyWeek; compact?: boolean }) {
  return (
    <ul className="divide-y divide-border">
      {items.map((item) => {
        const overlaps = item.start && items.some(
          (other) => other !== item && other.start && other.start < item.end && item.start < other.end,
        );
        const body = (
          <>
            <span className={`shrink-0 text-sm tabular-nums text-muted-foreground ${compact ? "" : "w-12"}`}>
              {item.start ? (compact ? `${item.start}–${item.end}` : item.start) : "All day"}
              {!compact && item.start ? <span className="block">{item.end}</span> : null}
            </span>
            <span className="min-w-0">
              <span className={`block break-words leading-5 ${compact ? "text-sm" : "text-base"} ${item.done ? "text-muted-foreground line-through" : "text-foreground"}`}>
                {item.title}
              </span>
              <span className="block break-words text-sm leading-5 text-muted-foreground">
                <Owners ids={item.owners} data={data} />
                {" · "}
                {[item.kind, item.done ? "Done" : "", overlaps ? "Overlaps" : "", item.detail].filter(Boolean).join(" · ")}
              </span>
            </span>
          </>
        );
        const row = `flex w-full min-h-[44px] gap-x-2 py-2 text-left ${compact ? "flex-col" : ""}`;
        const act = `${row} rounded-lg hover:bg-muted/50`;
        return (
          <li key={item.key}>
            {item.href ? (
              <Link href={item.href} className={act}>{body}</Link>
            ) : item.open ? (
              <button type="button" aria-haspopup="dialog" className={act} onClick={item.open}>{body}</button>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Check-in button for a day that can have one, and whether the partner has. */
function CheckinLine({ day, data, edit }: { day: WeekDay; data: StudyWeek; edit: (e: Editing) => void }) {
  const open = day.checkin || day.date < data.today || (day.date === data.today && data.evening);
  if (!open && !day.partnerCheckedIn) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      {open ? (
        <button type="button" className={`${linkButton} justify-start! px-0!`}
          aria-label={`${day.checkin ? "View check-in" : "Check in"} for ${long.format(noon(day.date))}`}
          onClick={() => edit({ checkin: day })}>
          {day.checkin ? "View check-in" : "Check in"}
        </button>
      ) : null}
      {day.partnerCheckedIn && data.partner ? (
        <p className={meta}>
          <span className={person.partner.text}>{data.partner.name}</span>{" "}
          <Check aria-hidden="true" className="inline h-3.5 w-3.5" /> Checked in
        </p>
      ) : null}
    </div>
  );
}

const RANGE_ID = "week-range";

/** A day's totals. My own focus time opens its sessions; the partner's is only a number. */
function DayTotals({ day, data, edit }: { day: WeekDay; data: StudyWeek; edit: (e: Editing) => void }) {
  const line = (name: string, t: WeekDay["tasks"]["me"]) => (t.total ? `${name} ${t.done}/${t.total}` : "");
  const tasks = [line(data.me.name, day.tasks.me), day.tasks.partner ? line(data.partner!.name, day.tasks.partner) : ""]
    .filter(Boolean)
    .join(" · ");
  const mine = day.focus.me ? `${data.me.name} ${focusText(day.focus.me)}` : "";
  const theirs = day.focus.partner && data.partner ? `${data.partner.name} ${focusText(day.focus.partner)}` : "";
  return (
    <>
      {tasks ? <p className={meta}>Tasks done: {tasks}</p> : null}
      {mine || theirs ? (
        <div className={`${meta} flex flex-wrap items-center gap-x-1.5`}>
          <span>Focused:</span>
          {mine && day.date <= data.today ? (
            <button type="button" aria-haspopup="dialog" className={`${linkButton} justify-start! px-0! underline`}
              aria-label={`${mine}, your sessions on ${long.format(noon(day.date))}`}
              onClick={() => edit({ focus: day.date })}>
              {mine}
            </button>
          ) : mine ? <span>{mine}</span> : null}
          {mine && theirs ? <span aria-hidden="true" className="lg:hidden">·</span> : null}
          {theirs ? <span>{theirs}</span> : null}
        </div>
      ) : null}
    </>
  );
}

/** My own sessions on one day, so a wrong one can be removed afterwards. */
function FocusDaySheet({ date, onClose }: { date: string; onClose: () => void }) {
  const { data, error, isError, refetch } = useStudyToday(date);
  const list = useRef<HTMLDivElement>(null);
  const count = data?.me.focus.length;
  // A removed row takes the focus with it.
  useEffect(() => {
    if (document.activeElement === document.body) list.current?.focus();
  }, [count]);
  return (
    <Sheet title={`Focus, ${formatDay(date)}`} onClose={onClose} fallbackFocusId={RANGE_ID}>
      <div ref={list} tabIndex={-1}>
        {!data ? (
          isError ? (
            <LoadError bare message={errorText(error, "Couldn't load your sessions.")} onRetry={() => void refetch()} />
          ) : (
            <Loading label="Loading your sessions" />
          )
        ) : data.me.focus.length ? (
          <EntryList entries={data.me.focus} tasks={[...data.me.tasks, ...data.me.carry]} tracks={data.me.tracks} />
        ) : (
          <p className="py-2 text-base text-muted-foreground">No sessions on this day.</p>
        )}
      </div>
    </Sheet>
  );
}

/** My own week in plain words. Nothing is compared and nothing is scored. */
function Recap({ data }: { data: StudyWeek }) {
  const days = data.days.filter((d) => d.date <= data.today);
  if (!days.length) return null;
  const sum = (of: (d: WeekDay) => number) => days.reduce((n, d) => n + of(d), 0);
  const done = sum((d) => d.tasks.me.done);
  const minutes = sum((d) => d.tasks.me.doneMinutes);
  const blocks = sum((d) => d.blocks.filter((b) => b.userId === data.me._id && b.done).length);
  const checked = sum((d) => (d.checkin ? 1 : 0));
  const hours = Math.round(sum((d) => d.checkin?.hours ?? 0) * 100) / 100;
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const lines = [
    done ? `You finished ${count(done, "task")}, about ${hoursText(minutes)} of planned work.` : "",
    blocks ? `You completed ${count(blocks, "planned block")}.` : "",
    checked ? `You checked in on ${count(checked, "day")}${hours ? ` and noted ${hours} study hours` : ""}.` : "",
  ].filter(Boolean);
  const past = data.days[6].date < data.today;
  return (
    <section aria-labelledby="week-recap" className={card}>
      <h2 id="week-recap" className={heading}>{past ? "Your week" : "Your week so far"}</h2>
      <p className={meta}>Only you see this.</p>
      <p className="mt-2 text-base text-foreground">
        {lines.length ? lines.join(" ") : past ? "Nothing was recorded this week." : "Nothing recorded yet."}
      </p>
    </section>
  );
}

const NotePage = dynamic(() => import("./NotePage").then((m) => m.NotePage), {
  loading: () => <Loading label="Loading the note" />,
});

/** The week itself, or one of the notes views that live under it. */
export function WeekView() {
  const params = useSearchParams();
  const note = params.get("note");
  // Keyed by the note alone: an editor adds its own draft's name to the address as you type.
  if (note) return <NotePage key={noteOf(note)} id={note} />;
  return params.get("notes") === "all" ? <AllNotes /> : <WeekPlan />;
}

function WeekPlan() {
  const asked = mondayFrom(useSearchParams().get("from"));
  const { data, error, isError, isPlaceholderData, refetch } = useStudyWeek(asked);
  // The notes below the week are asked for along with it, not after it.
  useNotes();
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const still = useReducedMotion();

  if (!data) {
    return isError ? (
      <LoadError message={errorText(error, "Couldn't load the week.")} onRetry={() => void refetch()} />
    ) : (
      <Loading label="Loading the week" shape="block" count={7} className="grid grid-cols-7 gap-0.5 lg:gap-1.5" itemClassName="h-[60px] rounded-xl lg:h-56" />
    );
  }

  const inWeek = (date: string | null) => data.days.find((d) => d.date === date);
  const day = inWeek(picked) ?? inWeek(data.today) ?? data.days[0];
  const weekday = data.days.indexOf(day) + 1;
  const go = (from: string | null) =>
    window.history.pushState(null, "", `/study?tab=week${from ? `&from=${from}` : ""}`);
  const lists = data.days.map((d) => itemsOf(d, data, setEditing));
  const items = lists[weekday - 1];
  const nothing = lists.every((list) => list.length === 0);
  const range = `${formatDay(data.from)} – ${formatDay(addDays(data.from, 6))} ${addDays(data.from, 6).slice(0, 4)}`;
  const close = () => setEditing(null);

  return (
    <div className="space-y-3">
      {/* Phone: the week on one row, its buttons on the next. */}
      <div className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-1 lg:justify-start">
          <button type="button" className={linkButton} aria-label="Previous week" onClick={() => go(addDays(data.from, -7))}>
            <ChevronLeft aria-hidden="true" className="h-5 w-5" />
          </button>
          <h2 id={RANGE_ID} tabIndex={-1} className={`${heading} tabular-nums`} aria-live="polite">{range}</h2>
          <button type="button" className={linkButton} aria-label="Next week" onClick={() => go(addDays(data.from, 7))}>
            <ChevronRight aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
        <div className="flex gap-2 empty:hidden [&>button]:flex-1 [&>button]:whitespace-nowrap [&>button]:px-2! lg:[&>button]:flex-none lg:[&>button]:px-4!">
          {data.from !== mondayFrom(data.today) ? (
            <button type="button" className={button} onClick={() => { setPicked(null); go(null); }}>
              This week
            </button>
          ) : null}
          {data.joined ? (
            <>
              <button type="button" className={button} onClick={() => setEditing({ weekday })}>Add class</button>
              <button type="button" className={button} onClick={() => setEditing({})}>Add block</button>
            </>
          ) : null}
        </div>
      </div>

      {isError ? <StaleNote onRetry={() => void refetch()} /> : null}
      {nothing ? <p className={meta}>Nothing planned this week.</p> : null}

      <div className={`space-y-3 ${isPlaceholderData ? "opacity-60" : ""}`}>
        {/* Phone: seven days, then the chosen one. */}
        <div className="space-y-3 lg:hidden">
          <div role="group" aria-label="Days" className="grid grid-cols-7 gap-0.5">
            {data.days.map((d, i) => (
              <button key={d.date} type="button" aria-pressed={d === day}
                aria-current={d.date === data.today ? "date" : undefined}
                aria-label={`${long.format(noon(d.date))}${d.date === data.today ? ", today" : ""}, ${lists[i].length} planned`}
                onClick={() => setPicked(d.date)}
                className={`flex min-h-[60px] min-w-0 flex-col items-center justify-center rounded-xl border text-sm ${d === day ? "border-primary bg-primary/10 font-bold" : "border-transparent"}`}>
                <span className="text-muted-foreground">{short.format(noon(d.date))}</span>
                <span className={`tabular-nums text-foreground ${d.date === data.today ? "underline decoration-2 underline-offset-4" : ""}`}>
                  {Number(d.date.slice(8))}
                </span>
                <span aria-hidden="true" className={`mt-0.5 h-1.5 w-1.5 rounded-full ${lists[i].length ? "bg-primary" : ""}`} />
              </button>
            ))}
          </div>
          <motion.section key={day.date} aria-label={long.format(noon(day.date))} className={card}
            initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }}
            transition={{ duration: duration.fast, ease: ease.out }}>
            <h3 className="text-base font-semibold text-foreground">
              {long.format(noon(day.date))}{day.date === data.today ? " · Today" : ""}
            </h3>
            <DayTotals day={day} data={data} edit={setEditing} />
            {items.length ? <Agenda items={items} data={data} /> : <p className="py-2 text-base text-muted-foreground">Nothing planned.</p>}
            <CheckinLine day={day} data={data} edit={setEditing} />
          </motion.section>
        </div>

        {/* Desktop: the seven days side by side. */}
        <div className="hidden grid-cols-7 gap-1.5 lg:grid">
          {data.days.map((d, i) => (
            <section key={d.date} aria-label={long.format(noon(d.date))}
              className={`min-w-0 rounded-xl border bg-card p-2 ${d.date === data.today ? "border-primary" : "border-border"}`}>
              <h3 className="text-sm font-semibold text-foreground">
                {short.format(noon(d.date))} {Number(d.date.slice(8))}
                {d.date === data.today ? <span className="block text-primary">Today</span> : null}
              </h3>
              <DayTotals day={d} data={data} edit={setEditing} />
              {lists[i].length ? <Agenda items={lists[i]} data={data} compact /> : <p className={`${meta} py-2`}>Free</p>}
              <CheckinLine day={d} data={data} edit={setEditing} />
            </section>
          ))}
        </div>
        <NotesSection />
        <Recap data={data} />
      </div>

      {/* The day as it was when opened: a new week on screen must not take the sheet away. */}
      {editing && "checkin" in editing ? (
        <CheckinSheet date={editing.checkin.date} title={`Check-in, ${formatDay(editing.checkin.date)}`}
          checkin={editing.checkin.checkin} doneMinutes={editing.checkin.tasks.me.doneMinutes}
          focusMinutes={editing.checkin.focus.me}
          partner={data.partner?.name ?? null} onClose={close} />
      ) : null}
      {editing && "weekday" in editing ? (
        <ClassSheet slot={editing.slot} weekday={editing.weekday} data={data} onClose={close} />
      ) : null}
      {editing && "focus" in editing ? <FocusDaySheet date={editing.focus} onClose={close} /> : null}
      {editing && !("weekday" in editing) && !("checkin" in editing) && !("focus" in editing) ? (
        <BlockSheet block={editing.block} date={day.date} data={data} onClose={close} />
      ) : null}
    </div>
  );
}
