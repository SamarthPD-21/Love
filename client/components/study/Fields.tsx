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
    <fieldset disabled={saving} className={`min-w-0 ${className}`} onFocus={(e) => { last.current = e.target as HTMLElement; }}>
      {children}
    </fieldset>
  );
}
