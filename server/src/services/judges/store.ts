import type { Types } from "mongoose";
import { PracticeHandle, IPracticeHandle, Platform } from "../../models/PracticeHandle";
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
};

/** Stats and solves belong to a handle, so they go when it changes. An empty handle disconnects. */
export function setHandle(userId: UserId, platform: Platform, handle: string, now: number): Promise<void> {
  return inTurn(userId, platform, async () => {
    const current = await PracticeHandle.findOne({ userId, platform }).lean();
    if ((current?.handle ?? "") === handle) return;
    // The handle goes first: from here no earlier fetch can commit.
    if (!handle) await PracticeHandle.deleteOne({ userId, platform });
    else {
      await PracticeHandle.updateOne(
        { userId, platform },
        { $set: { handle, since: new Date(now), ...NO_STATS } },
        { upsert: true },
      );
    }
    await PracticeSolve.deleteMany({ userId, platform });
  });
}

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
    if (!snapshot) {
      await PracticeHandle.updateOne(current, {
        $set: { fetchedAt: new Date(now), ok: false, error: "Refresh failed" },
      });
      return;
    }

    const solves = snapshot.solves.map((solve) => ({ ...solve }));
    if (platform === "codechef" && old.highWater !== null) {
      for (let n = 1; n <= snapshot.solved - old.highWater; n++) {
        solves.push({
          key: `delta:${now}:${n}`,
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
        highWater: platform === "codechef" ? Math.max(old.highWater ?? 0, snapshot.solved) : null,
      },
    });
  });
}
