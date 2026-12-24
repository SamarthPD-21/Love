import { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { Countdown } from "../../models/Countdown";
import { Dream } from "../../models/Dream";
import { PracticeContest } from "../../models/PracticeContest";
import { PracticePlan } from "../../models/PracticePlan";
import { StudyTask } from "../../models/StudyTask";
import {
  BLOCK_KINDS, CLOCK, IStudyBlock, IStudyClass, StudyBlock, StudyCheckin, StudyClass,
} from "../../models/StudyWeek";
import { IUser } from "../../models/User";
import { isMember } from "../../services/couple";
import { addDays, daySchema, isEvening, mondayOf, studyClock, studyToday, weekdayOf } from "../../services/studyDay";
import { deadlineView, goalView, home } from "./goals";
import {
  Refusal, announce, checkinView, dropLostTrack, handle, notFound, objectId, parse, parseChange, people, recordId,
  requireTrack, text, tracksOf,
} from "./today";
import { focusMinutes } from "../../services/studyFocus";

const router = Router();

/** Counted by characters, so an emoji is one, and stored as typed. */
const prose = (max: number) =>
  z.string().refine((value) => [...value].length <= max, `Can be up to ${max} characters`);
const line = prose(200).transform((value) => value.trim());
const clock = z.string().regex(CLOCK, "Must be a time written as HH:MM");

const checkinChange = z
  .object({
    energy: z.number().int().min(1).max(5),
    mood: z.number().int().min(1).max(5),
    hours: z.number().min(0).max(24).nullable(),
    wins: prose(2000),
    blockers: prose(2000),
    tomorrow: prose(2000),
  })
  .partial();

const classFields = z.object({
  title: text("Title", 200),
  weekday: z.number().int().min(1).max(7),
  start: clock,
  end: clock,
  place: line,
  who: objectId.nullable(),
  note: prose(2000),
});
const newClass = classFields.partial().required({ title: true, weekday: true, start: true, end: true });

const blockFields = z.object({
  title: text("Title", 200),
  date: daySchema,
  start: clock,
  end: clock,
  trackId: objectId.nullable(),
  kind: z.enum(BLOCK_KINDS),
  done: z.boolean(),
});
const newBlock = blockFields.omit({ done: true }).partial().required({ title: true, date: true, start: true, end: true });

const endFirst = () => new Refusal(400, "The end must be after the start");

router.patch(
  "/checkins/:date",
  handle(async (req, res) => {
    const date = parse(daySchema, req.params.date);
    if (date > studyToday()) throw new Refusal(400, "A later day can't be checked in yet");
    const change = parseChange(checkinChange, req.body);
    const { me, partner } = await people(req.userId!);
    // One record a day relies on the unique index being in place.
    await StudyCheckin.init();
    // A single update of only what was sent, so two devices cannot undo each other.
    const checkin = await StudyCheckin.findOneAndUpdate(
      { userId: me._id, date },
      { $set: change },
      { new: true, upsert: true }
    );
    announce(me, partner);
    res.json({ success: true, data: checkinView(checkin!) });
  })
);

const mayChange = (record: IStudyClass, me: IUser) => !record.who || String(record.who) === String(me._id);

const classView = (record: IStudyClass, me: IUser) => ({
  _id: record._id,
  title: record.title,
  weekday: record.weekday,
  start: record.start,
  end: record.end,
  place: record.place,
  who: record.who,
  note: record.note,
  canEdit: mayChange(record, me),
});

const blockView = (record: IStudyBlock, me: IUser) => ({
  _id: record._id,
  userId: record.userId,
  date: record.date,
  start: record.start,
  end: record.end,
  title: record.title,
  trackId: record.trackId,
  kind: record.kind,
  done: record.done,
  canEdit: String(record.userId) === String(me._id),
});

function requireOwnOrBoth(me: IUser, who: string | null | undefined): void {
  if (who && who !== String(me._id)) throw new Refusal(403, "A class can be for you or for both of you");
}

/**
 * Keeps end after start in the update itself, so two changes made at once cannot
 * cross them over: the half that is sent is checked against the half that is stored.
 */
function inOrder({ start, end }: { start?: string; end?: string }) {
  if (start && end) {
    if (start >= end) throw endFirst();
    return {};
  }
  return { ...(start && { end: { $gt: start } }), ...(end && { start: { $lt: end } }) };
}

/** A class this person may change: theirs, or one for both. */
const theirClass = (me: IUser, id: string) => ({
  _id: id,
  relationshipId: me.relationshipId,
  who: { $in: [null, me._id] },
});

router.post(
  "/classes",
  handle(async (req, res) => {
    const input = parse(newClass, req.body);
    const { me, partner } = await home(req.userId!);
    requireOwnOrBoth(me, input.who);
    inOrder(input);
    const record = await StudyClass.create({ ...input, relationshipId: me.relationshipId, userId: me._id });
    announce(me, partner, "week");
    res.status(201).json({ success: true, data: classView(record, me) });
  })
);

router.patch(
  "/classes/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const change = parseChange(classFields.partial(), req.body);
    const { me, partner } = await home(req.userId!);
    requireOwnOrBoth(me, change.who);
    const record = await StudyClass.findOneAndUpdate(
      { ...theirClass(me, id), ...inOrder(change) },
      { $set: change },
      { new: true }
    );
    if (!record) throw (await StudyClass.exists(theirClass(me, id))) ? endFirst() : notFound();
    announce(me, partner, "week");
    res.json({ success: true, data: classView(record, me) });
  })
);

