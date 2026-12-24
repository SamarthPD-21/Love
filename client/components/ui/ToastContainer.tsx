"use client";

import { useLayoutEffect, useRef } from "react";
import { useToastStore, Toast } from "@/stores/useToastStore";
import { motion, AnimatePresence } from "framer-motion";
import { CheckCircle2, AlertCircle, Info, X, PartyPopper, Heart } from "lucide-react";
import { duration, ease } from "@/lib/motion";
import { cn } from "@/lib/utils";

export function ToastContainer() {
  const { toasts, dismissToast } = useToastStore();

  // A modal sheet sits in the browser's top layer; joining it keeps errors visible above the sheet.
  const stack = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = stack.current;
    if (!el?.showPopover) return;
    // Empty: stay up until the last toast has faded (onExitComplete).
    if (!toasts.length) return;
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
  }, [toasts]);

  return (
    <div ref={stack} popover="manual" role="status" className="toast-stack top-auto left-auto m-0 border-0 bg-transparent overflow-visible text-foreground fixed right-0 sm:right-6 z-[9999] flex flex-col gap-3 pointer-events-none max-w-sm w-full px-4 sm:px-0">
      <AnimatePresence
        onExitComplete={() => {
          if (!useToastStore.getState().toasts.length && stack.current?.matches(":popover-open")) stack.current.hidePopover();
        }}
      >
        {toasts.map((toast) => (
          <ToastCard
            key={toast.id}
            toast={toast}
            onClose={() => dismissToast(toast.id)}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}

function ToastCard({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const getStyles = () => {
    switch (toast.type) {
      case "success":
        return {
          borderClass: "border-l-4 border-l-emerald-500",
          icon: <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />,
          containerClass: "",
        };
      case "error":
        return {
          borderClass: "border-l-4 border-l-rose-500",
          icon: <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />,
          containerClass: "",
        };
      case "hug":
        return {
          borderClass: "border-l-4 border-l-primary",
          icon: <Heart className="w-5 h-5 text-primary fill-primary shrink-0" />,
          containerClass: "",
        };
      case "celebration":
        return {
          borderClass: "border-l-4 border-l-amber-400",
          icon: <PartyPopper className="w-5 h-5 text-amber-500 shrink-0" />,
          containerClass:
            "bg-gradient-to-r from-amber-50/90 via-pink-50/90 to-purple-50/90 dark:from-amber-950/40 dark:via-pink-950/40 dark:to-purple-950/40",
        };
      case "info":
      default:
        return {
          borderClass: "border-l-4 border-l-primary",
          icon: <Info className="w-5 h-5 text-primary shrink-0" />,
          containerClass: "",
        };
    }
  };

  const { borderClass, icon, containerClass } = getStyles();

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.14, ease: ease.in } }}
      transition={{ duration: duration.normal, ease: ease.out }}
      className={cn(
        "pointer-events-auto flex items-start gap-3 p-4 rounded-xl shadow-lg border border-border bg-card",
        borderClass,
        containerClass
      )}
    >
      {/* One icon: the notification's own emoji, else the type's. */}
      {toast.emoji ? <span className="text-xl shrink-0">{toast.emoji}</span> : icon}
      <div className="flex-1 min-w-0">
        <p className={cn(
          "leading-relaxed break-words",
          toast.type === "celebration"
            ? "text-sm font-bold text-foreground"
            : "text-sm font-semibold text-foreground"
        )}>
          {toast.message}
        </p>
      </div>
      <button
        onClick={onClose}
        className="-m-3 flex h-[44px] w-[44px] items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/55 transition-colors cursor-pointer shrink-0"
        aria-label="Dismiss Notification"
      >
        <X className="w-4 h-4" />
      </button>
    </motion.div>
  );
}
