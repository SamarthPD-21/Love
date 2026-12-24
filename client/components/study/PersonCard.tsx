import { formatDistanceToNow } from "date-fns";
import type { PracticeHandle, PracticePerson } from "@/lib/study";
import { ActivityGrid } from "./ActivityGrid";
import { card, heading, meta, person, platformName, type Who } from "./styles";

function HandleRow({ item }: { item: PracticeHandle }) {
  const numbers = [
    item.solved !== null ? `${item.solved} solved` : null,
    item.rating !== null ? `rating ${item.rating}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const updated = item.lastGoodAt
    ? `Updated ${formatDistanceToNow(new Date(item.lastGoodAt), { addSuffix: true })}.`
    : "";
  return (
    <li className="border-t border-border py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-[16px] font-semibold text-foreground">{platformName[item.platform]}</p>
        <p className={`${meta} break-all`}>{item.handle}</p>
      </div>
      <p className={meta}>{numbers || (item.ok === null ? "Fetching…" : "No numbers yet")}</p>
      {item.ok !== false && updated ? <p className={meta}>{updated}</p> : null}
      {item.ok === false ? (
        <p className="text-[13px] leading-5 text-foreground">
          <span className="font-semibold">Couldn&apos;t update.</span> {item.error?.replace(/\.?$/, ".")}
          {numbers ? " Showing the last good numbers." : ""} {updated}
          {!numbers && !item.lastGoodAt ? " The handle may be misspelt." : ""}
        </p>
      ) : null}
    </li>
  );
}

export function PersonCard({ data, who }: { data: PracticePerson; who: Who }) {
  const met = data.todayCount >= data.target;
  return (
    <section aria-label={`${data.name}'s practice`} className={`${card} min-w-0 space-y-3`}>
      <div>
        <h2 className={`${heading} break-words`}>
          <span className={person[who].text}>{data.name}</span>
        </h2>
        <p className="text-[16px] text-foreground tabular-nums">
          {data.todayCount} of {data.target} today{met ? " · target met" : ""}
        </p>
        <div aria-hidden="true" className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
          <div className={`h-full w-full origin-left transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${person[who].fill}`}
            style={{ transform: `scaleX(${Math.min(1, data.todayCount / Math.max(1, data.target))})` }} />
        </div>
      </div>

      {data.todaySolves.length > 0 ? (
        <ul>
          {data.todaySolves.map((s) => (
            <li key={`${s.platform}-${s.title}-${s.solvedAt}`} className="border-t border-border py-1">
              {s.url ? (
                <a href={s.url} target="_blank" rel="noopener noreferrer"
                  className="flex min-h-[44px] items-center break-words text-[16px] text-foreground underline underline-offset-2">
                  {s.title}
                </a>
              ) : (
                <p className="break-words py-2 text-[16px] text-foreground">{s.title}</p>
              )}
              <p className={meta}>
                {[platformName[s.platform], s.difficulty].filter(Boolean).join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className={meta}>No solves recorded today.</p>
      )}

      {data.handles.length > 0 ? (
        <ul>
          {data.handles.map((h) => (
            <HandleRow key={h.platform} item={h} />
          ))}
        </ul>
      ) : (
        <p className={meta}>No handles connected yet.</p>
      )}

      <ActivityGrid history={data.history} who={who} name={data.name} />
    </section>
  );
}
