import { Router, Request, Response, NextFunction } from "express";
import mongoose, { Types, Model } from "mongoose";
import { z } from "zod";
import { invalidateCachePattern } from "../../config/cache";
import { Dream } from "../../models/Dream";
import { StudyFocus } from "../../models/StudyFocus";
import { MAX_PINNED, StudyTask, IStudyTask } from "../../models/StudyTask";
import { StudyTrack, IStudyTrack } from "../../models/StudyTrack";
import { IStudyCheckin, StudyBlock, StudyCheckin } from "../../models/StudyWeek";
import { User, IUser } from "../../models/User";
import { linkedPartner } from "../../services/couple";
import { addDays, daySchema, isEvening, studyToday } from "../../services/studyDay";
import { emitToUser } from "../../sockets";
import { focusMinutes, focusView } from "../../services/studyFocus";

const router = Router();

const CARRY_DAYS = 14;
const SAVE_ATTEMPTS = 10;

export class Refusal extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const notFound = () => new Refusal(404, "Not found");
const pinsFull = () => new Refusal(409, `You can pin up to ${MAX_PINNED} open tasks a day. Unpin one first.`);

export const text = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine((value) => [...value].length <= max, `${label} can be up to ${max} characters`);

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

const taskFields = z.object({
  title: text("Title", 200),
  date: daySchema,
  trackId: objectId.nullable(),
  estMinutes: z.number().int().min(1).max(1440),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  pinned: z.boolean(),
});
const newTask = taskFields.partial().required({ title: true });
/** "today" is settled here, so a screen left open past midnight cannot send yesterday's date. */
const dayOrToday = z.preprocess((value) => (value === "today" ? studyToday() : value), daySchema);
const taskChange = taskFields.extend({ date: dayOrToday, done: z.boolean() }).partial();

const trackFields = z.object({
  name: text("Name", 80),
  emoji: z.string().trim().max(16),
  color: z.string().trim().max(32),
});
const newTrack = trackFields.partial().required({ name: true });
const trackChange = trackFields.partial();

export function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  const issue = result.error.errors[0];
  const field = issue.path.join(".");
  throw new Refusal(400, field ? `${field}: ${issue.message}` : issue.message);
}

export function parseChange<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const change = parse(schema, value);
  if (Object.keys(change).length === 0) throw new Refusal(400, "Nothing to change");
  return change;
}

export function recordId(value: unknown): string {
  const result = objectId.safeParse(value);
  if (!result.success) throw notFound();
  return result.data;
}

/** The signed-in user and, when the link holds from both ends, their partner. */
export async function people(userId: string): Promise<{ me: IUser; partner: IUser | null }> {
  const me = await User.findById(userId);
  if (!me) throw notFound();
  const partner = await linkedPartner(me);
  return { me, partner };
}

export function announce(me: IUser, partner: IUser | null, area: "today" | "goals" | "week" | "notes" = "today"): void {
  for (const person of [me, partner]) {
    if (person) emitToUser(person._id.toString(), "study_changed", { area });
  }
}

export const trackView = (track: IStudyTrack) => ({
  _id: track._id,
  userId: track.userId,
  name: track.name,
  emoji: track.emoji,
  color: track.color,
  sort: track.sort,
});

/** Only ever for the person who wrote it. */
export const checkinView = ({ date, energy, mood, hours, wins, blockers, tomorrow }: IStudyCheckin) => ({
  date,
  energy,
  mood,
  hours,
  wins,
  blockers,
  tomorrow,
});

const taskView = (task: IStudyTask) => ({
  _id: task._id,
  userId: task.userId,
  date: task.date,
  title: task.title,
  trackId: task.trackId,
  estMinutes: task.estMinutes,
  priority: task.priority,
  pinned: task.pinned,
  done: task.done,
  doneAt: task.doneAt,
  createdAt: task.createdAt,
});

const time = (value: Date | null) => value?.getTime() ?? 0;

/** Open tasks first (pinned in the order pinned, then by priority), then finished ones, latest first. */
function byPlace(a: IStudyTask, b: IStudyTask): number {
  return (
    Number(a.done) - Number(b.done) ||
    (a.done ? time(b.doneAt) - time(a.doneAt) : 0) ||
    (!a.done ? Number(b.pinned) - Number(a.pinned) : 0) ||
    (!a.done && a.pinned ? time(a.pinnedAt) - time(b.pinnedAt) : 0) ||
    (!a.done && !a.pinned ? a.priority - b.priority : 0) ||
    time(a.createdAt) - time(b.createdAt) ||
    a._id.toString().localeCompare(b._id.toString())
  );
}

