import type { PracticePerson } from "@/lib/study";
import { formatDay, meta, person, type Who } from "./styles";

const shade = (count: number) => (count >= 3 ? "opacity-100" : count === 2 ? "opacity-70" : "opacity-45");

export function ActivityGrid({ history, who, name }: { history: PracticePerson["history"]; who: Who; name: string }) {
  const active = history.filter((d) => d.count > 0);
  const solves = active.reduce((sum, d) => sum + d.count, 0);
  const summary = `${name}: ${solves} solved on ${active.length} of the last ${history.length} days.`;

  return (
    <div>
      <div role="img" aria-label={summary} className="grid max-w-[220px] grid-cols-7 gap-1">
        {history.map((d) => (
          <span key={d.date} title={`${formatDay(d.date)}: ${d.count} solved`}
            className="relative aspect-square overflow-hidden rounded-[4px] border border-border bg-muted">
            {d.count > 0 ? <span className={`absolute inset-0 ${person[who].fill} ${shade(d.count)}`} /> : null}
          </span>
        ))}
      </div>
      <details>
        <summary className={`flex min-h-[44px] cursor-pointer items-center ${meta}`}>
          Last 28 days as a list
        </summary>
        <p className={meta}>{summary}</p>
        <ul>
          {active.map((d) => (
            <li key={d.date} className={meta}>
              {formatDay(d.date)}: {d.count} solved
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
