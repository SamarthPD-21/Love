import type { JudgeSnapshot } from "./types";
import {
  array,
  finite,
  fetchOptions,
  record,
  requireOk,
  requireRecord,
  responseJson,
  string,
  type JudgeFetcher,
  type Wait,
} from "./types";

const API = "https://codeforces.com/api";
const RECENT = 200;
const PAGE = 1000;
/** A history longer than this is read no further back. */
const MAX_PAGES = 20;

function parseCodeforces(userInfoValue: unknown, ratingValue: unknown, statusValue: unknown): JudgeSnapshot {
  const userInfo = requireRecord(userInfoValue, "Codeforces user.info");
  const ratings = requireRecord(ratingValue, "Codeforces user.rating");
  const status = requireRecord(statusValue, "Codeforces user.status");
  if (userInfo.status !== "OK" || ratings.status !== "OK" || status.status !== "OK") {
    throw new Error("Codeforces API returned a failure status");
  }
  if (!Array.isArray(userInfo.result) || !Array.isArray(ratings.result) || !Array.isArray(status.result)) {
    throw new Error("Codeforces API response shape was invalid");
  }
  const user = record(array(userInfo.result)[0]);
  if (!user) throw new Error("Codeforces user was not found");
  const history = array(ratings.result);
  const latest = record(history[history.length - 1]);
  const solvesByKey = new Map<string, JudgeSnapshot["solves"][number]>();
  for (const raw of array(status.result)) {
    const submission = record(raw);
    if (!submission || submission.verdict !== "OK") continue;
    const problem = record(submission.problem);
    const contestId = finite(submission.contestId) ?? finite(problem?.contestId);
    const index = string(problem?.index);
    const title = string(problem?.name);
    const submittedAt = finite(submission.creationTimeSeconds);
    if (contestId === null || !index || !title || submittedAt === null) continue;
    const key = `${contestId}${index}`;
    const existing = solvesByKey.get(key);
    if (!existing || submittedAt * 1000 < existing.solvedAt) {
      solvesByKey.set(key, {
        key,
        title,
        url: `https://codeforces.com/problemset/problem/${contestId}/${encodeURIComponent(index)}`,
        difficulty: finite(problem?.rating)?.toString() ?? null,
        solvedAt: submittedAt * 1000,
      });
    }
  }
  const solves = [...solvesByKey.values()];
  return {
    platform: "codeforces",
    solved: solves.length,
    easy: null,
    medium: null,
    hard: null,
    rating: finite(latest?.newRating) ?? finite(user.rating),
    maxRating: finite(user.maxRating),
    rankLabel: string(user.rank),
    contests: history.length,
    solves,
  };
}

let queue = Promise.resolve();
let last = -Infinity;
export async function codeforcesJson(
  url: string,
  fetcher: JudgeFetcher,
  pause: Wait = wait,
): Promise<unknown> {
  const turn = queue.then(async () => {
    const delay = last + 2000 - Date.now();
    if (delay > 0) await pause(delay);
    last = Date.now();
  });
  queue = turn.catch(() => {});
  await turn;
  const response = await fetcher(url, fetchOptions());
  requireOk(response, "Codeforces");
  return responseJson(response, "Codeforces");
}

const wait: Wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Every accepted submission, a page at a time through the same spaced queue. */
async function fullStatus(
  handle: string,
  fetcher: JudgeFetcher,
  pause: Wait,
  expired: () => boolean,
): Promise<unknown> {
  const accepted: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    if (expired()) throw new Error("Codeforces history took too long to read");
    const value = requireRecord(
      await codeforcesJson(`${API}/user.status?handle=${handle}&from=${page * PAGE + 1}&count=${PAGE}`, fetcher, pause),
      "Codeforces user.status",
    );
    if (value.status !== "OK" || !Array.isArray(value.result)) {
      throw new Error("Codeforces API response shape was invalid");
    }
    for (const submission of value.result) {
      if (record(submission)?.verdict === "OK") accepted.push(submission);
    }
    if (value.result.length < PAGE) break;
  }
  return { status: "OK", result: accepted };
}

/** With `history`, reads all submissions instead of the latest ones, giving up once it has expired. */
export async function fetchCodeforces(
  handle: string,
  fetcher: JudgeFetcher = fetch,
  pause: Wait = wait,
  history?: { expired: () => boolean },
): Promise<JudgeSnapshot> {
  const encoded = encodeURIComponent(handle);
  const userInfo = await codeforcesJson(`${API}/user.info?handles=${encoded}`, fetcher, pause);

  const ratings = await codeforcesJson(`${API}/user.rating?handle=${encoded}`, fetcher, pause);

  const status = history
    ? await fullStatus(encoded, fetcher, pause, history.expired)
    : await codeforcesJson(`${API}/user.status?handle=${encoded}&from=1&count=${RECENT}`, fetcher, pause);
  return { ...parseCodeforces(userInfo, ratings, status), fullHistory: !!history };
}
