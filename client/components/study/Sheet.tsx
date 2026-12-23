"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { heading, linkButton } from "./styles";

/** A modal sheet. Mount it to open it; focus goes back to whatever opened it. */
export function Sheet({
  title,
  onClose,
  fallbackFocusId,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Focused on close when the opening control no longer exists. */
  fallbackFocusId?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      else if (fallbackFocusId) document.getElementById(fallbackFocusId)?.focus();
    };
  }, [fallbackFocusId]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (!ref.current?.open) onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-auto mb-0 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-border bg-card p-0 text-foreground backdrop:bg-black/50 sm:mb-auto sm:rounded-3xl"
    >
      <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id={titleId} className={heading}>
            {title}
          </h2>
          <button type="button" className={linkButton} onClick={onClose} aria-label="Close">
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
