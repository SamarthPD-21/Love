import { codeforcesJson } from "./codeforces";
import type { Platform } from "../../models/PracticeHandle";
import {
  array,
  finite,
  fetchOptions,
  record,
  requireOk,
  requireRecord,
  responseJson,
  string,
  type JudgeContest,
  type JudgeFetcher,
  type Wait,
} from "./types";

function epochMs(value: unknown): number | null {
  const numeric = finite(value);
  if (numeric !== null) return numeric < 10_000_000_000 ? numeric * 1000 : numeric;
  const text = string(value);
  if (!text) return null;
  const withTimezone = /(?:Z|[+-]\d\d:\d\d)$/i.test(text) ? text : `${text}+05:30`;
  const parsed = Date.parse(withTimezone);
  return Number.isFinite(parsed) ? parsed : null;
}

function makeContest(
  id: string | null,
  platform: Platform,
  name: string | null,
  url: string | null,
  startsAt: number | null,
  durationS: number | null,
): JudgeContest | null {
  if (!id || !name || startsAt === null || durationS === null || durationS < 0) return null;
  return {
    id,
    platform,
    name: name.slice(0, 200),
    url: url ?? "",
    startsAt,
    durationS,
  };
}

function parseCodeforcesContests(value: unknown): JudgeContest[] {
  const root = requireRecord(value, "Codeforces contest.list");
  if (root.status !== "OK") throw new Error("Codeforces contest.list returned a failure status");
  if (!Array.isArray(root.result)) throw new Error("Codeforces contest.list response shape was invalid");
  return array(root.result).flatMap((raw) => {
    const row = record(raw);
    if (row?.phase !== "BEFORE") return [];
    const id = finite(row.id);
    const name = string(row.name);
    const code = id?.toString() ?? null;
    const starts = finite(row.startTimeSeconds);
    const contest = makeContest(
      code ? `cf:${code}` : null,
      "codeforces",
      name,
      code ? `https://codeforces.com/contests/${code}` : null,
      starts === null ? null : starts * 1000,
      finite(row.durationSeconds),
    );
    return contest ? [contest] : [];
  });
}

function parseCodeChefContests(value: unknown): JudgeContest[] {
  const root = requireRecord(value, "CodeChef contests");
  const future = root.future_contests ?? record(root.data)?.future_contests;
  if (!Array.isArray(future)) throw new Error("CodeChef contests response shape was invalid");
  const entries = array(future);
  return entries.flatMap((raw) => {
    const row = record(raw);
    const code = string(row?.contest_code) ?? string(row?.code) ?? string(row?.id);
    const title = string(row?.contest_name) ?? string(row?.name);
    const start = epochMs(row?.contest_start_date ?? row?.start_date ?? row?.startTime);
    const duration = finite(row?.contest_duration ?? row?.duration);
    const durationS = duration === null ? null : duration * 60;
    const contest = makeContest(
      code ? `cc:${code}` : null,
      "codechef",
      title,
      code ? `https://www.codechef.com/${encodeURIComponent(code)}` : null,
      start,
      durationS,
    );
    return contest ? [contest] : [];
  });
}

function parseLeetCodeContests(value: unknown): JudgeContest[] {
  const root = requireRecord(value, "LeetCode contests");
  if (array(root.errors).length > 0) throw new Error("LeetCode contests GraphQL returned errors");
  const data = record(root.data);
  if (!Array.isArray(data?.upcomingContests)) {
    throw new Error("LeetCode contests response shape was invalid");
  }
  const entries = array(data.upcomingContests);
  return entries.flatMap((raw) => {
    const row = record(raw);
    const slug = string(row?.titleSlug);
    const contest = makeContest(
      slug ? `lc:${slug}` : null,
      "leetcode",
      string(row?.title),
      slug ? `https://leetcode.com/contest/${encodeURIComponent(slug)}/` : null,
      epochMs(row?.startTime),
      finite(row?.duration),
    );
    return contest ? [contest] : [];
  });
}

async function getJson(url: string, fetcher: JudgeFetcher): Promise<unknown> {
  const response = await fetcher(url, fetchOptions());
  requireOk(response, "Contest service");
  return responseJson(response, "Contest service");
}

export async function fetchCodeforcesContests(
  fetcher: JudgeFetcher = fetch,
  wait?: Wait,
): Promise<JudgeContest[]> {
  return parseCodeforcesContests(
    await codeforcesJson("https://codeforces.com/api/contest.list?gym=false", fetcher, wait),
  );
}

export async function fetchCodeChefContests(fetcher: JudgeFetcher = fetch): Promise<JudgeContest[]> {
  return parseCodeChefContests(await getJson("https://www.codechef.com/api/list/contests/all", fetcher));
}

export async function fetchLeetCodeContests(fetcher: JudgeFetcher = fetch): Promise<JudgeContest[]> {
  const response = await fetcher("https://leetcode.com/graphql", {
    ...fetchOptions(),
    method: "POST",
    headers: {
      "User-Agent": "study-planner",
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: "{ upcomingContests { title titleSlug startTime duration } }",
    }),
  });
  requireOk(response, "LeetCode contests");
  return parseLeetCodeContests(await responseJson(response, "LeetCode contests"));
}
