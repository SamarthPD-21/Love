"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LayoutGroup } from "framer-motion";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import { addDays, mondayFrom, useStudyProgress, type ProgressDay, type ProgressPerson } from "@/lib/study";
import { card, formatDay, heading, person, type Who } from "./styles";
import styles from "./ProgressCard.module.css";

const muted = "text-xs text-muted-foreground";
const preference = "study.progress.view";
const modes = [{ id: "daily", label: "Daily" }, { id: "yearly", label: "Yearly" }];
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

function duration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

function detail(day: ProgressDay) {
  return `${formatDay(day.date)} ${day.date.slice(0, 4)} · ${duration(day.minutes)} · ${day.tasks} task${day.tasks === 1 ? "" : "s"} finished`;
}

function scaleStep(max: number) {
  return [5, 10, 15, 30, 60, 120, 180, 240].find((step) => step * 3 >= max) ?? Math.ceil(max / 180) * 60;
}

type PlotProps = {
  days: ProgressDay[];
  today: string;
  who: Who;
  select: (day: ProgressDay) => void;
};

function Daily({ days, who, select, step }: PlotProps & { step: number }) {
  const best = days.reduce((a, b) => a.minutes > b.minutes ? a : b);
  return (
    <div className="pt-3">
      <div className="relative ml-[46px] mr-3 flex h-[128px] border-b border-border">
        {[1, 2, 3].map((n) => (
          <div key={n} aria-hidden className="pointer-events-none absolute inset-x-0 border-t border-border/60"
            style={{ bottom: `${n * 100 / 3}%` }}>
            <span className={`absolute right-full -translate-y-1/2 pr-2 whitespace-nowrap ${muted}`}>
              {step * n % 60 ? `${step * n} min` : `${step * n / 60} h`}
            </span>
          </div>
        ))}
        {days.map((day, i) => (
          <button key={day.date} type="button" aria-label={detail(day)} aria-current={i === 13 ? "date" : undefined}
            onFocus={() => select(day)} onClick={() => select(day)} onMouseEnter={() => select(day)}
            className={`relative flex min-w-0 flex-1 items-end justify-center rounded-t-[4px] hover:bg-muted focus-visible:outline-2 ${i === 13 ? "bg-muted" : ""}`}>
            <span className={`${person[who].fill} ${styles.bar} w-[calc(100%-2px)] max-w-[10px] rounded-t-[4px]`}
              style={{ height: `${day.minutes * 100 / (3 * step)}%` }} />
            {i === 0 || i === 13 ? (
              <span className={`absolute top-full mt-1 whitespace-nowrap ${i ? "right-[-10px] text-xs font-semibold" : `left-0 ${muted}`}`}>
                {i ? "Today" : formatDay(day.date)}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <p className={`mt-8 ${muted}`}>{best.minutes ? `Best day · ${formatDay(best.date)} · ${duration(best.minutes)}` : "Save focus time to fill the bars."}</p>
    </div>
  );
}

const levels = [
  "border border-border bg-muted",
  "[--light:75%] [--shade:66%]",
  "[--light:50%] [--shade:46%]",
  "[--light:25%] [--shade:24%]",
  "[--light:0%] [--shade:0%]",
];
const thresholds = [0, 1, 30, 60, 120];

function cell(who: Who, minutes: number) {
  const level = thresholds.filter((n) => minutes >= n).length - 1;
  return `rounded-[4px] ${levels[level]} ${level ? `${person[who].fill} ${styles.level}` : ""}`;
}

function calendar(year: number, days: ProgressDay[]) {
  const totals = new Map(days.map((day) => [day.date, day]));
  const result: ProgressDay[] = [];
  for (let date = `${year}-01-01`; date <= `${year}-12-31`; date = addDays(date, 1)) {
    result.push(totals.get(date) ?? { date, minutes: 0, tasks: 0 });
  }
  return result;
}

function Yearly({ days, who, today, select }: PlotProps) {
  const first = days[0].date;
  const offset = (Date.parse(first) - Date.parse(mondayFrom(first)!)) / 86_400_000;
  const end = days.findIndex((day) => day.date === today);
  const last = end < 0 ? days.length - 1 : end;
  const [active, setActive] = useState<number | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  // Below xl the year is two halves, one under the other, each from its own first column.
  const july = days.findIndex((day) => day.date.endsWith("-07-01"));
  const julyOffset = (offset + july) % 7;
  const columns = Math.ceil(Math.max(offset + july, julyOffset + days.length - july) / 7);

  function place(index: number, header = false) {
    const second = index >= july;
    const column = Math.floor((second ? julyOffset + index - july : offset + index) / 7) + 2;
    const row = (header ? 1 : (offset + index) % 7 + 2) + (second ? 8 : 0);
    return {
      "--c": column, "--r": row,
      "--cx": Math.floor((offset + index) / 7) + 2, "--rx": header ? 1 : (offset + index) % 7 + 2,
    } as CSSProperties;
  }
  const placed = "[grid-column:var(--c)] [grid-row:var(--r)] xl:[grid-column:var(--cx)] xl:[grid-row:var(--rx)]";

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const steps: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    const step = steps[event.key];
    if (!step) return;
    event.preventDefault();
    const next = Math.min(last, Math.max(0, index + step));
    grid.current?.querySelector<HTMLButtonElement>(`[data-index="${next}"]`)?.focus();
  }

  return (
    <>
      <div ref={grid} role="group" aria-label="Focus calendar. Use arrow keys to move by day or week."
        style={{ "--n": columns } as CSSProperties}
        className="grid grid-cols-[auto_repeat(var(--n),minmax(0,1fr))] xl:grid-cols-[auto_repeat(54,minmax(0,1fr))]">
        {[2, 4, 6, 10, 12, 14].map((row) => (
          // No height of their own, so a letter never stretches its row of cells.
          <span key={row} aria-hidden style={{ gridColumn: 1, gridRow: row }}
            className={`flex h-0 items-center self-center pr-1 leading-none ${muted} ${row > 8 ? "xl:hidden" : ""}`}>
            {["M", "W", "F"][(row % 8) / 2 - 1]}
          </span>
        ))}
        {days.map((day, i) => {
          const month = Number(day.date.slice(5, 7)) - 1;
          return (
            <div className="contents" key={day.date}>
              {day.date.endsWith("-01") ? (
                <span aria-hidden style={place(i, true)}
                  className={`whitespace-nowrap ${month >= 6 ? "pt-2 xl:pt-0" : ""} ${placed} ${muted}`}>
                  {months[month]}
                </span>
              ) : null}
              {i > last ? (
                <span style={place(i)} className={`m-px aspect-square rounded-[4px] border border-dashed border-border xl:m-[1.5px] ${placed}`} />
              ) : (
                <button type="button" style={place(i)} tabIndex={i === (active ?? last) ? 0 : -1} data-index={i}
                  aria-label={detail(day)} aria-current={i === end ? "date" : undefined}
                  onKeyDown={(e) => move(e, i)}
                  onFocus={() => { setActive(i); select(day); }}
                  onClick={() => { setActive(i); select(day); }} onMouseEnter={() => select(day)}
                  className={`aspect-square min-w-0 rounded-[5px] p-px xl:p-[1.5px] hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 ${placed}`}>
                  <span className={`block size-full ${cell(who, day.minutes)} ${i === end ? "ring-1 ring-foreground ring-offset-1 ring-offset-card" : ""}`} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${muted}`}>
        Minutes
        {thresholds.map((n) => (
          <span key={n} className="flex items-center gap-1">
            <span className={`size-3 ${cell(who, n)}`} />{n}{n ? "+" : ""}
          </span>
        ))}
        {end >= 0 && <span className="flex items-center gap-1"><span className="size-3 rounded-[3px] border border-dashed border-border" />Ahead</span>}
      </div>
    </>
  );
}

function PersonGraph({ data, who, today, year, step }: {
  data: ProgressPerson; who: Who; today: string; year: number | null; step: number;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const days = year ? calendar(year, data.days) : data.recent;
  const shown = days.find((day) => day.date === (selected ?? today)) ?? days[days.length - 1];
  const props = { days, today, who, select: (day: ProgressDay) => setSelected(day.date) };
  const name = who === "me" ? `You · ${data.name}` : data.name;
  const { minutes, daysStudied, longestRun, currentRun } = data.stats;
  const total = data.recent.reduce((sum, day) => sum + day.minutes, 0);
  const average = Math.round(total / data.recent.length);
  const summary = year
    ? `In ${year}, ${duration(minutes)} of focus over ${daysStudied} days. Longest run in ${year} was ${longestRun} days. Current run is ${currentRun} days across years.`
    : `${duration(total)} of focus over the last 14 days, averaging ${average} minutes per day.`;

  return (
    <section aria-label={name} className="min-w-0 space-y-3 text-sm text-foreground tabular-nums">
      <h3 className="flex items-center gap-2 font-semibold">
        <span className={`size-[9px] shrink-0 rounded-full ${person[who].fill}`} />
        <span className="min-w-0 break-words">{name}</span>
      </h3>
      <p className="sr-only">{summary}</p>
      {year ? (
        <>
          <dl className="grid grid-cols-2 gap-2 xl:grid-cols-4">
            {[
              ["Focus time", minutes >= 60 ? duration(minutes) : `0 h ${minutes} min`],
              ["Days studied", daysStudied],
              [`Longest run in ${year}`, longestRun],
              ["Current run · all years", currentRun],
            ].map(([label, value], i) => (
              <div key={label}>
                <dt className={muted}>{label}</dt>
                <dd className="font-semibold">{value}{i >= 2 ? (value === 1 ? " day" : " days") : ""}</dd>
              </div>
            ))}
          </dl>
          {!minutes && <p className={muted}>Saved focus time fills the calendar.</p>}
          <Yearly {...props} />
        </>
      ) : (
        <>
          <p><strong>{duration(total)}</strong> in 14 days <span className={muted}>· {average} min/day on average</span></p>
          <Daily {...props} step={step} />
        </>
      )}
      <p className="-mx-2 rounded-lg bg-muted px-2 py-2 text-xs">{detail(shown)}</p>
      <details>
        <summary className={`min-h-[44px] cursor-pointer py-3 ${muted}`}>Show as a list</summary>
        <ul className={`max-h-[240px] space-y-1 overflow-y-auto ${muted}`}>
          {days.filter((day) => day.date <= today).map((day) => <li key={day.date}>{detail(day)}</li>)}
        </ul>
      </details>
    </section>
  );
}

export function ProgressCard({ paired }: { paired: boolean }) {
  const [mode, setMode] = useState(() => {
    try {
      return localStorage.getItem(preference) === "yearly" ? "yearly" : "daily";
    } catch {
      return "daily";
    }
  });
  const [year, setYear] = useState<number | null>(null);
  const yearly = mode === "yearly";
  const { data, isError, isPlaceholderData, refetch } = useStudyProgress(yearly ? year : null);
  const retry = () => void refetch();

  function switchView(id: string) {
    setMode(id);
    try { localStorage.setItem(preference, id); } catch { /* Keep the choice for this visit. */ }
  }

  const current = Number(data?.today.slice(0, 4));
  const recent = data ? [...data.me.recent, ...(data.partner?.recent ?? [])] : [];
  const step = scaleStep(Math.max(0, ...recent.map((day) => day.minutes)));
  const nav = "grid size-[44px] place-items-center rounded-full hover:bg-muted disabled:opacity-40";
  const height = yearly ? "min-h-[470px] xl:min-h-[370px]" : "min-h-[370px]";

  return (
    <section className={`${card} min-w-0 space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={heading}>Progress</h2>
        <LayoutGroup id="study-progress">
          <SegmentedControl items={modes} activeId={mode} onChange={switchView} quiet
            className="w-fit [&_button]:text-sm" />
        </LayoutGroup>
      </div>
      {!data ? (
        isError ? <LoadError bare message="Couldn’t load progress." onRetry={retry} /> : (
          <div className={paired ? `grid gap-6 lg:grid-cols-2 ${yearly ? "xl:grid-cols-1" : ""}` : ""}>
            <div className={height}><Loading label="Loading progress" /></div>
            {paired && <div className={height} aria-hidden><Loading label="" /></div>}
          </div>
        )
      ) : (
        <>
          {isError && <StaleNote onRetry={retry} />}
          {yearly && (
            <div className="flex items-center justify-center gap-3 text-foreground">
              <button type="button" className={nav} aria-label="Previous year" disabled={isPlaceholderData || data.year <= data.firstYear}
                onClick={() => setYear(data.year - 1)}><ChevronLeft size={18} /></button>
              <span aria-live="polite" className="text-base font-semibold tabular-nums">{data.year}</span>
              <button type="button" className={nav} aria-label="Next year" disabled={isPlaceholderData || data.year >= current}
                onClick={() => setYear(data.year + 1 === current ? null : data.year + 1)}><ChevronRight size={18} /></button>
            </div>
          )}
          <div aria-busy={isPlaceholderData} className={`grid min-w-0 grid-cols-1 gap-6 ${data.partner ? (yearly ? "lg:grid-cols-2 xl:grid-cols-1" : "lg:grid-cols-2") : ""}`}>
            {(["me", "partner"] as const).map((who) => {
              const profile = data[who];
              return profile && (
                <PersonGraph key={`${profile._id}-${yearly ? data.year : "daily"}`} data={profile}
                  who={who} today={data.today} year={yearly ? data.year : null} step={step} />
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
