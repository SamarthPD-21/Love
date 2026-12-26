"use client";

import { motion } from "framer-motion";
import { spring } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useSoundEffects } from "@/hooks/useSoundEffects";

export interface SegmentItem {
  id: string;
  label: string;
  icon?: React.ElementType;
  /** How many things wait behind this tab. */
  count?: number;
}

interface SegmentedControlProps {
  items: SegmentItem[];
  activeId: string;
  onChange: (id: string) => void;
  /** A tab is being reached for: a pointer is down on it, or it has focus. */
  onIntent?: (id: string) => void;
  className?: string;
  /** No tap sound. */
  quiet?: boolean;
}

export function SegmentedControl({ items, activeId, onChange, onIntent, className, quiet }: SegmentedControlProps) {
  const { playSound } = useSoundEffects();

  return (
    <div
      className={cn(
        "flex w-full gap-1 rounded-full border border-border bg-muted p-1 sm:mx-auto sm:w-fit",
        className
      )}
    >
      {items.map((item) => {
        const isActive = activeId === item.id;
        const Icon = item.icon;

        return (
          <button
            key={item.id}
            type="button"
            onPointerDown={() => onIntent?.(item.id)}
            onFocus={() => onIntent?.(item.id)}
            aria-pressed={isActive}
            onClick={() => {
              if (!isActive) {
                if (!quiet) playSound("tap");
                onChange(item.id);
              }
            }}
            className={cn(
              "relative flex min-h-[44px] flex-1 sm:flex-none items-center justify-center whitespace-nowrap px-2 sm:px-4 py-2 text-sm font-medium transition-colors rounded-full z-10",
              isActive
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground/80 hover:bg-muted/40"
            )}
          >
            {isActive && (
              <motion.div
                layoutId="active-segment"
                className="absolute inset-0 bg-card rounded-full shadow-sm border border-border"
                transition={spring.control}
              />
            )}
            <span className="relative z-20 flex items-center gap-2">
              {Icon && <Icon className={cn("hidden w-4 h-4 sm:block", isActive ? "text-primary" : "text-muted-foreground")} />}
              {item.label}
              {!!item.count && (
                <span className="-ml-1 min-w-5 rounded-full bg-primary px-1 text-center text-xs font-bold leading-5 text-primary-foreground">
                  {item.count > 99 ? "99+" : item.count}
                  <span className="sr-only"> unread</span>
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
