import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fetchCodeChef } from "../src/services/judges/codechef";
import { fetchCodeforces } from "../src/services/judges/codeforces";
import { fetchLeetCode } from "../src/services/judges/leetcode";
import { fetchCodeChefContests, fetchCodeforcesContests, fetchLeetCodeContests } from "../src/services/judges/contests";
import type { JudgeFetcher } from "../src/services/judges/types";

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8");
const serve = (body: string, init?: ResponseInit): JudgeFetcher => async () => new Response(body, init);
const noWait = async () => {};

test("CodeChef profile numbers", async () => {
  const s = await fetchCodeChef("chef", serve(fixture("codechef-profile.html")));
  assert.equal(s.solved, 321);
  assert.equal(s.rating, 1842);
  assert.equal(s.rankLabel, "4★");
  assert.deepEqual(s.solves, []);
  await assert.rejects(fetchCodeChef("chef", serve("<html></html>")));
});

test("LeetCode counts and accepts; incomplete data fails", async () => {
  const s = await fetchLeetCode("leet", serve(fixture("leetcode-profile.json")));
  assert.deepEqual([s.solved, s.easy, s.medium, s.hard, s.contests], [142, 60, 67, 15, 18]);
  assert.equal(s.rating, 1685);
  assert.equal(s.solves[0].key, "two-sum");
  assert.equal(s.solves[0].solvedAt, 1609459200000);
  const broken = JSON.parse(fixture("leetcode-profile.json"));
  broken.data.matchedUser.submitStats.acSubmissionNum.pop();
  await assert.rejects(fetchLeetCode("leet", serve(JSON.stringify(broken))));
  await assert.rejects(fetchLeetCode("leet", serve("{}", { status: 500 })));
});

test("Codeforces keeps the earliest accept, spaces requests and only calls its own host", async () => {
  const urls: string[] = [];
  const waits: number[] = [];
  const fetcher: JudgeFetcher = async (url, init) => {
    urls.push(url);
    assert.equal(init?.redirect, "error");
    assert.ok(init?.signal);
    const name = url.includes("user.info") ? "info" : url.includes("user.rating") ? "rating" : "status";
    return new Response(fixture(`codeforces-user-${name}.json`));
  };
  const s = await fetchCodeforces("cf", fetcher, async (ms) => void waits.push(ms));
  assert.equal(s.solved, 1);
  assert.equal(s.rating, 1850);
  assert.equal(s.contests, 1);
  assert.equal(s.solves[0].key, "2034A");
  assert.equal(s.solves[0].solvedAt, 1609459200000);
  assert.ok(urls.every((u) => u.startsWith("https://codeforces.com/api/")));
  assert.equal(new URL(urls[2]).searchParams.get("count"), "200");
  assert.ok(waits.length >= 2);
});

test("Contest lists from all three judges", async () => {
  const cf = await fetchCodeforcesContests(serve(fixture("codeforces-contests.json")), noWait);
  const lc = await fetchLeetCodeContests(serve(fixture("leetcode-contests.json")));
  const cc = await fetchCodeChefContests(serve(fixture("codechef-contests.json")));
  assert.deepEqual([...cf, ...lc, ...cc].map((c) => c.id), ["cf:2034", "lc:weekly-contest-490", "cc:START200"]);
  assert.equal(cc[0].durationS, 7200);
  await assert.rejects(fetchCodeChefContests(serve("{}")));
});

test("Responses over 4 MB are refused", async () => {
  const big = " ".repeat(4 * 1024 * 1024 + 1) + "Total Problems Solved: 1";
  await assert.rejects(fetchCodeChef("chef", serve(big)), /4 MB/);
  await assert.rejects(fetchCodeChef("chef", serve("x", { headers: { "content-length": "99999999" } })), /4 MB/);
});
