"use client";

import { useState } from "react";
import { errorText, useDeleteTrack, useSaveTrack, type Track } from "@/lib/study";
import { Sheet } from "@/components/ui/Sheet";
import { button, field, meta, primaryButton } from "./styles";

const NEW_NAME_ID = "study-new-track";

function TrackForm({ track }: { track?: Track }) {
  const [name, setName] = useState(track?.name ?? "");
  const [emoji, setEmoji] = useState(track?.emoji ?? "");
  const [confirming, setConfirming] = useState(false);
  const save = useSaveTrack();
  const remove = useDeleteTrack();
  const failure = save.error ?? remove.error;
  const changed = !track || name.trim() !== track.name || emoji.trim() !== track.emoji;
  const what = track ? track.name : "new track";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !changed || save.isPending) return;
    const nextEmoji = emoji.trim();
    save.mutate(
      track
        ? {
            id: track._id,
            // Only changed fields are sent.
            name: name.trim(),
            ...(nextEmoji !== track.emoji && { emoji: nextEmoji }),
          }
        : { name: name.trim(), ...(nextEmoji && { emoji: nextEmoji }) },
      {
        onSuccess: () => {
          if (track) return;
          setName("");
          setEmoji("");
        },
      },
    );
  }

  return (
    <form onSubmit={submit} data-unsaved={track ? changed : !!(name || emoji)} className="space-y-2 border-t border-border py-3">
      <div className="flex gap-2">
        <input type="text" aria-label={`Emoji for ${what}`} placeholder="📘" maxLength={16}
          className={`${field} w-[64px]! shrink-0 text-center`} value={emoji} onChange={(e) => setEmoji(e.target.value)} />
        <input type="text" id={track ? undefined : NEW_NAME_ID} aria-label={`Name of ${what}`} placeholder="New track"
          maxLength={80}
          className={field} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {track && confirming ? (
          <>
            <p className={`${meta} w-full`}>Tasks in this track stay, without a track.</p>
            <button type="button" className={`${button} text-destructive!`} disabled={remove.isPending}
              onClick={() => {
                // This row is about to go, so move focus somewhere that stays.
                document.getElementById(NEW_NAME_ID)?.focus();
                remove.mutate(track._id);
              }}>
              Delete {track.name}
            </button>
            <button type="button" className={button} autoFocus onClick={() => setConfirming(false)}>
              Keep it
            </button>
          </>
        ) : (
          <>
            {track ? (
              <button type="button" className={`${button} text-destructive!`} onClick={() => setConfirming(true)}>
                Delete<span className="sr-only"> {track.name}</span>
              </button>
            ) : null}
            {changed ? (
              <button type="submit" className={primaryButton} disabled={!name.trim() || save.isPending}>
                {track ? "Save" : "Add track"}
              </button>
            ) : null}
          </>
        )}
      </div>
      {failure ? <p role="alert" className="text-sm text-destructive">{errorText(failure)}</p> : null}
    </form>
  );
}

export function TracksSheet({ tracks, onClose }: { tracks: Track[]; onClose: () => void }) {
  return (
    <Sheet title="Tracks" onClose={onClose}>
      <p className={`${meta} mb-2`}>Group tasks by subject.</p>
      {[...tracks].sort((a, b) => a.sort - b.sort).map((t) => (
        <TrackForm key={t._id} track={t} />
      ))}
      <TrackForm />
    </Sheet>
  );
}
