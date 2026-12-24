import { Router, Request, Response, NextFunction } from "express";
import { handleSchema } from "../../services/studyFields";
import { z } from "zod";
import { User, IUser } from "../../models/User";
import { PracticeHandle } from "../../models/PracticeHandle";
import { PracticeSolve } from "../../models/PracticeSolve";
import { PracticeContest } from "../../models/PracticeContest";
import { PracticePlan } from "../../models/PracticePlan";
import { PracticeTarget, DEFAULT_TARGET } from "../../models/PracticeTarget";
import { linkedPartner } from "../../services/couple";
import { addDays, studyToday } from "../../services/studyDay";
import { importRunning } from "../../services/importLock";
import { setHandle } from "../../services/judges/store";
import { notifyPractice, requestSync, syncDeps, syncIfStale } from "../../services/judges/sync";

const HISTORY_DAYS = 28;
const CONTESTS_AHEAD_MS = 14 * 86_400_000;

const router = Router();

const targetSchema = z.object({ target: z.number().int().min(1).max(20) });
const planSchema = z.object({ going: z.boolean() });

type Couple = { me: IUser; partner: IUser | null };

/** Wraps a handler with the signed-in user and, if linked, their partner. */
function withCouple(handler: (couple: Couple, req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const me = await User.findById(req.userId);
      if (!me) {
        res.status(404).json({ error: "User not found" });
        return;
      }
      const partner = await linkedPartner(me);
      await handler({ me, partner }, req, res);
    } catch (error) {
      next(error);
    }
  };
}

const membersOf = ({ me, partner }: Couple) => (partner ? [me._id, partner._id] : [me._id]);

function parse<T>(schema: z.ZodType<T>, body: unknown, res: Response): T | null {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  res.status(400).json({ error: `${issue.path.join(".") || "body"}: ${issue.message}` });
  return null;
}

/** An ordinary web address, or null for anything that is not safe to open. */
function safeUrl(value: string | null): string | null {
  if (!value || /\s/.test(value) || value.length > 400 || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : value;
  } catch {
    return null;
  }
}

async function personView(user: IUser, today: string) {
  const dates = Array.from({ length: HISTORY_DAYS }, (_, i) => addDays(today, i - HISTORY_DAYS + 1));
  const [handles, target] = await Promise.all([
    PracticeHandle.find({ userId: user._id }).sort({ platform: 1 }).lean(),
    PracticeTarget.findOne({ userId: user._id }).lean(),
  ]);
  // Only solves made since the current handle was connected are counted.
  const solves = handles.length
    ? await PracticeSolve.find({
        userId: user._id,
        date: { $gte: dates[0], $lte: today },
        $or: handles.map(({ platform, since }) => ({ platform, solvedAt: { $gte: since } })),
      })
        .sort({ solvedAt: -1, title: 1 })
        .lean()
    : [];
  const counts = new Map<string, number>();
  for (const solve of solves) counts.set(solve.date, (counts.get(solve.date) ?? 0) + 1);
  const todaySolves = solves
    .filter((solve) => solve.date === today)
    .map(({ platform, title, url, difficulty, solvedAt }) => ({
      platform,
      title,
      url: safeUrl(url),
      difficulty,
      solvedAt: solvedAt.toISOString(),
    }));

  return {
    _id: String(user._id),
    name: user.name,
    avatar: user.avatar,
    target: target?.target ?? DEFAULT_TARGET,
    todayCount: todaySolves.length,
    handles: handles.map(({ platform, handle, ok, error, solved, rating, fetchedAt, lastGoodAt }) => ({
      platform,
      handle,
      ok,
      error,
      solved,
      rating,
      fetchedAt: fetchedAt?.toISOString() ?? null,
      lastGoodAt: lastGoodAt?.toISOString() ?? null,
    })),
    todaySolves,
    history: dates.map((date) => ({ date, count: counts.get(date) ?? 0 })),
  };
}

/** Upcoming contests, showing only this couple's plans. */
async function contestViews(couple: Couple, now: number) {
  const contests = await PracticeContest.find({
    startsAt: { $gte: new Date(now), $lt: new Date(now + CONTESTS_AHEAD_MS) },
  })
    .sort({ startsAt: 1, _id: 1 })
    .lean();
  const plans = await PracticePlan.find({
    userId: { $in: membersOf(couple) },
    contestId: { $in: contests.map((contest) => contest._id) },
  })
    .sort({ userId: 1 })
    .lean();
  return contests.map(({ _id, platform, name, url, startsAt, durationS }) => ({
    _id,
    platform,
    name,
    url: safeUrl(url) ?? "",
    startsAt: startsAt.toISOString(),
    durationS,
    going: plans.filter((plan) => plan.contestId === _id).map((plan) => String(plan.userId)),
  }));
}

router.get(
  "/",
  withCouple(async (couple, _req, res) => {
    const now = syncDeps.now();
    const today = studyToday(new Date(now));
    const [me, partner, contests] = await Promise.all([
      personView(couple.me, today),
      couple.partner ? personView(couple.partner, today) : null,
      contestViews(couple, now),
    ]);
    const syncing = await syncIfStale(membersOf(couple));
    res.json({ success: true, data: { today, me, partner, contests, syncing } });
  }),
);

router.put(
  "/handles",
  withCouple(async (couple, req, res) => {
    const body = parse(handleSchema, req.body, res);
    if (!body) return;
    // The import adds solves under the handles it found; changing one now would mix two histories.
    if (await importRunning()) {
      res.status(409).json({ error: "Your study history is being imported. Try again in a few minutes." });
      return;
    }
    if (!(await setHandle(couple.me._id, body.platform, body.handle, syncDeps.now(), body.expected))) {
      res.status(409).json({ error: "This handle was changed somewhere else. Check it and try again." });
      return;
    }
    notifyPractice(membersOf(couple));
    res.json({ success: true, data: { platform: body.platform, handle: body.handle } });
  }),
);

router.put(
  "/target",
  withCouple(async (couple, req, res) => {
    const body = parse(targetSchema, req.body, res);
    if (!body) return;
    await PracticeTarget.updateOne({ userId: couple.me._id }, { $set: { target: body.target } }, { upsert: true });
    notifyPractice(membersOf(couple));
    res.json({ success: true, data: { target: body.target } });
  }),
);

router.put(
  "/contests/:id/plan",
  withCouple(async (couple, req, res) => {
    const body = parse(planSchema, req.body, res);
    if (!body) return;
    const contest = await PracticeContest.findById(String(req.params.id)).lean();
    if (!contest) {
      res.status(404).json({ error: "Contest not found" });
      return;
    }
    const plan = { userId: couple.me._id, contestId: contest._id };
    if (!body.going) await PracticePlan.deleteOne(plan);
    else if (contest.startsAt.getTime() <= syncDeps.now()) {
      res.status(409).json({ error: "That contest has already started" });
      return;
    } else await PracticePlan.updateOne(plan, { $setOnInsert: plan }, { upsert: true });
    notifyPractice(membersOf(couple));
    res.json({ success: true, data: { going: body.going } });
  }),
);

router.post(
  "/sync",
  withCouple(async (couple, _req, res) => {
    const outcome = await requestSync(membersOf(couple));
    if (outcome === "limited") {
      res.status(429).json({ error: "Synced a moment ago. Try again in a minute." });
      return;
    }
    if (outcome === "busy") {
      res.status(409).json({ error: "A sync is already running. Try again in a moment." });
      return;
    }
    res.json({ success: true, data: { syncing: true } });
  }),
);

export default router;
