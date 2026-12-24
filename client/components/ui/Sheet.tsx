"use client";

import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { heading, linkButton } from "@/components/study/styles";
import { duration, ease } from "@/lib/motion";

// The parent unmounts a sheet to close it, so the exit plays on an inert copy left behind.
function leaveGhost(dialog: HTMLDialogElement) {
  if (!dialog.open || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = dialog.getBoundingClientRect();
  const scrim = document.createElement("div");
  scrim.inert = true;
  scrim.setAttribute("aria-hidden", "true");
  scrim.style.cssText = "position:fixed;inset:0;z-index:70;pointer-events:none;background:rgb(0 0 0/.4)";
  const panel = document.createElement("div");
  panel.className = dialog.className.replace("sheet ", "");
  if (dialog.dataset.theme) panel.dataset.theme = dialog.dataset.theme;
  panel.innerHTML = dialog.innerHTML;
  panel.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  panel.style.cssText = `position:absolute;margin:0;overflow:hidden;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`;
  scrim.append(panel);
  document.body.append(scrim);
  panel.scrollTop = dialog.scrollTop;
  const timing = { duration: duration.fast * 1000, easing: `cubic-bezier(${ease.in})`, fill: "forwards" as const };
  panel.animate({ transform: "translateY(16px)" }, timing);
  scrim.animate({ opacity: 0 }, timing).onfinish = () => scrim.remove();
}

/** A modal sheet. Mount it to open it; focus goes back to whatever opened it. */
export function Sheet({
  title,
  onClose,
  fallbackFocusId,
  theme,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Focused on close when the opening control no longer exists. */
  fallbackFocusId?: string;
  /** For the few sheets that stay dark in both themes. */
  theme?: "dark";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Typed text is not thrown away by a stray Escape or a tap beside the sheet.
  const dirty = useRef(false);
  const pressedOutside = useRef(false);

  useLayoutEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog?.showModal();
    return () => {
      if (dialog) leaveGhost(dialog);
      dialog?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
      else if (fallbackFocusId) document.getElementById(fallbackFocusId)?.focus({ preventScroll: true });
    };
  }, [fallbackFocusId]);

  // The page behind stays put.
  useEffect(() => {
    const before = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = before;
    };
  }, []);

  const dismiss = () => {
    // A form that stays open after saving marks itself with data-unsaved instead.
    const marked = ref.current?.querySelector("[data-unsaved]");
    const unsaved = marked ? ref.current?.querySelector('[data-unsaved="true"]') : dirty.current;
    if (!unsaved || window.confirm("Close without saving what you typed?")) onClose();
  };

  return (
    <dialog
      ref={ref}
      data-theme={theme}
      aria-labelledby={titleId}
      onInput={() => {
        dirty.current = true;
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        dismiss();
      }}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onClose={() => {
        if (!ref.current?.open) onClose();
      }}
      onPointerDown={(e) => {
        pressedOutside.current = e.target === ref.current;
      }}
      onClick={(e) => {
        if (e.target === ref.current && pressedOutside.current) dismiss();
      }}
      className="sheet m-auto mb-0 max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl border border-border bg-card p-0 text-left text-foreground sm:mb-auto sm:rounded-2xl"
    >
      <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="sticky top-0 z-10 -mx-4 -mt-4 mb-2 flex items-center justify-between gap-3 bg-card px-4 pt-4 pb-1">
          <h2 id={titleId} className={heading}>
            {title}
          </h2>
          <button type="button" className={linkButton} onClick={dismiss} aria-label="Close">
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