router.delete(
  "/classes/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const { me, partner } = await home(req.userId!);
    if (!(await StudyClass.findOneAndDelete(theirClass(me, id)))) throw notFound();
    announce(me, partner, "week");
    res.json({ success: true, data: { _id: id } });
  })
);

const myBlock = (me: IUser, id: string) => ({ _id: id, relationshipId: me.relationshipId, userId: me._id });

router.post(
  "/blocks",
  handle(async (req, res) => {
    const input = parse(newBlock, req.body);
    const { me, partner } = await home(req.userId!);
    inOrder(input);
    await requireTrack(me._id, input.trackId);
    const record = await StudyBlock.create({ ...input, relationshipId: me.relationshipId, userId: me._id });
    await dropLostTrack(StudyBlock, record);
    announce(me, partner, "week");
    res.status(201).json({ success: true, data: blockView(record, me) });
  })
);

router.patch(
  "/blocks/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const change = parseChange(blockFields.partial(), req.body);
    const { me, partner } = await home(req.userId!);
    const later = change.date !== undefined && change.date > studyToday();
    if (later && change.done) throw new Refusal(400, "Time planned for a later day can't be done yet");
    await requireTrack(me._id, change.trackId);
    const order = inOrder(change);
    const record = await StudyBlock.findOneAndUpdate(
      {
        ...myBlock(me, id),
        ...order,
        ...(change.done && !change.date && { date: { $lte: studyToday() } }),
      },
      // Moved to a later day, it is no longer done.
      { $set: { ...change, ...(later && { done: false }) } },
      { new: true }
    );
    if (!record) {
      const stored = await StudyBlock.findOne(myBlock(me, id));
      if (!stored) throw notFound();
      if (change.done && (change.date ?? stored.date) > studyToday()) {
        throw new Refusal(400, "Time planned for a later day can't be done yet");
      }
      throw endFirst();
    }
    await dropLostTrack(StudyBlock, record);
    announce(me, partner, "week");
    res.json({ success: true, data: blockView(record, me) });
  })
);

router.delete(
  "/blocks/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const { me, partner } = await home(req.userId!);
    if (!(await StudyBlock.findOneAndDelete(myBlock(me, id)))) throw notFound();
    announce(me, partner, "week");
    res.json({ success: true, data: { _id: id } });
  })
);

/** Each day's counts for one person: no titles, the week only shows totals. */
async function taskTotals(userId: Types.ObjectId, from: string, to: string) {
  const tasks = await StudyTask.find({ userId, date: { $gte: from, $lte: to } })
    .select("date done estMinutes")
    .lean();
  return (date: string) => {
    const day = tasks.filter((task) => task.date === date);
    const done = day.filter((task) => task.done);
    return { total: day.length, done: done.length, doneMinutes: done.reduce((sum, t) => sum + t.estMinutes, 0) };
  };
}

