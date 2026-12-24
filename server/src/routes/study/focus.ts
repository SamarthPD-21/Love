import { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { StudyFocus, IStudyFocus } from "../../models/StudyFocus";
import { StudyTask } from "../../models/StudyTask";
import { StudyTrack } from "../../models/StudyTrack";
import { daySchema, studyToday } from "../../services/studyDay";
import { focusView } from "../../services/studyFocus";
import { announce, handle, notFound, objectId, parse, people, recordId, Refusal, requireTrack } from "./today";

const router = Router();

const newFocus = z.object({
  requestId: z.string().uuid(),
  date: daySchema,
  minutes: z.number().int().min(1).max(1440),
  trackId: objectId.nullable().default(null),
  taskId: objectId.nullable().default(null),
  note: z
    .string()
    .trim()
    .refine((value) => [...value].length <= 1000, "Can be up to 1000 characters")
    .default(""),
});

const sameEntry = (stored: IStudyFocus, sent: z.infer<typeof newFocus>) =>
  stored.date === sent.date &&
  stored.minutes === sent.minutes &&
  stored.note === sent.note &&
  String(stored.trackId) === String(sent.trackId) &&
  String(stored.taskId) === String(sent.taskId);

router.post(
  "/focus",
  handle(async (req, res) => {
    const input = parse(newFocus, req.body);
    if (input.date > studyToday()) throw new Refusal(400, "Focus can't be added to a later day");
    const { me, partner } = await people(req.userId!);
    // Saving once per request id relies on the unique index being in place.
    await StudyFocus.init();
    const mine = { userId: me._id, requestId: input.requestId };
    const replay = (stored: IStudyFocus) => {
      if (sameEntry(stored, input)) res.json({ success: true, data: focusView(stored) });
      else {
        res.status(409).json({ error: "A different entry is already saved under this one", focus: focusView(stored) });
      }
    };
    // Looked for first: a retry must still be answered after its task or track is gone.
    const before = await StudyFocus.findOne(mine);
    if (before) return replay(before);

    await requireTrack(me._id, input.trackId);
    const links = () =>
      Promise.all([
        !input.taskId || StudyTask.exists({ _id: input.taskId, userId: me._id }),
        !input.trackId || StudyTrack.exists({ _id: input.trackId, userId: me._id }),
      ]);
    if (!(await links())[0]) throw new Refusal(404, "Task not found");
    let created: IStudyFocus;
    try {
      created = await StudyFocus.create({ ...input, userId: me._id });
    } catch (error: any) {
      const stored = error?.code === 11000 ? await StudyFocus.findOne(mine) : null;
      if (!stored) throw error;
      return replay(stored);
    }
    // A task or track deleted while this was being saved must not stay on it.
    const [task, track] = await links();
    if (!task || !track) {
      if (!task) created.taskId = null;
      if (!track) created.trackId = null;
      await created.save();
    }
    announce(me, partner);
    res.status(201).json({ success: true, data: focusView(created) });
  })
);

router.delete(
  "/focus/:id",
  handle(async (req, res) => {
    const _id = recordId(req.params.id);
    const { me, partner } = await people(req.userId!);
    if (!(await StudyFocus.findOneAndDelete({ _id, userId: me._id }))) throw notFound();
    announce(me, partner);
    res.json({ success: true, data: { _id } });
  })
);

export default router;
