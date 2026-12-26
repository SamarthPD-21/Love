"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Envelope } from "@/components/letters/Envelope";
import { format } from "date-fns";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import { lettersQuery } from "@/lib/rooms";
import type { Letter } from "@/types";

interface PopulatedLetter extends Omit<Letter, "userId"> {
  userId: {
    _id: string;
    name: string;
    avatar?: string;
  };
}

export default function LettersPage() {
  const [filter, setFilter] = useState<"all" | "unlocked" | "locked">("all");

  const { data, isLoading, isLoadingError, isRefetchError, refetch } = useQuery(lettersQuery);

  const letters: PopulatedLetter[] = data ?? [];

  const getUnlockInfo = (letter: PopulatedLetter) => {
    if (letter.unlockType === "date" && letter.unlockDate) {
      return `Unlocks on ${format(new Date(letter.unlockDate), "MMM d, yyyy")}`;
    }
    if (letter.unlockType === "event" && letter.unlockEvent) {
      return `Unlocks after: ${letter.unlockEvent}`;
    }
    return "Sealed until you open it";
  };

  const filteredLetters = letters.filter((l: PopulatedLetter) => {
    if (filter === "unlocked") return l.isUnlocked;
    if (filter === "locked") return !l.isUnlocked;
    return true;
  });

  return (
    <>
      <div className="space-y-6">
        {/* Filters and the write button */}
        <div className="flex flex-col-reverse gap-2 border-b border-border pb-px sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-x-6">
            {(["all", "unlocked", "locked"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setFilter(t)}
                className={`min-h-[44px] py-2 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all ${
                  filter === t
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {t} {data && `(${letters.filter((l: PopulatedLetter) => t === "all" ? true : t === "unlocked" ? l.isUnlocked : !l.isUnlocked).length})`}
              </button>
            ))}
          </div>
          <Link
            href="/letters/new"
            className="btn-primary w-full sm:mb-2 sm:w-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Write Letter</span>
          </Link>
        </div>

        {/* Letters Grid */}
        {isRefetchError && <StaleNote onRetry={() => refetch()} />}
        {isLoading ? (
          <Loading label="Loading letters" shape="envelope" count={4} className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-12 pt-4 pb-8" />
        ) : isLoadingError ? (
          <LoadError message="Couldn't load your letters." onRetry={() => refetch()} />
        ) : filteredLetters.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center glass rounded-2xl border border-border/40 p-8 space-y-3">
            <span className="text-5xl">✉️</span>
            <h3 className="text-lg font-bold text-foreground">No letters found</h3>
            <p className="text-base text-muted-foreground max-w-sm">
              {filter !== "all"
                ? "No letters match this filter."
                : "No letters written yet. Leave a sweet surprise for later."}
            </p>
            {filter === "all" && (
              <Link
                href="/letters/new"
                className="btn-primary"
              >
                Write Your First Letter
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-12 pt-4 pb-8">
            {filteredLetters.map((letter: PopulatedLetter) => (
              <Envelope
                key={letter._id}
                title={letter.title}
                sender={letter.userId?.name || "Partner"}
                date={format(new Date(letter.createdAt), "MMMM d, yyyy")}
                isLocked={!letter.isUnlocked}
                unlockInfo={getUnlockInfo(letter)}
                href={`/letters/${letter._id}`}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