/** Contests at least one of the two plans to sit, by study day. */
async function planned(members: Types.ObjectId[], from: string, to: string) {
  const contests = await PracticeContest.find({
    // A day either side of the week covers every time zone; the study day decides below.
    startsAt: { $gte: new Date(`${addDays(from, -1)}T00:00:00Z`), $lt: new Date(`${addDays(to, 2)}T00:00:00Z`) },
  })
    .sort({ startsAt: 1, _id: 1 })
    .lean();
  const plans = await PracticePlan.find({
    userId: { $in: members },
    contestId: { $in: contests.map((contest) => contest._id) },
  })
    .sort({ userId: 1 })
    .lean();
  return contests.flatMap(({ _id, name, startsAt, durationS }) => {
    const going = plans.filter((plan) => plan.contestId === _id).map((plan) => String(plan.userId));
    if (!going.length) return [];
    return {
      _id,
      name,
      date: studyToday(startsAt),
      start: studyClock(startsAt),
      end: studyClock(new Date(startsAt.getTime() + durationS * 1000)),
      going,
    };
  });
}

router.get(
  "/week",
  handle(async (req, res) => {
    const today = studyToday();
    const from = req.query.from === undefined ? mondayOf(today) : parse(daySchema, req.query.from);
    if (weekdayOf(from) !== 1) throw new Refusal(400, "A week starts on a Monday");
    const dates = Array.from({ length: 7 }, (_, i) => addDays(from, i));
    const to = dates[6];
    const { me, partner } = await people(req.userId!);
    const joined = await isMember(me);
    const members = partner ? [me._id, partner._id] : [me._id];
    const home = { relationshipId: me.relationshipId };
    const study = { ...home, study: true };
    const [mine, theirs, checkins, theirDays, classes, blocks, deadlines, goals, contests, tracks, theirTracks, focus, theirFocus] =
      await Promise.all([
        taskTotals(me._id, from, to),
        partner ? taskTotals(partner._id, from, to) : null,
        StudyCheckin.find({ userId: me._id, date: { $in: dates } }),
        // Nothing but the day is read of the partner's check-ins.
        partner
          ? StudyCheckin.find({ userId: partner._id, date: { $in: dates } }).select("-_id date").lean()
          : [],
        joined ? StudyClass.find(home).sort({ start: 1, _id: 1 }) : [],
        joined ? StudyBlock.find({ ...home, date: { $in: dates } }).sort({ start: 1, _id: 1 }) : [],
        joined ? Countdown.find({ ...study, day: { $in: dates } }).sort({ day: 1, createdAt: 1, _id: 1 }) : [],
        joined
          ? Dream.find({ ...study, targetDate: { $in: dates.map((date) => new Date(date)) } }).sort({ createdAt: 1, _id: 1 })
          : [],
        planned(members, from, to),
        tracksOf(me._id),
        partner ? tracksOf(partner._id) : [],
        focusMinutes(me._id, from, to),
        partner ? focusMinutes(partner._id, from, to) : null,
      ]);
    const deadlineList = deadlines.map((deadline) => deadlineView(deadline, me));
    const goalList = goals.map(goalView);
    res.json({
      success: true,
      data: {
        today,
        evening: isEvening(),
        from,
        joined,
        me: { _id: me._id, name: me.name },
        partner: partner && { _id: partner._id, name: partner.name },
        tracks: [...tracks, ...theirTracks],
        days: dates.map((date) => {
          const checkin = checkins.find((c) => c.date === date);
          return {
            date,
            tasks: { me: mine(date), partner: theirs && theirs(date) },
            focus: { me: focus(date), partner: theirFocus && theirFocus(date) },
            classes: classes.filter((c) => c.weekday === weekdayOf(date)).map((c) => classView(c, me)),
            blocks: blocks.filter((b) => b.date === date).map((b) => blockView(b, me)),
            deadlines: deadlineList.filter((d) => d.day === date),
            goals: goalList.filter((g) => g.targetDay === date),
            contests: contests.filter((c) => c.date === date),
            checkin: checkin ? checkinView(checkin) : null,
            partnerCheckedIn: theirDays.some((c) => c.date === date),
          };
        }),
      },
    });
  })
);

export default router;
