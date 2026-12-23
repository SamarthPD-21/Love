import { randomUUID } from "crypto";
import type { Types } from "mongoose";
import { PracticeHandle, IPracticeHandle, Platform } from "../../models/PracticeHandle";
import { PracticeContest, PracticeFeed } from "../../models/PracticeContest";
import { PracticeSync } from "../../models/PracticeSync";
import { emitToUser } from "../../sockets";
import { fetchCodeChef } from "./codechef";
import { fetchCodeforces } from "./codeforces";
import { fetchCodeChefContests, fetchCodeforcesContests, fetchLeetCodeContests } from "./contests";
import { fetchLeetCode } from "./leetcode";
import { commitAttempt } from "./store";
import type { JudgeContest, JudgeFetcher, JudgeSnapshot, Wait } from "./types";

const STALE_AFTER_MS = 30 * 60_000;
const FORCE_FLOOR_MS = 60_000;
const CONTESTS_REFRESH_AFTER_MS = 60 * 60_000;
/** Longer than any honest sync, so a crashed one frees the lease soon after. */
const LEASE_MS = 2 * 60_000;

/** What the outside world provides. Tests replace these. */
export const syncDeps: { fetcher: JudgeFetcher; wait: Wait; now: () => number } = {
  fetcher: (url, init) => fetch(url, init),
  wait: (milliseconds) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds)),
  now: () => Date.now(),
};

/** The signed-in person first, then the partner if there is one. */
export type Members = Array<Types.ObjectId | string>;

export function notifyPractice(members: Members): void {
  for (const id of members) emitToUser(String(id), "study_changed", { area: "practice" });
}

const leaseKey = (members: Members) => `couple:${members.map(String).sort().join(":")}`;

const fetchByPlatform: Record<Platform, (handle: string) => Promise<JudgeSnapshot>> = {
  leetcode: (handle) => fetchLeetCode(handle, syncDeps.fetcher),
  codeforces: (handle) => fetchCodeforces(handle, syncDeps.fetcher, syncDeps.wait),
  codechef: (handle) => fetchCodeChef(handle, syncDeps.fetcher),
};

const contestLoaders: Record<Platform, () => Promise<JudgeContest[]>> = {
  leetcode: () => fetchLeetCodeContests(syncDeps.fetcher),
  codeforces: () => fetchCodeforcesContests(syncDeps.fetcher, syncDeps.wait),
  codechef: () => fetchCodeChefContests(syncDeps.fetcher),
};

function needsRefresh(item: IPracticeHandle, now: number, force: boolean): boolean {
  if (item.attemptAt && now - item.attemptAt.getTime() < FORCE_FLOOR_MS) return false;
  const fetchedAt = item.fetchedAt?.getTime() ?? 0;
  if (fetchedAt < item.since.getTime()) return true;
  return now - fetchedAt >= (force ? FORCE_FLOOR_MS : STALE_AFTER_MS);
}

async function isStale(members: Members, now: number): Promise<boolean> {
  const handles = await PracticeHandle.find({ userId: { $in: members } }).lean();
  if (handles.some((item) => needsRefresh(item, now, false))) return true;
  const recent = await PracticeFeed.countDocuments({
    attemptedAt: { $gt: new Date(now - CONTESTS_REFRESH_AFTER_MS) },
  });
  return recent < Object.keys(contestLoaders).length;
}

/** True if this call changed the document; false if the filter did not match an existing one. */
async function claim(write: () => Promise<{ modifiedCount: number; upsertedCount: number }>): Promise<boolean> {
  try {
    const result = await write();
    return result.modifiedCount + result.upsertedCount > 0;
  } catch (error) {
    // The upsert collided with a document the filter excluded: someone else holds it.
    if ((error as { code?: number }).code === 11000) return false;
    throw error;
  }
}

async function refreshHandle(item: IPracticeHandle, now: number): Promise<void> {
  const { userId, platform, handle, since } = item;
  const claimed = await PracticeHandle.updateOne(
    {
      userId,
      platform,
      handle,
      since,
      $or: [{ attemptAt: null }, { attemptAt: { $lte: new Date(now - FORCE_FLOOR_MS) } }],
    },
    { $set: { attemptAt: new Date(now) } },
  );
  if (!claimed.modifiedCount) return;
  let snapshot: JudgeSnapshot | null = null;
  try {
    snapshot = await fetchByPlatform[platform](handle);
  } catch {
    // The last good numbers stay; the failure is recorded.
  }
  await commitAttempt(item, now, snapshot);
}