async function tasksOn(userId: Types.ObjectId, date: string) {
  const tasks = await StudyTask.find({ userId, date });
  return tasks.sort(byPlace).map(taskView);
}

export async function tracksOf(userId: Types.ObjectId) {
  const tracks = await StudyTrack.find({ userId }).sort({ sort: 1, createdAt: 1, _id: 1 });
  return tracks.map(trackView);
}

/** Unfinished work from recent days, newest day first. */
async function carried(userId: Types.ObjectId, today: string) {
  const tasks = await StudyTask.find({
    userId,
    done: false,
    date: { $gte: addDays(today, -CARRY_DAYS), $lt: today },
  });
  return tasks.sort((a, b) => b.date.localeCompare(a.date) || byPlace(a, b)).map(taskView);
}

export async function requireTrack(userId: Types.ObjectId, trackId: string | null | undefined) {
  if (trackId && !(await StudyTrack.exists({ _id: trackId, userId }))) {
    throw new Refusal(404, "Track not found");
  }
}

async function freePinSlot(task: IStudyTask): Promise<number> {
  const others = await StudyTask.find({
    userId: task.userId,
    date: task.date,
    pinned: true,
    done: false,
    _id: { $ne: task._id },
  }).select("pinSlot");
  if (others.length >= MAX_PINNED) throw pinsFull();
  const taken = new Set(others.map((other) => other.pinSlot));
  return Array.from({ length: MAX_PINNED }, (_, slot) => slot).find((slot) => !taken.has(slot))!;
}

const lostRace = (error: any) =>
  error instanceof mongoose.Error.VersionError ||
  error instanceof mongoose.Error.DocumentNotFoundError ||
  (error?.code === 11000 && Boolean(error.keyPattern?.pinSlot));

/** A track deleted while a record was being saved must not stay on it. */
export async function dropLostTrack<T extends { _id: unknown; userId?: unknown; trackId?: unknown }>(
  model: Model<any>,
  record: T
): Promise<T> {
  const { _id, userId, trackId } = record;
  if (trackId && !(await StudyTrack.exists({ _id: trackId, userId }))) {
    await model.updateOne({ _id, trackId }, { $set: { trackId: null } });
    record.trackId = null;
  }
  return record;
}

/**
 * Reads, changes and saves a task, starting over when another request got there
 * first, so the pin rules are always applied to what is actually stored.
 */
async function writeTask(
  load: () => Promise<IStudyTask>,
  apply: (task: IStudyTask) => void
): Promise<IStudyTask> {
  // The pin limit relies on the unique index being in place.
  await StudyTask.init();
  for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
    const task = await load();
    const wasPinned = task.pinned;
    const oldDate = task.date;
    apply(task);
    if (task.done && task.date > studyToday()) {
      throw new Refusal(400, "A task planned for a later day can't be done yet");
    }
    if (task.done) task.pinned = false;
    if (!task.pinned) {
      task.pinSlot = undefined;
      task.pinnedAt = null;
    } else if (task.isNew || !wasPinned || task.date !== oldDate) {
      task.pinSlot = await freePinSlot(task);
      task.pinnedAt = new Date();
    }
    try {
      return await dropLostTrack(StudyTask, await task.save());
    } catch (error) {
      if (!lostRace(error)) throw error;
    }
  }
  throw new Refusal(409, "That task was changed at the same time. Try again.");
}

type Handler = (req: Request, res: Response) => Promise<void>;

export const handle = (handler: Handler) => (req: Request, res: Response, next: NextFunction) => {
  handler(req, res).catch((error) => {
    if (error instanceof Refusal) res.status(error.status).json({ error: error.message });
    else next(error);
  });
};

