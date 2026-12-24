import mongoose from "mongoose";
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
const connect = (token: string, platform: string, handle: string, expected = "") =>
  put(token, "handles", { platform, handle, expected });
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

  await connect(ta, "codeforces", "new_cf", "old_cf");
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

  assert.equal((await connect(ta, "codeforces", "", "third_cf")).status, 200);
  assert.deepEqual((await get(ta)).me.handles.map((h: any) => h.platform), ["codechef"]);
});

test("bad handles, platforms and targets are refused before any request", async () => {
  const { ta } = await couple();
  for (const handle of ["a b", "../x", "a/b", "x?y=1", ".dot", "a".repeat(41), "a;b", 5])
    assert.equal((await put(ta, "handles", { platform: "codechef", handle, expected: "" })).status, 400, String(handle));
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

const CHANGED = "This handle was changed somewhere else. Check it and try again.";

test("a handle is only changed from the one the person saw", async () => {
  const { a, ta } = await couple();
  assert.equal((await put(ta, "handles", { platform: "codechef", handle: "ana" })).status, 400);
  await connect(ta, "codeforces", "ana_cf");
  await refreshed(ta);
  for (const [handle, expected] of [["other", ""], ["", ""], ["other", "stale"], ["", "stale"]]) {
    const res = await connect(ta, "codeforces", handle, expected);
    if (handle === "" && expected === "") assert.equal(res.status, 409, "disconnect unseen");
    else assert.equal(res.status, 409, `${handle}/${expected}`);
    assert.equal(res.body.error, CHANGED);
  }
  assert.equal((await connect(ta, "codechef", "x", "gone")).status, 409);
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), 1);
  assert.equal((await PracticeHandle.findOne({ userId: a._id }))!.handle, "ana_cf");

  const results = await Promise.all([connect(ta, "codechef", "one"), connect(ta, "codechef", "two")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
});

test("a CodeChef write that stopped half way is not repeated on retry", async (t) => {
  const { a, ta } = await couple();
  clock += MINUTE;
  await connect(ta, "codechef", "ana");
  await refreshed(ta);
  clock += 31 * MINUTE;
  feed.total = 324;
  t.mock.method(console, "error", () => {});
  // The solves land, then the process fails before the handle is updated.
  const real = PracticeHandle.updateOne.bind(PracticeHandle);
  const failing = t.mock.method(PracticeHandle, "updateOne", ((filter: any, update: any) => {
    if (update?.$set?.lastGoodAt) return Promise.reject(new Error("stopped"));
    return real(filter, update);
  }) as any);
  await refreshed(ta);
  failing.mock.restore();
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), 3);
  clock += 31 * MINUTE;
  await refreshed(ta);
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), 3);
  const handle = (await PracticeHandle.findOne({ userId: a._id }))!;
  assert.equal(handle.highWater, 324);
  const keys = (await PracticeSolve.find({ userId: a._id }).lean()).map((s) => s.problemKey).sort();
  assert.deepEqual(keys, [322, 323, 324].map((n) => `delta:${handle.since.getTime()}:${n}`));
});

test("an implausible CodeChef total is a failed refresh", async () => {
  const { a, ta } = await couple();
  clock += MINUTE;
  feed.total = 100_001;
  await connect(ta, "codechef", "ana");
  let [handle] = (await refreshed(ta)).me.handles;
  assert.deepEqual([handle.ok, handle.solved], [false, null]);

  clock += 31 * MINUTE;
  feed.total = 321;
  await refreshed(ta);
  for (const total of [822, 100_001]) {
    clock += 31 * MINUTE;
    feed.total = total;
    [handle] = (await refreshed(ta)).me.handles;
    assert.deepEqual([handle.ok, handle.solved], [false, 321]);
    assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), 0);
  }
  clock += 31 * MINUTE;
  feed.total = 821;
  [handle] = (await refreshed(ta)).me.handles;
  assert.deepEqual([handle.ok, handle.solved], [true, 821]);
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), 500);
});

test("reconnecting does not skip the minute between attempts", async () => {
  const { ta } = await couple();
  clock += MINUTE;
  await connect(ta, "codechef", "ana");
  await refreshed(ta);
  await connect(ta, "codechef", "", "ana");
  await connect(ta, "codechef", "ana");
  requests = [];
  assert.equal((await refreshed(ta)).syncing, false);
  assert.equal((await sync(ta)).status, 200);
  await syncIdle();
  assert.equal(userRequests().length, 0);
  clock += MINUTE;
  await refreshed(ta);
  assert.equal(userRequests().length, 1);
});

test("a manual sync during another one is told to wait, and keeps its minute", async () => {
  const { ta, tb } = await couple();
  clock += MINUTE;
  await connect(ta, "codechef", "ana");
  await connect(tb, "codechef", "ben");
  let release = () => {};
  gate = new Promise<void>((done) => (release = done));
  assert.equal((await sync(ta)).status, 200);
  const busy = await sync(tb);
  release();
  await syncIdle();
  assert.equal(busy.status, 409);
  assert.equal(busy.body.error, "A sync is already running. Try again in a moment.");
  assert.equal((await sync(tb)).status, 200);
  await syncIdle();
  assert.ok(requests.includes("https://www.codechef.com/users/ben"));
});

/** A Codeforces history of `count` accepted problems, newest first. */
const history = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    contestId: 1 + i,
    creationTimeSeconds: 1_600_000_000 - i,
    verdict: "OK",
    problem: { contestId: 1 + i, index: "A", name: `Problem ${i}` },
  }));

