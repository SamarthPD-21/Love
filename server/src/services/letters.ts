import { Letter } from "../models/Letter";

/** A letter as anyone may be shown it: while it is locked, nothing of what is inside. */
export function sealLocked(letter: any) {
  if (letter.isUnlocked) return letter;
  return { ...letter.toJSON(), content: "[Encrypted Letter Content. Unlocks soon! 🤫]", photos: [], voiceNote: "", songLink: "" };
}

/** How the recording kept for a letter is named. Nothing else links a voice note under this title. */
export const RECORDING_TITLE = 'Voice attachment in letter: "';

/** Whether anyone may see inside: unlocked, or its date has passed whether or not anyone has read it since. */
export const isOpen = (letter: { isUnlocked?: boolean; unlockType?: string; unlockDate?: Date | null }) =>
  !!letter.isUnlocked || (letter.unlockType === "date" && !!letter.unlockDate && letter.unlockDate <= new Date());

/**
 * The voice notes `viewerId` may hear: none from someone else's locked letter. One whose letter is
 * gone is left to whoever recorded it. Without a viewer, only what both may hear.
 * Call after reading the notes: a letter is always saved before its recording.
 */
export async function audible<T extends { letterId?: unknown; userId: unknown; title?: string; audioUrl: string }>(
  relationshipId: unknown,
  notes: T[],
  viewerId?: unknown
): Promise<T[]> {
  const letters = await Letter.find({ relationshipId }).select("userId isUnlocked unlockType unlockDate voiceNote").lean();
  const byId = new Map(letters.map((letter) => [String(letter._id), letter]));
  const viewers = (id: unknown) => !!viewerId && String(id) === String(viewerId);
  return notes.filter((note) => {
    if (!note.letterId) return true;
    const letter = byId.get(String(note.letterId));
    if (!letter) return viewers(note.userId);
    // The letter decides which recording it carries; one it has dropped is its author's alone.
    const dropped =
      !!note.title?.startsWith(RECORDING_TITLE) &&
      String(note.userId) === String(letter.userId) &&
      note.audioUrl !== letter.voiceNote;
    return dropped ? viewers(note.userId) : isOpen(letter) || viewers(letter.userId);
  });
}
