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

/** False when the browser would not keep it. */
export function keepDraft(id: string, draft: Draft | null): boolean {
  try {
    if (draft && isDirty(draft)) localStorage.setItem(prefix() + id, JSON.stringify(draft));
    else localStorage.removeItem(prefix() + id);
    return true;
  } catch {
    return false;
  }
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
