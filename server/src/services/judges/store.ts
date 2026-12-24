import type { Types } from "mongoose";
import { PracticeHandle, sameHandle, IPracticeHandle, Platform } from "../../models/PracticeHandle";
import { PracticeSolve } from "../../models/PracticeSolve";
import { studyToday } from "../studyDay";
import type { JudgeSnapshot } from "./types";

type UserId = Types.ObjectId | string;

const turns = new Map<string, Promise<unknown>>();

/** Runs writes for one person's platform one at a time, so a handle change cannot interleave with a sync. */
function inTurn<T>(userId: UserId, platform: Platform, work: () => Promise<T>): Promise<T> {
  const key = `${userId}:${platform}`;
  const result = (turns.get(key) ?? Promise.resolve()).then(work);
  const settled = result.catch(() => {});
  turns.set(key, settled);
  void settled.then(() => {
    if (turns.get(key) === settled) turns.delete(key);
  });
  return result;
}

const NO_STATS = {
  fetchedAt: null,
  lastGoodAt: null,
  ok: null,
  error: null,
  solved: null,
  easy: null,
  medium: null,
  hard: null,
  rating: null,
  maxRating: null,
  rankLabel: null,
  contests: null,
  highWater: null,
  fullHistory: null,
};

/** Removes a previous handle's solves. Runs again until it has succeeded. */
async function clearOldSolves(userId: UserId, platform: Platform): Promise<void> {
  await PracticeSolve.deleteMany({ userId, platform });
  await PracticeHandle.updateOne({ userId, platform }, { $unset: { clearing: 1 } });
}

/**
 * Stats and solves belong to a handle, so they go when it changes. An empty handle disconnects.
 * `expected` is the handle the caller last saw; if it is no longer the current one,
 * nothing is changed and the answer is false.
 */
export function setHandle(
  userId: UserId,
  platform: Platform,
  handle: string,
  now: number,
  expected?: string,
): Promise<boolean> {
  return inTurn(userId, platform, async () => {
    const stored = await PracticeHandle.findOne({ userId, platform }).lean();
    const current = stored?.handle ?? "";
    // What an earlier change left behind goes first. With no handle, no solve is current.
    if (stored?.clearing || (!stored && !handle)) await clearOldSolves(userId, platform);
    if (expected !== undefined && current !== expected) return false;
    if (current === handle) return true;
    // Respelt only: the same account, so its history and numbers stay.
    if (current && sameHandle(current, handle)) {
      return (await PracticeHandle.updateOne({ userId, platform, handle: current }, { $set: { handle } })).matchedCount > 0;
    }
    const fields = { handle, since: new Date(now), ...NO_STATS, clearing: true };
    // The handle goes first: from here no earlier fetch can commit. Each write names
    // the handle it replaces, so a change made elsewhere in the meantime is left alone.
    let changed: number;
    if (!current) {
      const added = await PracticeHandle.updateOne({ userId, platform }, { $setOnInsert: fields }, { upsert: true });
      changed = added.upsertedCount;
    } else if (!handle) {
      changed = (await PracticeHandle.deleteOne({ userId, platform, handle: current })).deletedCount;
    } else {
      changed = (await PracticeHandle.updateOne({ userId, platform, handle: current }, { $set: fields })).matchedCount;
    }
    if (!changed) return false;
    await clearOldSolves(userId, platform);
    return true;
  });
}

/** More than anyone has solved, and more than anyone solves between two refreshes. */
const MAX_CODECHEF_TOTAL = 100_000;
const MAX_CODECHEF_RISE = 500;

const plausible = (total: number, highWater: number | null) =>
  total <= MAX_CODECHEF_TOTAL && (highWater === null || total - highWater <= MAX_CODECHEF_RISE);

/**
 * Stores what a fetch returned, or records its failure, only while the handle and the
 * attempt that started it are still the current ones.
 */
export function commitAttempt(item: IPracticeHandle, now: number, snapshot: JudgeSnapshot | null): Promise<void> {
  const { userId, platform, handle, since } = item;
  const current = { userId, platform, handle, since, attemptAt: new Date(now) };
  return inTurn(userId, platform, async () => {
    const old = await PracticeHandle.findOne(current).lean();
    if (!old) return;
    // Before this handle's solves go in, so a later cleanup cannot take them.
    if (old.clearing) await clearOldSolves(userId, platform);
    // Checked before any record is made for the difference.
    if (!snapshot || (platform === "codechef" && !plausible(snapshot.solved, old.highWater))) {
      await PracticeHandle.updateOne(current, {
        $set: { fetchedAt: new Date(now), ok: false, error: "Refresh failed" },
      });
      return;
    }

    const solves = snapshot.solves.map((solve) => ({ ...solve }));
    if (platform === "codechef" && old.highWater !== null) {
      // Each solve is named by the total it reached, so retrying a write adds nothing.
      for (let total = old.highWater + 1; total <= snapshot.solved; total++) {
        solves.push({
          key: `delta:${since.getTime()}:${total}`,
          title: "CodeChef problem",
          url: null,
          difficulty: null,
          solvedAt: now,
        });
      }
    }
    if (solves.length) {
      await PracticeSolve.bulkWrite(
        solves.flatMap((solve) => {
          const key = { userId, platform, problemKey: solve.key };
          const solvedAt = new Date(solve.solvedAt);
          const fields = {
            title: solve.title,
            url: solve.url,
            difficulty: solve.difficulty,
            solvedAt,
            date: studyToday(solvedAt),
          };
          return [
            { updateOne: { filter: key, update: { $setOnInsert: fields }, upsert: true } },
            // The first acceptance of a problem is the one that counts.
            { updateOne: { filter: { ...key, solvedAt: { $gt: solvedAt } }, update: { $set: fields } } },
          ];
        }),
      );
    }

    const solved =
      platform === "codeforces" ? await PracticeSolve.countDocuments({ userId, platform }) : snapshot.solved;
    await PracticeHandle.updateOne(current, {
      $set: {
        fetchedAt: new Date(now),
        lastGoodAt: new Date(now),
        ok: true,
        error: null,
        solved,
        easy: snapshot.easy,
        medium: snapshot.medium,
        hard: snapshot.hard,
        rating: snapshot.rating,
        maxRating: snapshot.maxRating,
        rankLabel: snapshot.rankLabel,
        contests: snapshot.contests,
        ...(snapshot.fullHistory ? { fullHistory: true } : {}),
        highWater: platform === "codechef" ? Math.max(old.highWater ?? 0, snapshot.solved) : null,
      },
    });
  });
}
