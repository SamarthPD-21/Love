import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { io as connectSocket } from "socket.io-client";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { initSockets } from "../src/sockets";
import { syncDeps, syncIdle } from "../src/services/judges/sync";
import { setHandle } from "../src/services/judges/store";
import { PracticeHandle } from "../src/models/PracticeHandle";
import { PracticeSolve } from "../src/models/PracticeSolve";
import { PracticeContest, PracticeFeed } from "../src/models/PracticeContest";
import { PracticePlan } from "../src/models/PracticePlan";
import { PracticeTarget } from "../src/models/PracticeTarget";
import { PracticeSync } from "../src/models/PracticeSync";

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8");
const MINUTE = 60_000;
/** 23:59 on 15 December in Kolkata. */
let clock = Date.parse("2026-12-15T18:29:00Z");
const feed = { total: 321, down: false };
let requests: string[] = [];
/** While set, judge requests wait for it. */
let gate: Promise<void> | null = null;
let onRequest: ((url: string) => Promise<void>) | null = null;

syncDeps.now = () => clock;
syncDeps.wait = async () => {};
syncDeps.fetcher = async (url) => {
  requests.push(url);
  await gate;
  await onRequest?.(url);
  if (feed.down) return new Response("down", { status: 503 });
  if (url.startsWith("https://www.codechef.com/users/"))
    return new Response(fixture("codechef-profile.html").replace("321", String(feed.total)));
  if (url.startsWith("https://leetcode.com/graphql?username="))
    return new Response(fixture("leetcode-profile.json"));
  if (url === "https://leetcode.com/graphql") return new Response(fixture("leetcode-contests.json"));
  if (url.includes("contest.list")) return new Response(fixture("codeforces-contests.json"));
  if (url.includes("/list/contests")) return new Response(fixture("codechef-contests.json"));
  for (const name of ["info", "rating", "status"])
    if (url.includes(`codeforces.com/api/user.${name}`)) return new Response(fixture(`codeforces-user-${name}.json`));
  throw new Error("Unexpected request " + url);
};

let base = "";

before(async () => {
  base = await start((server) => void initSockets(server));
  await Promise.all(
    [PracticeHandle, PracticeSolve, PracticeContest, PracticeFeed, PracticePlan, PracticeTarget, PracticeSync].map(
      (model) => (model as any).init(),
    ),
  );
});
after(async () => {
  await syncIdle();
  await stop();
});
beforeEach(async () => {
  gate = null;
  onRequest = null;
  await syncIdle();
  await Promise.all([PracticeFeed.deleteMany({}), PracticeContest.deleteMany({})]);
  feed.total = 321;
  feed.down = false;
  requests = [];
});

let tag = 0;
async function couple() {
  const { a, b } = await makeCouple(`p${++tag}`);
  return { a, b, ta: tokenFor(a._id), tb: tokenFor(b._id) };
}
const get = async (token: string) => (await call("GET", "/api/study/practice", token)).body.data;
const put = (token: string, what: string, body: unknown) => call("PUT", `/api/study/practice/${what}`, token, body);
const sync = (token: string) => call("POST", "/api/study/practice/sync", token);
const connect = (token: string, platform: string, handle: string) => put(token, "handles", { platform, handle });
/** Reads once to start the background sync, waits for it, and reads again. */
async function refreshed(token: string) {
  await get(token);
  await syncIdle();
  return get(token);
}
const userRequests = () => requests.filter((url) => /users\/|username=|user\./.test(url));

test("needs a signed-in user", async () => {
  assert.equal((await call("GET", "/api/study/practice")).status, 401);
});

test("works without a relationship, with defaults and 28 days of zeros", async () => {
  const { User } = await import("../src/models/User");
  const solo = await User.create({ name: "solo", email: "solo@example.test", passwordHash: "x" });
  const token = tokenFor(solo._id);
  const data = await get(token);
  assert.equal(data.today, "2026-12-15");
  assert.equal(data.partner, null);
  assert.equal(data.me.target, 3);
  assert.equal(data.me.todayCount, 0);
  assert.deepEqual(data.me.handles, []);
  assert.equal(data.me.history.length, 28);
  assert.deepEqual(data.me.history[0], { date: "2026-11-18", count: 0 });
  assert.deepEqual(data.me.history[27], { date: "2026-12-15", count: 0 });
  assert.equal((await put(token, "target", { target: 5 })).status, 200);
  assert.equal((await connect(token, "codechef", "solo")).status, 200);
  assert.equal((await sync(token)).status, 200);
});

