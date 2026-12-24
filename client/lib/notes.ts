import { keepPreviousData, useQuery } from "@tanstack/react-query";
import axios from "axios";
import api from "@/lib/api";
import { getStoredToken } from "@/lib/auth";
import { accountOf } from "@/lib/session";

export const NOTE_TITLE = 120;
export const NOTE_BODY = 20_000;

export type NoteSummary = {
  _id: string; title: string; preview: string; pinned: boolean; version: number;
  updatedBy: string; updatedAt: string;
};
export type Note = NoteSummary & { body: string; createdBy: string; createdAt: string };
type Person = { _id: string; name: string };
type Names = { me: Person; partner: Person | null };
export type NoteList = Names & { joined: boolean; total: number; notes: NoteSummary[] };
export type OneNote = Names & { note: Note };

export const notesKey = ["study", "notes"] as const;
export const noteKey = (id: string) => [...notesKey, "one", id] as const;

export const statusOf = (error: unknown) => (axios.isAxiosError(error) ? error.response?.status : undefined);
/** The note as it now stands, sent back when a change started from an older one. */
export const currentIn = (error: unknown) =>
  axios.isAxiosError<{ note?: Note }>(error) && error.response?.status === 409 ? error.response.data.note : undefined;

export function useNotes(q = "") {
  return useQuery({
    queryKey: [...notesKey, "list", q],
    queryFn: async () =>
      (await api.get<{ data: NoteList }>("/study/notes", { params: q ? { q } : undefined })).data.data,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

export function useNote(id: string, watching: boolean) {
  return useQuery({
    queryKey: noteKey(id),
    queryFn: async () => (await api.get<{ data: OneNote }>(`/study/notes/${id}`)).data.data,
    enabled: watching && id !== "new",
    retry: (count, error) => statusOf(error) !== 404 && count < 2,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

// Unsaved text is kept on this device under the account that typed it.
export type Draft = {
  title: string;
  body: string;
  /** What the edit started from; null for a note that is not saved yet. */
  base: { title: string; body: string; version: number; pinned: boolean } | null;
  /** Names the new note this text is being saved as, so trying again cannot make two. */
  requestId?: string;
};

const prefix = () => `love.note.${accountOf(getStoredToken()) ?? ""}.`;
export const isDirty = ({ title, body, base }: Draft) => title !== (base?.title ?? "") || body !== (base?.body ?? "");

export function readDraft(id: string): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(prefix() + id) ?? "null");
    return typeof draft?.title === "string" && typeof draft?.body === "string" ? draft : null;
  } catch {
    return null;
  }
}

/** A draft is kept under its note's id and, after "~", the editor that wrote it. Older ones have the id alone. */
export const noteOf = (draftId: string) => draftId.split("~")[0];

/**
 * One editor's place for its unsaved text: it only ever writes there. The draft it opened is moved in
 * unless a live editor still holds it (it holds a lock on its place), and then it is left as it is.
 */
export function draftSlot(asked: string) {
  const note = noteOf(asked);
  const mine = `${note}~${crypto.randomUUID()}`;
  // Which draft this tab had last, for the plain address of a note.
  const last = () => `love.slot.${prefix()}${note}`;
  const stored = (at: string) => {
    try {
      return localStorage.getItem(prefix() + at);
    } catch {
      return null;
    }
  };
  let previous: string | null = null;
  try {
    previous = sessionStorage.getItem(last());
  } catch {}
  // An address with "~" names one draft ("new~" is the old draft kept under "new" alone).
  const named = asked === note ? null : asked.replace(/~$/, "");
  const from =
    (named ?? [previous, note, ...drafts().map((d) => d.id).filter((id) => noteOf(id) === note)].find((id) => id && readDraft(id))) ||
    null;
  const first = from ? readDraft(from) : null;
  const text = from ? stored(from) : null;
  let moved = false;
  let written = false;
  // With no locks: where this editor's text is stored, so it can be put back if another one takes it.
  let holding = from && text !== null ? { at: from, text } : null;
  /** With no locks, the opened draft is removed once it is replaced, if nothing has changed it. */
  const dropOpened = () => {
    if (!navigator.locks && from && text !== null && stored(from) === text) localStorage.removeItem(prefix() + from);
  };
  const remember = () => {
    try {
      sessionStorage.setItem(last(), mine);
    } catch {}
  };
  return {
    mine,
    first,
    /** The address named one draft and it has gone: no other is shown in its place. */
    missing: named !== null && !first,
    /** After a save or a discard. */
    end() {
      holding = null;
      try {
        localStorage.removeItem(prefix() + mine);
        dropOpened();
      } catch {}
    },
    /** Holds this editor's place while it is on screen and takes over the opened draft if it is free. */
    hold(onMoved: () => void) {
      if (!navigator.locks) {
        const putBack = (e: StorageEvent) => {
          if (holding && e.key === prefix() + holding.at && e.newValue === null) {
            try {
              localStorage.setItem(e.key, holding.text);
            } catch {}
          }
        };
        window.addEventListener("storage", putBack);
        return () => window.removeEventListener("storage", putBack);
      }
      let release = () => {};
      void navigator.locks.request(prefix() + mine, () => new Promise<void>((done) => { release = done; }));
      if (from && !moved) {
        void navigator.locks.request(prefix() + from, { ifAvailable: true }, (lock) => {
          if (!lock || text === null || stored(from) !== text) return;
          try {
            if (!written) localStorage.setItem(prefix() + mine, text);
            localStorage.removeItem(prefix() + from);
          } catch {
            return;
          }
          moved = true;
          if (!written) {
            remember();
            onMoved();
          }
        });
      }
      return () => release();
    },
    /** False when the browser would not keep it. */
    keep(draft: Draft): boolean {
      written = true;
      try {
        if (!isDirty(draft)) {
          holding = null;
          localStorage.removeItem(prefix() + mine);
          dropOpened();
          return true;
        }
        // The opened draft is still someone else's: two texts must not be saved as one new note.
        if (!moved && draft.requestId && draft.requestId === first?.requestId) delete draft.requestId;
        const kept = JSON.stringify(draft);
        localStorage.setItem(prefix() + mine, kept);
        holding = { at: mine, text: kept };
        dropOpened();
        remember();
        return true;
      } catch {
        return false;
      }
    },
  };
}

export function drafts(): { id: string; title: string }[] {
  try {
    const start = prefix();
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(start))
      .map((key) => key.slice(start.length))
      .map((id) => ({ id, title: readDraft(id)?.title ?? "" }));
  } catch {
    return [];
  }
}