/** Reloads one platform's contest list, at most once an hour. A failed load keeps the old list. */
async function refreshContests(platform: Platform, now: number): Promise<void> {
  const attemptedAt = new Date(now);
  const claimed = await claim(() =>
    PracticeFeed.updateOne(
      { _id: platform, attemptedAt: { $lte: new Date(now - CONTESTS_REFRESH_AFTER_MS) } },
      { $set: { attemptedAt } },
      { upsert: true },
    ),
  );
  if (!claimed) return;
  try {
    const contests = await contestLoaders[platform]();
    const current = await PracticeFeed.updateOne({ _id: platform, attemptedAt }, { $set: { goodAt: attemptedAt, error: null } });
    if (!current.matchedCount || !contests.length) return; // A newer refresh has taken over.
    await PracticeContest.bulkWrite(
      contests.map(({ id, startsAt, ...contest }) => ({
        updateOne: {
          filter: { _id: id },
          update: { $set: { ...contest, startsAt: new Date(startsAt) } },
          upsert: true,
        },
      })),
    );
  } catch {
    await PracticeFeed.updateOne({ _id: platform, attemptedAt }, { $set: { error: "Contest refresh failed" } });
  }
}

async function runSync(members: Members, force: boolean): Promise<void> {
  const now = syncDeps.now();
  // A manual sync refreshes only the caller's handles.
  const handles = await PracticeHandle.find({ userId: { $in: force ? members.slice(0, 1) : members } }).lean();
  const results = await Promise.allSettled([
    ...handles.filter((item) => needsRefresh(item, now, force)).map((item) => refreshHandle(item, now)),
    ...(Object.keys(contestLoaders) as Platform[]).map((platform) => refreshContests(platform, now)),
  ]);
  for (const result of results) {
    if (result.status === "rejected") console.error("Practice sync step failed:", result.reason);
  }
}

const running = new Set<Promise<void>>();

/** Resolves once every background sync in this process has finished. */
export async function syncIdle(): Promise<void> {
  while (running.size) await Promise.all(running);
}

/** Starts a background sync unless one already runs for this couple. Never waits on the network. */
async function startSync(members: Members, force: boolean): Promise<void> {
  const _id = leaseKey(members);
  const now = syncDeps.now();
  const token = randomUUID();
  const claimed = await claim(() =>
    PracticeSync.updateOne(
      { _id, $or: [{ runningUntil: null }, { runningUntil: { $lte: new Date(now) } }] },
      { $set: { runningUntil: new Date(now + LEASE_MS), token } },
      { upsert: true },
    ),
  );
  if (!claimed) return;
  const job: Promise<void> = runSync(members, force)
    .catch((error) => console.error("Practice sync failed:", error))
    .then(async () => {
      await PracticeSync.updateOne({ _id, token }, { $set: { runningUntil: null } });
      notifyPractice(members);
    })
    .catch((error) => console.error("Practice sync could not finish:", error))
    .finally(() => running.delete(job));
  running.add(job);
}

/** Starts a sync if anything is out of date. Returns whether one is running. */
export async function syncIfStale(members: Members): Promise<boolean> {
  const now = syncDeps.now();
  if (await isStale(members, now)) {
    await startSync(members, false);
    return true;
  }
  return !!(await PracticeSync.exists({ _id: leaseKey(members), runningUntil: { $gt: new Date(now) } }));
}

/** A sync asked for by the first member. Returns false within a minute of their last one. */
export async function requestSync(members: Members): Promise<boolean> {
  const now = syncDeps.now();
  const allowed = await claim(() =>
    PracticeSync.updateOne(
      { _id: `user:${members[0]}`, $or: [{ manualAt: null }, { manualAt: { $lte: new Date(now - FORCE_FLOOR_MS) } }] },
      { $set: { manualAt: new Date(now) } },
      { upsert: true },
    ),
  );
  if (!allowed) return false;
  await startSync(members, true);
  return true;
}