test("GET answers while judges hang, and only one sync runs for a couple", async () => {
  const { ta, tb } = await couple();
  await connect(ta, "codechef", "ana");
  await connect(tb, "codechef", "ben");
  let release = () => {};
  gate = new Promise<void>((done) => (release = done));
  const answers = await Promise.all([get(ta), get(tb), get(ta), get(tb)]);
  assert.ok(answers.every((data) => data.syncing === true));
  release();
  await syncIdle();
  assert.equal(userRequests().length, 2);
  assert.equal(requests.length, 5);
  const data = await get(ta);
  assert.equal(data.syncing, false);
  assert.equal(data.me.handles[0].solved, 321);
  assert.equal(data.me.handles[0].ok, true);
  assert.equal(data.partner.handles[0].handle, "ben");
  assert.equal(data.contests.length, 3);
});

test("data goes stale after 30 minutes; an abandoned lease expires", async () => {
  const { a, b, ta } = await couple();
  await connect(ta, "codechef", "ana");
  await refreshed(ta);
  requests = [];
  clock += 29 * MINUTE;
  assert.equal((await get(ta)).syncing, false);
  clock += MINUTE;
  const key = `couple:${[String(a._id), String(b._id)].sort().join(":")}`;
  await PracticeSync.updateOne({ _id: key }, { $set: { runningUntil: new Date(clock + MINUTE) } }, { upsert: true });
  assert.equal((await get(ta)).syncing, true);
  await syncIdle();
  assert.equal(userRequests().length, 0);
  clock += 2 * MINUTE;
  await refreshed(ta);
  assert.equal(userRequests().length, 1);
});

test("manual sync is limited to once a minute and refreshes only the caller", async () => {
  const { ta, tb } = await couple();
  await connect(ta, "codechef", "ana");
  await connect(tb, "codechef", "ben");
  const [first, second] = await Promise.all([sync(ta), sync(ta)]);
  assert.deepEqual([first.status, second.status].sort(), [200, 429]);
  await syncIdle();
  assert.deepEqual(userRequests(), ["https://www.codechef.com/users/ana"]);
  clock += 59_000;
  assert.equal((await sync(ta)).status, 429);
  clock += 1_000;
  assert.equal((await sync(ta)).status, 200);
});

test("a failed fetch keeps the last good numbers and solves", async () => {
  const { a, ta } = await couple();
  await connect(ta, "codechef", "ana");
  await connect(ta, "codeforces", "ana_cf");
  await refreshed(ta);
  const solves = await PracticeSolve.countDocuments({ userId: a._id });
  feed.down = true;
  clock += 31 * MINUTE;
  const data = await refreshed(ta);
  for (const handle of data.me.handles) {
    assert.equal(handle.ok, false);
    assert.ok(handle.error);
  }
  assert.deepEqual(data.me.handles.map((h: any) => h.solved), [321, 1]);
  assert.equal(data.me.handles[0].rating, 1842);
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), solves);
  assert.equal(data.contests.length, 3);
});

test("a first fetch that fails reports no numbers", async () => {
  const { ta } = await couple();
  feed.down = true;
  await connect(ta, "leetcode", "ana");
  const [handle] = (await refreshed(ta)).me.handles;
  assert.equal(handle.ok, false);
  assert.equal(handle.solved, null);
});

test("CodeChef increases become solves, once, and never on the baseline", async () => {
  const { a, ta } = await couple();
  clock = Date.parse("2026-12-15T06:00:00Z");
  await connect(ta, "codechef", "ana");
  assert.equal((await refreshed(ta)).me.todayCount, 0);
  for (const [total, expected] of [[300, 0], [321, 0], [323, 2], [323, 2]]) {
    clock += MINUTE;
    feed.total = total;
    await sync(ta);
    await syncIdle();
    assert.equal((await get(ta)).me.todayCount, expected);
  }
  const data = await get(ta);
  assert.equal(data.me.todaySolves[0].title, "CodeChef problem");
  assert.equal(data.me.history[27].count, 2);
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), 2);
});

test("counts only solves since the handle was set, and repeat syncs add nothing", async () => {
  const { a, ta, tb } = await couple();
  clock = Date.parse("2020-12-01T00:00:00Z");
  await connect(ta, "codeforces", "ana_cf");
  clock = Date.parse("2021-01-01T06:00:00Z");
  await refreshed(ta);
  clock += 31 * MINUTE;
  const data = await refreshed(tb);
  assert.equal(data.partner.todayCount, 1);
  assert.equal(data.partner.todaySolves[0].solvedAt, "2021-01-01T00:00:00.000Z");
  assert.equal(data.partner.todaySolves[0].url, "https://codeforces.com/problemset/problem/2034/A");
  assert.equal(data.partner.handles[0].solved, 1);
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), 1);
  clock = Date.parse("2026-12-15T18:29:00Z");
});

