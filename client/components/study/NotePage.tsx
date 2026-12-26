"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import api from "@/lib/api";
import { BusySpinner, LoadError, Loading, StaleNote } from "@/components/ui/States";
import { errorText } from "@/lib/study";
import {
  currentIn, draftSlot, isDirty, NOTE_BODY, NOTE_TITLE, noteKey, noteOf, notesKey, statusOf, useNote,
  type Draft, type Note, type OneNote,
} from "@/lib/notes";
import { ConfirmDelete } from "./ConfirmDelete";
import { editorName, Jump, noteUrl, NOTES_URL } from "./Notes";
import { button, card, field, formatMoment, heading, label, linkButton, meta, primaryButton } from "./styles";

const baseOf = ({ title, body, version, pinned }: Note) => ({ title, body, version, pinned });
/** Stays on the same history entry, so back does not return to a note that is gone. */
const replace = (url: string) => window.history.replaceState(null, "", url);
const length = (text: string) => [...text].length;

/** Plain text, with web addresses made into links. Nothing is read as HTML. */
function Body({ text }: { text: string }) {
  return (
    <p className="whitespace-pre-wrap break-words text-base text-foreground [overflow-wrap:anywhere]">
      {text.split(/(https?:\/\/[^\s<>"]+)/i).map((part, i) => {
        if (i % 2 === 0) return part;
        // Punctuation after an address is part of the sentence, not of the address.
        const tail = part.match(part.includes("(") ? /[.,;:!?'\]}]+$/ : /[.,;:!?')\]}]+$/)?.[0] ?? "";
        const url = part.slice(0, part.length - tail.length);
        return (
          <span key={i}>
            <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary underline">{url}</a>
            {tail}
          </span>
        );
      })}
    </p>
  );
}

