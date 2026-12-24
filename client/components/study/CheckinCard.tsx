"use client";

import { useState } from "react";
import type { StudyToday } from "@/lib/study";
import { CheckinSheet } from "./CheckinSheet";
import { button, card, heading, meta } from "./styles";

/** The quiet end of the day. Offered from the evening; once written it can always be opened. */
export function CheckinCard({ day }: { day: StudyToday }) {
  const [open, setOpen] = useState(false);
  const written = day.me.checkin;
  if (!day.evening && !written && !open) return null;
  return (
    <section aria-labelledby="checkin-card" className={`${card} flex flex-wrap items-center justify-between gap-3`}>
      <div className="min-w-0">
        <h2 id="checkin-card" className={heading}>Your day</h2>
        <p className={meta}>{written ? "You checked in today." : "A few words before you stop, if you like."}</p>
      </div>
      <button type="button" className={button} onClick={() => setOpen(true)}>
        {written ? "View check-in" : "Check in"}
      </button>
      {open ? (
        <CheckinSheet
          date={day.date}
          title="Today's check-in"
          checkin={written}
          doneMinutes={day.me.tasks.filter((t) => t.done).reduce((sum, t) => sum + t.estMinutes, 0)}
          focusMinutes={day.me.focusMinutes}
          partner={day.partner?.name ?? null}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </section>
  );
}