router.get(
  "/today",
  handle(async (req, res) => {
    const today = studyToday();
    const date = req.query.date === undefined ? today : parse(daySchema, req.query.date);
    const { me, partner } = await people(req.userId!);
    const [tracks, tasks, carry, checkin, theirCheckin, focus, theirFocus] = await Promise.all([
      tracksOf(me._id),
      tasksOn(me._id, date),
      carried(me._id, today),
      StudyCheckin.findOne({ userId: me._id, date }),
      partner && StudyCheckin.exists({ userId: partner._id, date }),
      StudyFocus.find({ userId: me._id, date }).sort({ createdAt: -1, _id: -1 }),
      partner && focusMinutes(partner._id, date),
    ]);
    res.json({
      success: true,
      data: {
        today,
        date,
        evening: isEvening(),
        me: {
          tracks,
          tasks,
          carry,
          checkin: checkin && checkinView(checkin),
          focus: focus.map(focusView),
          focusMinutes: focus.reduce((sum, entry) => sum + entry.minutes, 0),
        },
        partner: partner && {
          _id: partner._id,
          name: partner.name,
          avatar: partner.avatar,
          tracks: await tracksOf(partner._id),
          tasks: await tasksOn(partner._id, date),
          checkedIn: Boolean(theirCheckin),
          focusMinutes: theirFocus ? theirFocus(date) : 0,
        },
      },
    });
  })
);

router.post(
  "/tasks",
  handle(async (req, res) => {
    const input = parse(newTask, req.body);
    const { me, partner } = await people(req.userId!);
    await requireTrack(me._id, input.trackId);
    const draft = { ...input, date: input.date ?? studyToday(), userId: me._id };
    const id = new Types.ObjectId();
    const task = await writeTask(
      async () => new StudyTask({ _id: id }),
      (doc) => void doc.set(draft)
    );
    announce(me, partner);
    res.status(201).json({ success: true, data: taskView(task) });
  })
);

router.patch(
  "/tasks/:id",
  handle(async (req, res) => {
    const _id = recordId(req.params.id);
    const { done, ...fields } = parseChange(taskChange, req.body);
    const { me, partner } = await people(req.userId!);
    const load = async () => {
      const task = await StudyTask.findOne({ _id, userId: me._id });
      if (!task) throw notFound();
      return task;
    };
    await load();
    await requireTrack(me._id, fields.trackId);
    const task = await writeTask(load, (doc) => {
      doc.set(fields);
      if (done === undefined || done === doc.done) return;
      doc.done = done;
      doc.doneAt = done ? new Date() : null;
    });
    announce(me, partner);
    res.json({ success: true, data: taskView(task) });
  })
);

router.delete(
  "/tasks/:id",
  handle(async (req, res) => {
    const _id = recordId(req.params.id);
    const { me, partner } = await people(req.userId!);
    const task = await StudyTask.findOneAndDelete({ _id, userId: me._id });
    if (!task) throw notFound();
    // The time was still spent: only the link goes.
    await StudyFocus.updateMany({ userId: me._id, taskId: task._id }, { $set: { taskId: null } });
    announce(me, partner);
    res.json({ success: true, data: { _id } });
  })
);

router.post(
  "/tracks",
  handle(async (req, res) => {
    const input = parse(newTrack, req.body);
    const { me, partner } = await people(req.userId!);
    const last = await StudyTrack.findOne({ userId: me._id }).sort({ sort: -1 });
    const track = await StudyTrack.create({ ...input, userId: me._id, sort: last ? last.sort + 1 : 0 });
    announce(me, partner);
    res.status(201).json({ success: true, data: trackView(track) });
  })
);

router.patch(
  "/tracks/:id",
  handle(async (req, res) => {
    const _id = recordId(req.params.id);
    const change = parseChange(trackChange, req.body);
    const { me, partner } = await people(req.userId!);
    const track = await StudyTrack.findOneAndUpdate({ _id, userId: me._id }, { $set: change }, { new: true });
    if (!track) throw notFound();
    announce(me, partner);
    res.json({ success: true, data: trackView(track) });
  })
);

router.delete(
  "/tracks/:id",
  handle(async (req, res) => {
    const _id = recordId(req.params.id);
    const { me, partner } = await people(req.userId!);
    const track = await StudyTrack.findOneAndDelete({ _id, userId: me._id });
    if (!track) throw notFound();
    await StudyTask.updateMany({ userId: me._id, trackId: track._id }, { $set: { trackId: null } });
    await StudyBlock.updateMany({ userId: me._id, trackId: track._id }, { $set: { trackId: null } });
    await StudyFocus.updateMany({ userId: me._id, trackId: track._id }, { $set: { trackId: null } });
    const goals = await Dream.updateMany({ userId: me._id, trackId: track._id }, { $set: { trackId: null } });
    if (goals.modifiedCount) {
      await invalidateCachePattern(`home:dreams:${me.relationshipId}*`);
      announce(me, partner, "goals");
    }
    announce(me, partner);
    res.json({ success: true, data: { _id } });
  })
);

export default router;