test("changing a handle clears that platform only, and a late fetch of the old one is dropped", async () => {
  const { a, ta } = await couple();
  clock += 60 * MINUTE;
  await connect(ta, "codeforces", "old_cf");
  await connect(ta, "codechef", "ana");
  await refreshed(ta);
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id, platform: "codeforces" }), 1);

  await connect(ta, "codeforces", "new_cf");
  let data = await get(ta);
  await syncIdle();
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id, platform: "codeforces" }), 0);
  assert.equal(data.me.handles[1].solved, null);
  assert.equal(data.me.handles[0].solved, 321);

  clock += 31 * MINUTE;
  onRequest = async (url) => {
    if (url.includes("user.status")) await setHandle(a._id, "codeforces", "third_cf", clock);
  };
  await refreshed(ta);
  onRequest = null;
  data = await get(ta);
  await syncIdle();
  const cf = data.me.handles[1];
  assert.equal(cf.handle, "third_cf");
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id, platform: "codeforces" }), 0);

  assert.equal((await connect(ta, "codeforces", "")).status, 200);
  assert.deepEqual((await get(ta)).me.handles.map((h: any) => h.platform), ["codechef"]);
});

test("bad handles, platforms and targets are refused before any request", async () => {
  const { ta } = await couple();
  for (const handle of ["a b", "../x", "a/b", "x?y=1", ".dot", "a".repeat(41), "a;b", 5])
    assert.equal((await put(ta, "handles", { platform: "codechef", handle })).status, 400, String(handle));
  assert.equal((await connect(ta, "spoj", "ana")).status, 400);
  for (const target of [0, 21, 2.5, "3"]) assert.equal((await put(ta, "target", { target })).status, 400);
  assert.equal((await put(ta, "target", {})).status, 400);
  assert.equal(requests.length, 0);
});

test("targets and plans change only for their owner; other couples do not see them", async () => {
  const { a, b, ta, tb } = await couple();
  const other = await couple();
  await refreshed(ta);
  assert.equal((await put(ta, "target", { target: 7, userId: String(b._id) })).status, 200);
  const id = encodeURIComponent("cf:2034");
  assert.equal((await put(ta, `contests/${id}/plan`, { going: true })).status, 200);
  assert.equal((await put(ta, `contests/${id}/plan`, { going: true })).status, 200);
  assert.equal((await put(ta, "contests/nope/plan", { going: true })).status, 404);
  assert.equal((await put(ta, `contests/${id}/plan`, { going: "yes" })).status, 400);
  const plansOf = async (token: string) => {
    clock = Date.parse("2026-12-20T00:00:00Z");
    const data = await get(token);
    await syncIdle();
    return data;
  };
  const start = clock;
  const mine = await plansOf(tb);
  assert.equal(mine.partner.target, 7);
  assert.equal(mine.me.target, 3);
  assert.deepEqual(mine.contests.find((c: any) => c._id === "cf:2034").going, [String(a._id)]);
  const theirs = await plansOf(other.ta);
  assert.deepEqual(theirs.contests.find((c: any) => c._id === "cf:2034").going, []);

  clock = Date.parse("2027-01-01T00:00:00Z");
  assert.equal((await put(ta, `contests/${id}/plan`, { going: true })).status, 409);
  assert.equal((await put(ta, `contests/${id}/plan`, { going: false })).status, 200);
  assert.equal(await PracticePlan.countDocuments({ userId: a._id }), 0);
  clock = start;
});

test("writes and finished syncs tell both people", async () => {
  const { ta, tb } = await couple();
  const heard: string[] = [];
  const clients = await Promise.all(
    [ta, tb].map(async (token, i) => {
      const client = connectSocket(base, { auth: { token }, transports: ["websocket"] });
      client.on("study_changed", (payload) => heard.push(`${i}:${payload.area}`));
      await new Promise<void>((done) => client.on("connect", done));
      return client;
    }),
  );
  const bothHeard = async () => {
    for (let n = 0; n < 100 && heard.length < 2; n++) await new Promise((done) => setTimeout(done, 10));
    assert.deepEqual(heard.sort(), ["0:practice", "1:practice"]);
    heard.length = 0;
  };
  await put(ta, "target", { target: 4 });
  await bothHeard();
  await connect(ta, "codechef", "ana");
  await bothHeard();
  await get(ta);
  await syncIdle();
  await bothHeard();
  clients.forEach((client) => client.close());
});
