"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { ChevronLeft, Pin } from "lucide-react";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import { errorText } from "@/lib/study";
import { drafts, noteOf, useNotes, type NoteList, type NoteSummary } from "@/lib/notes";
import { button, card, field, formatMoment, heading, label, linkButton, meta } from "./styles";

export const NOTES_URL = "/study?tab=week&notes=all";
export const noteUrl = (id: string) => `/study?tab=week&note=${id}`;
/** Searching appears once the list is long enough to need it. */
const SEARCH_AFTER = 8;

/**
 * A link between views of this tab. Like the tabs it changes the address at once, without asking
 * the server for the page again.
 */
export function Jump({ href, onClick, ...props }: ComponentProps<"a"> & { href: string }) {
  return (
    <a {...props} href={href} onClick={(e) => {
      // A new tab or window is still the browser's to open.
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      onClick?.(e);
      window.history.pushState(null, "", href);
      window.scrollTo(0, 0);
    }} />
  );
}

/** The row last opened takes the focus again on the way back. */
let opened: string | null = null;
const refocus = (id: string) => (element: HTMLAnchorElement | null) => {
  if (element && opened === id) {
    opened = null;
    element.focus();
  }
};

export const editorName = (id: string, data: Pick<NoteList, "me" | "partner">) =>
  id === data.me._id ? "you" : (data.partner?.name ?? "your partner");

const rowStyle = "-mx-2 block min-h-[44px] rounded-lg px-2 py-2 hover:bg-muted/60";

function Row({ note, data, kept }: { note: NoteSummary; data: NoteList; kept: ReturnType<typeof drafts> }) {
  return (
    <li>
      <Jump href={noteUrl(note._id)} ref={refocus(note._id)} onClick={() => { opened = note._id; }} className={rowStyle}>
        <span className="flex items-start gap-1.5">
          {note.pinned ? <Pin role="img" aria-label="Pinned" className="mt-1 h-3.5 w-3.5 shrink-0 text-primary" /> : null}
          <span className="min-w-0 break-words text-base leading-6 text-foreground">{note.title}</span>
        </span>
        {note.preview ? <span className={`line-clamp-2 break-words ${meta}`}>{note.preview}</span> : null}
        <span className={`block ${meta}`}>
          {kept.length === 1 ? <span className="font-semibold text-primary">Unsaved draft · </span> : null}
          {editorName(note.updatedBy, data)} · {formatMoment(note.updatedAt)}
        </span>
      </Jump>
      {kept.length > 1 && kept.map((draft, index) => (
        <Jump key={draft.id} href={noteUrl(draft.id.includes("~") ? draft.id : `${draft.id}~`)}
          className={`${rowStyle} break-words pl-6 text-sm font-semibold text-primary`}>
          Unsaved draft {index + 1} · {draft.title || "Untitled note"}
        </Jump>
      ))}
    </li>
  );
}

/** Drafts of notes that are not in the list: new ones, and ones deleted since. */
function LooseDrafts({ kept }: { kept: { id: string; title: string }[] }) {
  return kept.map((draft) => (
    <li key={draft.id}>
      <Jump href={noteUrl(draft.id.includes("~") ? draft.id : `${draft.id}~`)} className={rowStyle}>
        <span className="block break-words text-base text-foreground">{draft.title || "Untitled note"}</span>
        <span className="block text-sm font-semibold text-primary">Unsaved draft</span>
      </Jump>
    </li>
  ));
}

function List({ data, notes, searching }: { data: NoteList; notes: NoteSummary[]; searching?: boolean }) {
  const kept = drafts();
  const listed = new Set(data.notes.map((n) => n._id));
  const all = data.notes.length === data.total;
  const loose = searching || !data.joined ? [] : kept.filter((d) => noteOf(d.id) === "new" || (all && !listed.has(noteOf(d.id))));
  if (!notes.length && !loose.length) {
    return (
      <p className="py-2 text-base text-muted-foreground">
        {searching ? "No note matches that." : "No notes yet. Both of you can read and change them."}
      </p>
    );
  }
  return (
    <ul className="divide-y divide-border">
      <LooseDrafts kept={loose} />
      {notes.map((note) => (
        <Row key={note._id} note={note} data={data} kept={kept.filter((d) => noteOf(d.id) === note._id)} />
      ))}
    </ul>
  );
}

const Add = () => <Jump href={noteUrl("new")} className={`${button} inline-flex items-center justify-center`}>Add note</Jump>;

/** On the week: pinned notes and the latest few. */
export function NotesSection() {
  const { data, error, isError, refetch } = useNotes();
  return (
    <section aria-labelledby="week-notes" className={card}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="week-notes" className={heading}>Notes</h2>
        {data?.joined ? <Add /> : null}
      </div>
      {!data ? (
        isError ? (
          <LoadError bare message={errorText(error, "Couldn't load your notes.")} onRetry={() => void refetch()} />
        ) : (
          <Loading label="Loading notes" />
        )
      ) : (
        <>
          {isError ? <StaleNote onRetry={() => void refetch()} /> : null}
          {data.joined ? (
            <List data={data} notes={data.notes.slice(0, data.notes.filter((n) => n.pinned).length + 3)} />
          ) : (
            <p className="py-2 text-base text-muted-foreground">Join your home to keep notes together.</p>
          )}
          {data.total ? (
            <Jump href={NOTES_URL} className={`${linkButton} justify-start! px-0!`}>All notes ({data.total})</Jump>
          ) : null}
        </>
      )}
    </section>
  );
}

export function AllNotes() {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const wait = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(wait);
  }, [typed]);
  const { data, error, isError, isPlaceholderData, refetch } = useNotes(q);
  const title = useRef<HTMLHeadingElement>(null);
  // Read while rendering: the row clears it as soon as it has taken the focus.
  const [returning] = useState(() => opened !== null);
  useEffect(() => {
    if (!returning) title.current?.focus({ preventScroll: true });
  }, [returning]);

  return (
    <div className="space-y-3">
      <Jump href="/study?tab=week" className={`${linkButton} justify-start! px-0!`}>
        <ChevronLeft aria-hidden="true" className="h-5 w-5" /> Week
      </Jump>
      <section aria-labelledby="all-notes" className={card}>
        <div className="flex items-center justify-between gap-3">
          <h2 id="all-notes" ref={title} tabIndex={-1} className={`${heading} focus:outline-none!`}>All notes</h2>
          {data?.joined ? <Add /> : null}
        </div>
        {typed || q || (data && data.total > SEARCH_AFTER) ? (
          <div className="mt-2">
            <label className={label} htmlFor="note-search">Search titles and text</label>
            <input id="note-search" type="search" className={field} value={typed} maxLength={200}
              onChange={(e) => setTyped(e.target.value)} />
          </div>
        ) : null}
        {!data ? (
          isError ? (
            <LoadError bare message={errorText(error, "Couldn't load your notes.")} onRetry={() => void refetch()} />
          ) : (
            <Loading label="Loading notes" />
          )
        ) : (
          <div className={isPlaceholderData ? "opacity-60" : ""}>
            {isError ? <StaleNote onRetry={() => void refetch()} /> : null}
            {data.joined ? (
              <List data={data} notes={data.notes} searching={!!q} />
            ) : (
              <p className="py-2 text-base text-muted-foreground">Join your home to keep notes together.</p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
