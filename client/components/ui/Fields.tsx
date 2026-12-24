"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The fields of a form that closes or clears once saved: locked while the save is on its way,
 * so nothing typed then is thrown away. If it fails, focus goes back where it was.
 */
export function Fields({ saving, className = "", children }: { saving: boolean; className?: string; children: ReactNode }) {
  const last = useRef<HTMLElement | null>(null);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !saving) {
      const at = document.activeElement;
      if (!at || at === document.body || at.tagName === "DIALOG") last.current?.focus({ preventScroll: true });
    }
    was.current = saving;
  }, [saving]);
  return (
    <fieldset disabled={saving} className={`min-w-0 ${className}`} onFocus={(e) => { last.current = e.target as HTMLElement; }}
      // Focus moved somewhere else on purpose: don't pull it back later.
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) last.current = null; }}>
      {children}
    </fieldset>
  );
}

/** Why the form can't be sent yet: a recording or an upload inside it would be left behind. */
export const pendingIn = (form: EventTarget) => (form as HTMLElement).querySelector<HTMLElement>("[data-pending]")?.dataset.pending;
