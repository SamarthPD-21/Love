"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { useContestPlan, type Contest, type StudyPractice } from "@/lib/study";
import { button, card, formatMoment, heading, linkButton, meta, person, platformName } from "./styles";

const SHOWN = 1;

function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} h` : null, rest ? `${rest} min` : null].filter(Boolean).join(" ");
}

function ContestRow({ contest, me, partner }: { contest: Contest } & Pick<StudyPractice, "me" | "partner">) {
  const plan = useContestPlan();
  // Shows the choice at once; a failed save falls back to what the server has.
  const going = plan.isPending ? plan.variables.going : contest.going.includes(me._id);
  const theirs = partner !== null && contest.going.includes(partner._id);
  return (
    <li className="border-t border-border py-3">
      {contest.url ? (
        <a href={contest.url} target="_blank" rel="noopener noreferrer"
          className="flex min-h-[44px] items-center break-words text-base font-semibold text-foreground underline underline-offset-2">
          {contest.name}
        </a>
      ) : (
        <p className="break-words py-2 text-base font-semibold text-foreground">{contest.name}</p>
      )}
      <p className={meta}>
        {platformName[contest.platform]} · {formatMoment(contest.startsAt)} · {duration(contest.durationS)}
      </p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <p className={meta}>
          {going ? <span className={`font-semibold ${person.me.text}`}>You</span> : null}
          {going && theirs ? " and " : null}
          {theirs ? <span className={`font-semibold ${person.partner.text}`}>{partner.name}</span> : null}
          {going ? " are going" : theirs ? " is going" : "No one is going yet"}
        </p>
        <button type="button" aria-pressed={going} disabled={plan.isPending}
          className={`${button} ml-auto ${going ? "border-primary! text-primary!" : ""}`}
          onClick={() => plan.mutate({ id: contest._id, going: !going })}>
          <Check aria-hidden="true" className={`mr-1 inline h-4 w-4 ${going ? (plan.isPending ? "pop-in" : "") : "invisible"}`} />
          I&apos;m going
          <span className="sr-only"> to {contest.name}</span>
        </button>
      </div>
    </li>
  );
}

export function ContestList({ contests, me, partner }: Pick<StudyPractice, "contests" | "me" | "partner">) {
  const [all, setAll] = useState(false);
  const sorted = [...contests].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return (
    <section aria-labelledby="contests" className={card}>
      <h2 id="contests" className={heading}>Upcoming contests</h2>
      {sorted.length === 0 ? <p className={`${meta} mt-1`}>No upcoming contests.</p> : null}
      <ul className="mt-2">
        {(all ? sorted : sorted.slice(0, SHOWN)).map((c) => (
          <ContestRow key={c._id} contest={c} me={me} partner={partner} />
        ))}
      </ul>
      {sorted.length > SHOWN ? (
        <button type="button" className={`${linkButton} -ml-2`} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${sorted.length}`}
        </button>
      ) : null}
    </section>
  );
}