async function withHistory(count: number, failFrom: number | null, work: () => Promise<void>) {
  const real = syncDeps.fetcher;
  const all = history(count);
  syncDeps.fetcher = async (url, init) => {
    if (!url.includes("user.status")) return real(url, init);
    requests.push(url);
    const query = new URL(url).searchParams;
    const from = Number(query.get("from"));
    if (failFrom !== null && from >= failFrom) return new Response("down", { status: 503 });
    return new Response(
      JSON.stringify({ status: "OK", result: all.slice(from - 1, from - 1 + Number(query.get("count"))) }),
    );
  };
  try {
    await work();
  } finally {
    syncDeps.fetcher = real;
  }
}
const pages = () =>
  requests
    .filter((url) => url.includes("user.status"))
    .map((url) => url.slice(url.indexOf("from=")));

test("Codeforces history is read in full once, then only the latest", async () => {
  const { a, ta } = await couple();
  clock += MINUTE;
  // As an import leaves it: numbers read elsewhere, full history never read here.
  await PracticeHandle.create({
    userId: a._id, platform: "codeforces", handle: "ana_cf", since: new Date(clock), solved: 7, lastGoodAt: new Date(clock),
  });
  await withHistory(2300, 1001, async () => {
    const [handle] = (await refreshed(ta)).me.handles;
    assert.deepEqual([handle.ok, handle.solved], [false, 7]);
    assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), 0);
  });
  await withHistory(2300, null, async () => {
    clock += 31 * MINUTE;
    requests = [];
    const data = await refreshed(ta);
    assert.deepEqual(pages(), ["from=1&count=1000", "from=1001&count=1000", "from=2001&count=1000"]);
    assert.equal(data.me.handles[0].solved, 2300);
    // Solved before the handle was connected, so none of it counts towards a day.
    assert.equal(data.me.todayCount, 0);
    assert.ok(data.me.history.every((day: any) => day.count === 0));
    clock += 31 * MINUTE;
    requests = [];
    assert.equal((await refreshed(ta)).me.handles[0].solved, 2300);
    assert.deepEqual(pages(), ["from=1&count=200"]);
  });
});

test("a very long Codeforces history stops at twenty pages", async () => {
  const { a, ta } = await couple();
  clock += MINUTE;
  await connect(ta, "codeforces", "ana_cf");
  await withHistory(20_500, null, async () => {
    await refreshed(ta);
    assert.equal(pages().length, 20);
    assert.equal((await PracticeHandle.findOne({ userId: a._id }))!.fullHistory, true);
  });
});

test("a handle change whose solve removal failed is finished by the next try", async (t) => {
  const { a, ta } = await couple();
  const solve = (problemKey: string) =>
    PracticeSolve.create({ userId: a._id, platform: "codeforces", problemKey, title: "t", solvedAt: new Date(clock), date: "2026-12-15" });
  const keys = async () => (await PracticeSolve.find({ userId: a._id }).lean()).map((s) => s.problemKey);
  const failOnce = () => {
    const failing = t.mock.method(PracticeSolve, "deleteMany", (() => Promise.reject(new Error("stopped"))) as any);
    return () => failing.mock.restore();
  };
  t.mock.method(console, "error", () => {});
  await connect(ta, "codeforces", "old_cf");
  await solve("old");

  for (const [from, to] of [["old_cf", "new_cf"], ["new_cf", ""]]) {
    const restore = failOnce();
    assert.notEqual((await connect(ta, "codeforces", to, from)).status, 200);
    restore();
    // The retry still carries the handle the person saw before the failure.
    await connect(ta, "codeforces", to, from);
    assert.deepEqual(await keys(), []);
    if (to) await solve("current");
  }

  // Nothing of the current handle goes on a later try.
  await connect(ta, "codeforces", "third_cf");
  await solve("kept");
  assert.equal((await connect(ta, "codeforces", "third_cf", "third_cf")).status, 200);
  assert.deepEqual(await keys(), ["kept"]);
});

test("handles stay as they are while an import is running, but not for an abandoned one", async (t) => {
  const { a, ta } = await couple();
  const locks = mongoose.connection.collection<{ _id: string; at: Date }>("duoimports");
  t.after(() => locks.deleteMany({}));
  await locks.insertOne({ _id: "lock", at: new Date() });
  const refused = await connect(ta, "codeforces", "ana_cf");
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /import/i);
  assert.equal(await PracticeHandle.countDocuments({ userId: a._id }), 0);
  await locks.updateOne({ _id: "lock" }, { $set: { at: new Date(Date.now() - 3_600_000) } });
  assert.equal((await connect(ta, "codeforces", "ana_cf")).status, 200);
});

test("changing only the capitals of a handle keeps its history", async () => {
  const { a, ta } = await couple();
  await connect(ta, "codeforces", "Ana_cf");
  await PracticeSolve.create({ userId: a._id, platform: "codeforces", problemKey: "kept", title: "t", solvedAt: new Date(clock), date: "2026-12-15" });
  await PracticeHandle.updateOne({ userId: a._id }, { $set: { solved: 7 } });
  const before = (await PracticeHandle.findOne({ userId: a._id }).lean())!;
  clock += MINUTE;
  assert.equal((await connect(ta, "codeforces", "ana_CF", "Ana_cf")).status, 200);
  const after = (await PracticeHandle.findOne({ userId: a._id }).lean())!;
  assert.deepEqual([after.handle, after.solved, after.since.getTime()], ["ana_CF", 7, before.since.getTime()]);
  assert.equal(await PracticeSolve.countDocuments({ userId: a._id }), 1);
});
