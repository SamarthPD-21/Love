import { Router, type Request } from "express";
import type { Account } from "../../middleware/auth";
import { MAX_MILESTONES, goalFields, stepTitle, deadlineFields } from "../../services/studyFields";
import { Types } from "mongoose";
import { z } from "zod";
import { buildCacheKey, invalidateCacheKeys, invalidateCachePattern } from "../../config/cache";
import { Countdown, ICountdown } from "../../models/Countdown";
import { Dream, IDream } from "../../models/Dream";
import { isMember } from "../../services/couple";
import { dayEnd, studyToday } from "../../services/studyDay";
import {
  Refusal,
  announce,
  dropLostTrack,
  handle,
  notFound,
  objectId,
  parse,
  parseChange,
  people,
  recordId,
  requireTrack,
  tracksOf,
} from "./today";

const router = Router();

const newGoal = goalFields.omit({ done: true }).partial().required({ title: true });
const goalChange = goalFields.partial();

const stepChange = z.object({ title: stepTitle, done: z.boolean() }).partial();
const stepOrder = z.object({ ids: z.array(objectId).max(MAX_MILESTONES) });

const newDeadline = deadlineFields.partial().required({ title: true, day: true });
const deadlineChange = deadlineFields.partial();

/** A linked partner has already proved membership; only someone without one is looked up. */
export const joinedHome = async (me: Account, partner: Account | null) => !!partner || isMember(me);

/** The signed-in person, who must belong to a home to keep goals or deadlines. */
export async function home(req: Request) {
  const found = await people(req);
  if (!(await joinedHome(found.me, found.partner))) throw new Refusal(409, "Join your home first");
  return found;
}

async function changed(me: Account, partner: Account | null): Promise<void> {
  const rel = String(me.relationshipId);
  await Promise.all([
    invalidateCachePattern(`home:dreams:${rel}*`),
    invalidateCachePattern(`home:countdowns:${rel}*`),
    invalidateCacheKeys(buildCacheKey("stats", rel)),
  ]);
  announce(me, partner, "goals");
}

export const goalView = (goal: IDream) => ({
  _id: goal._id,
  userId: goal.userId,
  title: goal.title,
  description: goal.description ?? "",
  trackId: goal.trackId ?? null,
  targetDay: goal.targetDate?.toISOString().slice(0, 10) ?? null,
  done: goal.isCompleted,
  milestones: [...(goal.milestones ?? [])]
    .sort((a, b) => a.sort - b.sort)
    .map(({ _id, title, done, sort }) => ({ _id, title, done, sort })),
});

const mayChange = (deadline: ICountdown, me: Account) => !deadline.who || String(deadline.who) === String(me._id);

export const deadlineView = (deadline: ICountdown, me: Account) => ({
  _id: deadline._id,
  title: deadline.title,
  day: deadline.day!,
  who: deadline.who ?? null,
  note: deadline.description ?? "",
  isEstimate: !!deadline.isEstimate,
  canEdit: mayChange(deadline, me),
});

router.get(
  "/goals",
  handle(async (req, res) => {
    const { me, partner } = await people(req);
    const joined = await joinedHome(me, partner);
    const scope = { relationshipId: me.relationshipId, study: true };
    const [goals, deadlines, tracks, theirs] = await Promise.all([
      joined ? Dream.find(scope).sort({ createdAt: 1, _id: 1 }) : [],
      joined ? Countdown.find(scope).sort({ day: 1, createdAt: 1, _id: 1 }) : [],
      tracksOf(me._id),
      partner ? tracksOf(partner._id) : [],
    ]);
    res.json({
      success: true,
      data: {
        today: studyToday(),
        joined,
        me: { _id: me._id, name: me.name },
        partner: partner && { _id: partner._id, name: partner.name },
        tracks: [...tracks, ...theirs],
        goals: goals.map(goalView),
        deadlines: deadlines.map((deadline) => deadlineView(deadline, me)),
      },
    });
  })
);

router.post(
  "/goals",
  handle(async (req, res) => {
    const { targetDay, ...input } = parse(newGoal, req.body);
    const { me, partner } = await home(req);
    await requireTrack(me._id, input.trackId);
    const goal = await Dream.create({
      ...input,
      ...(targetDay && { targetDate: new Date(targetDay) }),
      relationshipId: me.relationshipId,
      userId: me._id,
      study: true,
      milestones: [],
    });
    await dropLostTrack(Dream, goal);
    await changed(me, partner);
    res.status(201).json({ success: true, data: goalView(goal) });
  })
);

/** Only the owner's own study goal. */
const mine = (me: Account, id: string) => ({
  _id: id,
  relationshipId: me.relationshipId,
  userId: me._id,
  study: true,
});

router.patch(
  "/goals/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const { targetDay, done, ...fields } = parseChange(goalChange, req.body);
    const { me, partner } = await home(req);
    const before = await Dream.findOne(mine(me, id));
    if (!before) throw notFound();
    await requireTrack(me._id, fields.trackId);
    const set: Record<string, unknown> = { ...fields };
    if (targetDay) set.targetDate = new Date(targetDay);
    if (done !== undefined && done !== before.isCompleted) {
      set.isCompleted = done;
      set.doneAt = done ? new Date() : null;
    }
    const goal = await Dream.findOneAndUpdate(
      mine(me, id),
      { $set: set, ...(targetDay === null && { $unset: { targetDate: 1 } }) },
      { new: true }
    );
    if (!goal) throw notFound();
    await dropLostTrack(Dream, goal);
    await changed(me, partner);
    res.json({ success: true, data: goalView(goal) });
  })
);