export function NotePage({ id: asked }: { id: string }) {
  const id = noteOf(asked);
  const [slot] = useState(() => draftSlot(asked));
  const client = useQueryClient();
  // Not asked for while my own delete is on its way, which would only find it gone.
  const [removing, setRemoving] = useState(false);
  const query = useNote(id, !removing);
  const note = query.data?.note;
  const [draft, setDraft] = useState<Draft | null>(
    () => slot.first ?? (id === "new" ? { title: "", body: "", base: null } : null),
  );
  const [conflict, setConflict] = useState<Note | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<"close" | "theirs" | null>(null);
  const [unkept, setUnkept] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const closed = useRef(false);

  /** Puts this editor's own draft in the address, so a refresh opens exactly it. */
  const place = () => {
    const at = new URLSearchParams(window.location.search).get("note");
    if (at && at !== slot.mine && noteOf(at) === id) replace(noteUrl(slot.mine));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => slot.hold(place), [slot]);

  const editing = draft !== null;
  const gone = id !== "new" && (deleted || statusOf(query.error) === 404);
  const loaded = !!note;

  // When what had the focus is gone, it goes to the heading, or back to Edit after an edit.
  useEffect(() => {
    if (!editing && closed.current) {
      editButton.current?.focus();
      closed.current = false;
    } else if (document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, [editing, loaded]);

  const names = query.data;
  const them = names?.partner?.name ?? "Your partner";
  /** Their saved text, when it and mine started from the same place. */
  const theirs = conflict && note && note.version > conflict.version ? note : conflict;
  const moved =
    editing && !theirs && !gone && !busy && draft.base && note && note.version > draft.base.version &&
    (note.title !== draft.base.title || note.body !== draft.base.body);

  function change(patch: Partial<Draft>) {
    const next = { ...draft!, ...patch };
    const kept = slot.keep(next);
    setUnkept(!kept);
    if (!isDirty(next)) replace(noteUrl(id));
    else if (kept) place();
    setDraft(next);
    setLeaving(null);
  }

  const remember = (saved: Note) => {
    client.setQueryData<OneNote>(noteKey(saved._id), (old) => old && { ...old, note: saved });
    void client.invalidateQueries({ queryKey: notesKey });
  };

  /** Ends the edit; what was typed is no longer kept. */
  function done() {
    slot.end();
    closed.current = true;
    setConflict(null);
    setProblem(null);
    setLeaving(null);
    if (id === "new" || gone) return replace(NOTES_URL);
    setDraft(null);
    replace(noteUrl(id));
  }

  function saved(result: Note) {
    remember(result);
    if (result._id === id) return done();
    slot.end();
    replace(noteUrl(result._id));
  }

  async function save(over?: number) {
    if (!draft || busy) return;
    const { base } = draft;
    const content = { title: draft.title.trim(), body: draft.body };
    if (!content.title) return setProblem("Add a title.");
    if (length(content.title) > NOTE_TITLE) return setProblem(`The title can be up to ${NOTE_TITLE} characters.`);
    if (length(content.body) > NOTE_BODY) return setProblem(`The text can be up to ${NOTE_BODY} characters.`);
    if (base && !gone && over === undefined && !isDirty(draft)) return done();
    setBusy(true);
    setProblem(null);
    try {
      if (!base || gone) {
        const requestId = draft.requestId ?? crypto.randomUUID();
        if (!draft.requestId) change({ requestId });
        try {
          const res = await api.post<{ data: Note }>("/study/notes", { ...content, pinned: !!base?.pinned, requestId });
          return saved(res.data.data);
        } catch (error) {
          const made = currentIn(error);
          if (!made) throw error;
          // An earlier try made the note and the text has changed since: bring it up to date.
          change({ requestId: undefined });
          if (made.version === 1) {
            const res = await api.patch<{ data: Note }>(`/study/notes/${made._id}`, { ...content, version: 1 });
            return saved(res.data.data);
          }
          return setProblem("An earlier save went through and the note has changed since. Save again to keep this as a separate note.");
        }
      }
      let version = over ?? base.version;
      // Another go only when the words had not changed, as after a pin.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await api.patch<{ data: Note }>(`/study/notes/${id}`, { ...content, version });
          return saved(res.data.data);
        } catch (error) {
          const current = currentIn(error);
          if (!current) throw error;
          remember(current);
          // An earlier try got through although its answer was lost.
          if (current.title === content.title && current.body === content.body) return saved(current);
          if (current.title !== base.title || current.body !== base.body) return setConflict(current);
          version = current.version;
        }
      }
      setProblem("The note keeps changing. Try again.");
    } catch (error) {
      if (base && statusOf(error) === 404) setDeleted(true);
      else setProblem(errorText(error, "Couldn't save. Your text is still here."));
    } finally {
      setBusy(false);
    }
  }

  async function act(run: () => Promise<unknown>, fallback: string) {
    setBusy(true);
    setNotice(null);
    try {
      await run();
    } catch (error) {
      const current = currentIn(error);
      if (current) {
        remember(current);
        setNotice(`${editorName(current.updatedBy, names!)} just changed this note. Have a look, then try again.`);
      } else if (statusOf(error) === 404) setDeleted(true);
      else setNotice(errorText(error, fallback));
    } finally {
      setBusy(false);
    }
  }

  const pin = () =>
    act(async () => {
      const res = await api.patch<{ data: Note }>(`/study/notes/${id}`, { version: note!.version, pinned: !note!.pinned });
      remember(res.data.data);
    }, "Couldn't pin the note.");
  const remove = () =>
    act(async () => {
      setRemoving(true);
      await api.delete(`/study/notes/${id}`, { params: { version: note!.version } }).catch((error) => {
        setRemoving(false);
        throw error;
      });
      void client.invalidateQueries({ queryKey: notesKey });
      replace(NOTES_URL);
    }, "Couldn't delete the note.");

  const back = (
    <Jump href={NOTES_URL} className={`${linkButton} justify-start! px-0!`}>
      <ChevronLeft aria-hidden="true" className="h-5 w-5" /> All notes
    </Jump>
  );

  if (slot.missing) {
    return (
      <div className="space-y-3">
        {back}
        <div role="status" className={card}>
          <h2 ref={title} tabIndex={-1} className={`${heading} focus:outline-none!`}>That draft is no longer here</h2>
          <p className={meta}>It may have been saved or discarded somewhere else.</p>
        </div>
      </div>
    );
  }

  if (!editing) {
    if (!note || !names || gone) {
      return (
        <div className="space-y-3">
          {back}
          {gone ? (
            <div role="status" className={card}>
              <h2 ref={title} tabIndex={-1} className={`${heading} focus:outline-none!`}>This note is no longer here</h2>
              <p className={meta}>It may have been deleted.</p>
            </div>
          ) : query.isError ? (
            <LoadError message={errorText(query.error, "Couldn't load the note.")} onRetry={() => void query.refetch()} />
          ) : (
            <Loading label="Loading the note" shape="letter" />
          )}
        </div>
      );
    }
    return (
      <div className="space-y-3">
        {back}
        {query.isError ? <StaleNote onRetry={() => void query.refetch()} /> : null}
        <article aria-labelledby="note-title" className={`${card} space-y-3`}>
          <div>
            <h2 id="note-title" ref={title} tabIndex={-1} className={`${heading} break-words focus:outline-none! [overflow-wrap:anywhere]`}>
              {note.title}
            </h2>
            <p className={meta}>
              {note.pinned ? "Pinned · " : ""}Last changed by {editorName(note.updatedBy, names)} · {formatMoment(note.updatedAt)}
            </p>
          </div>
          {note.body ? <Body text={note.body} /> : <p className="text-base text-muted-foreground">No text.</p>}
          {notice ? <p role="alert" className="text-sm text-destructive">{notice}</p> : null}
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <button ref={editButton} type="button" className={primaryButton} disabled={busy}
              onClick={() => { setNotice(null); setDraft({ title: note.title, body: note.body, base: baseOf(note) }); }}>
              Edit
            </button>
            <button type="button" className={button} disabled={busy} onClick={() => void pin()}>
              {busy && !removing && <BusySpinner label="Updating note" />}
              {note.pinned ? "Unpin" : "Pin"}
            </button>
            {/* A newer version cancels an open confirmation: it was asked about the older text. */}
            <ConfirmDelete key={note.version} what="note" busy={busy} onDelete={() => void remove()} />
          </div>
        </article>
      </div>
    );
  }

  const titleLong = length(draft.title.trim()) > NOTE_TITLE;
  const bodyLength = length(draft.body);
  return (
    <div className="space-y-3">
      <h2 ref={title} tabIndex={-1} className={`${heading} focus:outline-none!`}>{draft.base ? "Edit note" : "New note"}</h2>
      {gone ? (
        <p role="alert" className={`${card} text-base text-foreground`}>
          This note was deleted while you were editing. Your text is still here; you can save it as a new note.
        </p>
      ) : null}
      <p role="status" className="text-sm font-semibold text-primary empty:hidden">
        {moved ? `${note.updatedBy === names!.me._id ? "You" : them} changed this note${note.updatedBy === names!.me._id ? " elsewhere" : ""}.` : ""}
      </p>
      <div className={theirs && !gone ? "grid gap-3 lg:grid-cols-2" : ""}>
        <form noValidate className={`${card} space-y-3`} onSubmit={(e) => {
          e.preventDefault();
          // With their version on screen, only "Use mine" may replace it.
          if (!theirs || gone) void save();
        }}>
          {theirs && !gone ? <h3 className="text-base font-semibold text-foreground">Yours</h3> : null}
          <div>
            <label className={label} htmlFor="note-title-field">Title</label>
            <input id="note-title-field" type="text" className={field} value={draft.title} readOnly={busy}
              aria-invalid={titleLong} onChange={(e) => change({ title: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="note-body-field">Text</label>
            <textarea id="note-body-field" ref={text} className={`${field} min-h-[50svh] py-2`} value={draft.body}
              readOnly={busy} aria-invalid={bodyLength > NOTE_BODY} onChange={(e) => change({ body: e.target.value })} />
            {bodyLength > NOTE_BODY - 1000 ? <p className={meta}>{bodyLength} of {NOTE_BODY} characters</p> : null}
          </div>
          {unkept ? (
            <p role="alert" className="text-sm text-destructive">
              This browser can&apos;t keep a draft. Save before leaving the page.
            </p>
          ) : null}
          {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
          {leaving === "close" ? (
            <div role="group" aria-label="Confirm" className="flex flex-wrap items-center gap-2">
              <span className="text-sm">Discard your unsaved text?</span>
              <button type="button" className={`${button} text-destructive!`} onClick={done}>Yes, discard</button>
              <button type="button" className={button} autoFocus onClick={() => setLeaving(null)}>Keep editing</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" className={button} disabled={busy}
                onClick={() => (isDirty(draft) ? setLeaving("close") : done())}>
                Close
              </button>
              {theirs && !gone ? null : (
                <button type="submit" className={primaryButton} disabled={busy}>
                  {busy ? "Saving…" : gone ? "Save mine as a new note" : problem ? "Try again" : "Save"}
                </button>
              )}
            </div>
          )}
        </form>
        {theirs && !gone ? (
          <section aria-labelledby="note-theirs" className={`${card} space-y-3 border-primary!`}>
            <div role="alert">
              <h3 id="note-theirs" className="text-base font-semibold text-foreground">
                {!names ? "This note was saved somewhere else first"
                  : theirs.updatedBy === names.me._id ? "You saved this note elsewhere first" : `${them} saved this note first`}
              </h3>
              <p className={meta}>Nothing of yours is lost. Their version · {formatMoment(theirs.updatedAt)}</p>
            </div>
            <p className="break-words text-base font-semibold text-foreground [overflow-wrap:anywhere]">{theirs.title}</p>
            <div className="max-h-[50svh] overflow-y-auto" tabIndex={0} role="group" aria-label="Their text">
              <Body text={theirs.body} />
            </div>
            {leaving === "theirs" ? (
              <div role="group" aria-label="Confirm" className="flex flex-wrap items-center gap-2">
                <span className="text-sm">Discard your text and keep theirs?</span>
                <button type="button" className={`${button} text-destructive!`} onClick={() => { remember(theirs); done(); }}>
                  Yes, keep theirs
                </button>
                <button type="button" className={button} autoFocus onClick={() => setLeaving(null)}>Not yet</button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} disabled={busy} onClick={() => setLeaving("theirs")}>
                  Keep theirs
                </button>
                <button type="button" className={primaryButton} disabled={busy} onClick={() => void save(theirs.version)}>
                  {busy ? "Saving…" : "Use mine"}
                </button>
                <button type="button" className={button} onClick={() => text.current?.focus()}>Keep editing</button>
              </div>
            )}
            <p className={meta}>Use mine replaces their version with yours.</p>
          </section>
        ) : null}
      </div>
    </div>
  );
}
