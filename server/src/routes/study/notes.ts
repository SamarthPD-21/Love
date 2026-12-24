import { Router, type Response } from "express";
import { z } from "zod";
import { IStudyNote, NOTE_BODY, NOTE_TITLE, StudyNote } from "../../models/StudyNote";
import { IUser } from "../../models/User";
import { isMember } from "../../services/couple";
import { home } from "./goals";
import { announce, handle, notFound, parse, parseChange, people, recordId, text } from "./today";

const router = Router();

const PREVIEW = 140;

const noteFields = z.object({
  title: text("Title", NOTE_TITLE),
  // Not trimmed: the words stay exactly as typed.
  body: z
    .string()
    .refine((value) => [...value].length <= NOTE_BODY, `Text can be up to ${NOTE_BODY} characters`),
  pinned: z.boolean(),
});
const newNote = noteFields.partial().required({ title: true }).extend({ requestId: z.string().uuid().optional() });
const startedFrom = z.number().int().min(1);
const noteChange = noteFields.partial().extend({ version: startedFrom });

const summary = (note: IStudyNote) => ({
  _id: note._id,
  title: note.title,
  preview: [...note.body.slice(0, PREVIEW * 2)].slice(0, PREVIEW).join(""),
  pinned: note.pinned,
  version: note.version,
  updatedBy: note.updatedBy,
  updatedAt: note.updatedAt,
});

const noteView = (note: IStudyNote) => ({
  ...summary(note),
  body: note.body,
  createdBy: note.createdBy,
  createdAt: note.createdAt,
});

const names = (me: IUser, partner: IUser | null) => ({
  me: { _id: me._id, name: me.name },
  partner: partner && { _id: partner._id, name: partner.name },
});

/** Every note belongs to the home, and both people in it may do anything with it. */
const ofHome = (me: IUser, id: string) => ({ _id: id, relationshipId: me.relationshipId });

/** Why a change that named a version found nothing to change. */
async function refuse(me: IUser, id: string, res: Response): Promise<void> {
  const current = await StudyNote.findOne(ofHome(me, id));
  if (!current) throw notFound();
  res.status(409).json({ error: "This note changed in the meantime", note: noteView(current) });
}

router.get(
  "/notes",
  handle(async (req, res) => {
    const q = req.query.q === undefined ? "" : parse(z.string().max(200), req.query.q).trim();
    const { me, partner } = await people(req.userId!);
    const joined = await isMember(me);
    const scope = { relationshipId: me.relationshipId };
    // What was typed is looked for as it is, never read as a pattern.
    const wanted = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const [notes, total] = joined
      ? await Promise.all([
          StudyNote.find({ ...scope, ...(q && { $or: [{ title: wanted }, { body: wanted }] }) }).sort({
            pinned: -1,
            updatedAt: -1,
            _id: -1,
          }),
          StudyNote.countDocuments(scope),
        ])
      : [[], 0];
    res.json({ success: true, data: { joined, ...names(me, partner), total, notes: notes.map(summary) } });
  })
);

router.get(
  "/notes/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const { me, partner } = await home(req.userId!);
    const note = await StudyNote.findOne(ofHome(me, id));
    if (!note) throw notFound();
    res.json({ success: true, data: { ...names(me, partner), note: noteView(note) } });
  })
);

router.post(
  "/notes",
  handle(async (req, res) => {
    const input = parse(newNote, req.body);
    const { me, partner } = await home(req.userId!);
    const mine = { relationshipId: me.relationshipId, createdBy: me._id };
    // Making one note per request id relies on the unique index being in place.
    await StudyNote.init();
    let note: IStudyNote;
    try {
      note = await StudyNote.create({ ...input, ...mine, updatedBy: me._id });
    } catch (error: any) {
      const stored =
        error?.code === 11000 && input.requestId
          ? await StudyNote.findOne({ ...mine, requestId: input.requestId })
          : null;
      if (!stored) throw error;
      // An earlier try got through although its answer was lost.
      const same =
        stored.title === input.title && stored.body === (input.body ?? "") && stored.pinned === (input.pinned ?? false);
      if (same) res.json({ success: true, data: noteView(stored) });
      else res.status(409).json({ error: "This note was already saved", note: noteView(stored) });
      return;
    }
    announce(me, partner, "notes");
    res.status(201).json({ success: true, data: noteView(note) });
  })
);

router.patch(
  "/notes/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const { version, ...change } = parse(noteChange, req.body);
    parseChange(noteFields.partial(), change);
    const { me, partner } = await home(req.userId!);
    // The version is checked by the same update that writes, so two saves cannot both pass.
    const note = await StudyNote.findOneAndUpdate(
      { ...ofHome(me, id), version },
      { $set: { ...change, updatedBy: me._id, updatedAt: new Date() }, $inc: { version: 1 } },
      { new: true }
    );
    if (!note) return refuse(me, id, res);
    announce(me, partner, "notes");
    res.json({ success: true, data: noteView(note) });
  })
);

router.delete(
  "/notes/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const version = parse(startedFrom, Number(req.query.version));
    const { me, partner } = await home(req.userId!);
    if (!(await StudyNote.findOneAndDelete({ ...ofHome(me, id), version }))) return refuse(me, id, res);
    announce(me, partner, "notes");
    res.json({ success: true, data: { _id: id } });
  })
);

export default router;