router.delete(
  "/goals/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const { me, partner } = await home(req);
    if (!(await Dream.findOneAndDelete(mine(me, id)))) throw notFound();
    await changed(me, partner);
    res.json({ success: true, data: { _id: id } });
  })
);

// Each step change is one database update, so two quick ones cannot undo each other.

router.post(
  "/goals/:id/milestones",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const title = parse(z.object({ title: stepTitle }), req.body).title;
    const { me, partner } = await home(req);
    if (!(await Dream.exists(mine(me, id)))) throw notFound();
    // The place is worked out inside the update, so two steps added together cannot share it.
    const step = {
      _id: new Types.ObjectId(),
      title: { $literal: title },
      done: false,
      sort: { $add: [{ $ifNull: [{ $max: "$milestones.sort" }, -1] }, 1] },
    };
    const goal = await Dream.findOneAndUpdate(
      { ...mine(me, id), [`milestones.${MAX_MILESTONES - 1}`]: { $exists: false } },
      [{ $set: { milestones: { $concatArrays: [{ $ifNull: ["$milestones", []] }, [step]] } } }],
      { new: true }
    );
    if (!goal) throw new Refusal(409, `A goal can have up to ${MAX_MILESTONES} steps`);
    await changed(me, partner);
    res.status(201).json({ success: true, data: goalView(goal) });
  })
);

router.put(
  "/goals/:id/milestones/order",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const { ids } = parse(stepOrder, req.body);
    const { me, partner } = await home(req);
    if (new Set(ids).size !== ids.length) throw new Refusal(400, "Each step can be listed only once");
    const set: Record<string, number> = {};
    ids.forEach((_, i) => void (set[`milestones.$[s${i}].sort`] = i));
    // Only when the list still names exactly the steps the goal has.
    const whole = { ...mine(me, id), milestones: { $size: ids.length }, ...(ids.length && { "milestones._id": { $all: ids } }) };
    const goal = ids.length
      ? await Dream.findOneAndUpdate(
          whole,
          { $set: set },
          { new: true, arrayFilters: ids.map((step, i) => ({ [`s${i}._id`]: new Types.ObjectId(step) })) }
        )
      : await Dream.findOne(whole);
    if (!goal) {
      if (!(await Dream.exists(mine(me, id)))) throw notFound();
      throw new Refusal(409, "The steps were changed somewhere else. Check them and try again.");
    }
    await changed(me, partner);
    res.json({ success: true, data: goalView(goal) });
  })
);

router.patch(
  "/goals/:id/milestones/:step",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const step = recordId(req.params.step);
    const change = parseChange(stepChange, req.body);
    const { me, partner } = await home(req);
    const set = Object.fromEntries(Object.entries(change).map(([key, value]) => [`milestones.$.${key}`, value]));
    const goal = await Dream.findOneAndUpdate(
      { ...mine(me, id), "milestones._id": step },
      { $set: set },
      { new: true }
    );
    if (!goal) throw notFound();
    await changed(me, partner);
    res.json({ success: true, data: goalView(goal) });
  })
);

router.delete(
  "/goals/:id/milestones/:step",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const step = recordId(req.params.step);
    const { me, partner } = await home(req);
    const goal = await Dream.findOneAndUpdate(
      { ...mine(me, id), "milestones._id": step },
      { $pull: { milestones: { _id: step } } },
      { new: true }
    );
    if (!goal) throw notFound();
    await changed(me, partner);
    res.json({ success: true, data: goalView(goal) });
  })
);

/** A deadline is for both people, or set by a person for themselves. */
function requireOwnOrBoth(me: Account, who: string | null | undefined): void {
  if (who && who !== String(me._id)) throw new Refusal(403, "A deadline can be for you or for both of you");
}

router.post(
  "/deadlines",
  handle(async (req, res) => {
    const { note, ...input } = parse(newDeadline, req.body);
    const { me, partner } = await home(req);
    requireOwnOrBoth(me, input.who);
    const deadline = await Countdown.create({
      ...input,
      who: input.who ?? null,
      isEstimate: input.isEstimate ?? false,
      description: note ?? "",
      targetDate: dayEnd(input.day),
      relationshipId: me.relationshipId,
      userId: me._id,
      study: true,
    });
    await changed(me, partner);
    res.status(201).json({ success: true, data: deadlineView(deadline, me) });
  })
);

/** A study deadline this person may change: theirs, or one for both. */
const changeable = (me: Account, id: string) => ({
  _id: id,
  relationshipId: me.relationshipId,
  study: true,
  who: { $in: [null, me._id] },
});

router.patch(
  "/deadlines/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const { note, ...fields } = parseChange(deadlineChange, req.body);
    const { me, partner } = await home(req);
    requireOwnOrBoth(me, fields.who);
    const deadline = await Countdown.findOneAndUpdate(
      changeable(me, id),
      {
        $set: {
          ...fields,
          ...(note !== undefined && { description: note }),
          ...(fields.day && { targetDate: dayEnd(fields.day) }),
        },
      },
      { new: true }
    );
    if (!deadline) throw notFound();
    await changed(me, partner);
    res.json({ success: true, data: deadlineView(deadline, me) });
  })
);

router.delete(
  "/deadlines/:id",
  handle(async (req, res) => {
    const id = recordId(req.params.id);
    const { me, partner } = await home(req);
    if (!(await Countdown.findOneAndDelete(changeable(me, id)))) throw notFound();
    await changed(me, partner);
    res.json({ success: true, data: { _id: id } });
  })
);

export default router;
