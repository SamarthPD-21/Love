import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { io, Socket } from "socket.io-client";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { initSockets } from "../src/sockets";
import { addDays, mondayOf, studyToday } from "../src/services/studyDay";
import { PracticeContest } from "../src/models/PracticeContest";
import { PracticePlan } from "../src/models/PracticePlan";
import { StudyBlock, StudyCheckin, StudyClass } from "../src/models/StudyWeek";
import { Notification } from "../src/models/Notification";

let base = "";
const sockets: Socket[] = [];
before(async () => {
  base = await start((server) => void initSockets(server));
  await Promise.all([StudyCheckin.init(), StudyClass.init(), StudyBlock.init()]);
});
after(async () => {
  sockets.forEach((socket) => socket.close());
  await stop();
});

const TODAY = studyToday();
let tags = 0;
async function couple() {
  const { a, b } = await makeCouple(`week${++tags}`);
  return { a, b, ana: tokenFor(a._id), ben: tokenFor(b._id) };
}
const week = async (token: string, from = mondayOf(TODAY)) =>
  (await call("GET", `/api/study/week?from=${from}`, token)).body.data;
const dayOf = async (token: string, date = TODAY) =>
  (await week(token, mondayOf(date))).days.find((d: any) => d.date === date);
const checkIn = (token: string, body: object, date = TODAY) => call("PATCH", `/api/study/checkins/${date}`, token, body);
const addClass = (token: string, body: object = {}) =>
  call("POST", "/api/study/classes", token, { title: "OS", weekday: 1, start: "09:00", end: "10:00", ...body });
const addBlock = (token: string, body: object = {}) =>
  call("POST", "/api/study/blocks", token, { title: "DSA", date: TODAY, start: "18:00", end: "19:00", ...body });

async function listen(token: string): Promise<string[]> {
  const socket = io(base, { auth: { token }, transports: ["websocket"], reconnection: false, forceNew: true });
  sockets.push(socket);
  const heard: string[] = [];
  socket.onAny((event, ...args) => heard.push(JSON.stringify([event, ...args])));
  await new Promise<void>((done) => socket.on("connect", () => done()));
  return heard;
}

test("what is in a check-in only ever reaches its writer", async () => {
  const p = await couple();
  const q = await couple();
  const heard = await listen(p.ben);
  const secret = { energy: 2, mood: 4, hours: 3.5, wins: "  SECRETWIN\n", blockers: "SECRETBLOCK", tomorrow: "SECRETNEXT" };
  const saved = await checkIn(p.ana, secret);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.data, { date: TODAY, ...secret });
  assert.deepEqual((await dayOf(p.ana)).checkin, { date: TODAY, ...secret });

  const theirs = [
    await call("GET", "/api/study/week", p.ben),
    await call("GET", "/api/study/today", p.ben),
    await call("GET", `/api/study/today?date=${TODAY}`, p.ben),
    await call("GET", "/api/study/goals", p.ben),
    await checkIn(p.ben, { mood: 1 }),
    await call("GET", "/api/study/week", q.ana),
    await call("GET", "/api/study/today", q.ana),
  ];
  for (const res of theirs) assert.doesNotMatch(JSON.stringify(res.body), /SECRET|3\.5/);
  const seen = await dayOf(p.ben);
  assert.equal(seen.partnerCheckedIn, true);
  assert.deepEqual([seen.checkin.mood, seen.checkin.wins], [1, ""]);
  assert.equal(theirs[1].body.data.partner.checkedIn, true);
  assert.equal((await dayOf(q.ana)).partnerCheckedIn, false);
  // A bad request about the same day says nothing about hers.
  const bad = await checkIn(p.ben, { mood: 9 });
  assert.equal(bad.status, 400);
  assert.doesNotMatch(JSON.stringify(bad.body), /SECRET/);

  await new Promise((done) => setTimeout(done, 100));
  assert.ok(heard.some((line) => line.includes("study_changed")));
  assert.doesNotMatch(heard.join(), /SECRET|3\.5/);
  assert.equal(await Notification.countDocuments({ userId: p.b._id }), 0);
});

test("a check-in saves only what is sent, and parallel saves all survive", async () => {
  const p = await couple();
  const results = await Promise.all(
    [{ energy: 5 }, { mood: 4 }, { hours: 2 }, { wins: "w" }, { blockers: "b" }, { tomorrow: "t" }].map((body) =>
      checkIn(p.ana, body),
    ),
  );
  assert.deepEqual(results.map((r) => r.status), [200, 200, 200, 200, 200, 200]);
  assert.equal(await StudyCheckin.countDocuments({ userId: p.a._id }), 1);
  assert.deepEqual((await dayOf(p.ana)).checkin, {
    date: TODAY, energy: 5, mood: 4, hours: 2, wins: "w", blockers: "b", tomorrow: "t",
  });
  // What was never chosen is not made up.
  const bare = (await checkIn(p.ben, { wins: "x" })).body.data;
  assert.deepEqual([bare.energy, bare.mood, bare.hours], [null, null, null]);
  assert.equal((await checkIn(p.ana, { hours: null })).body.data.hours, null, "saved hours can be cleared");
});

test("check-ins are for today and past days, within range", async () => {
  const p = await couple();
  assert.equal((await checkIn(p.ana, { mood: 3 }, addDays(TODAY, -400))).status, 200);
  assert.equal((await checkIn(p.ana, { mood: 3 }, addDays(TODAY, 1))).status, 400);
  for (const body of [{}, { energy: 0 }, { energy: 6 }, { mood: 2.5 }, { hours: 25 }, { wins: "x".repeat(2001) }]) {
    assert.equal((await checkIn(p.ana, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await checkIn(p.ana, { wins: "😀".repeat(2000) })).status, 200);
  assert.equal((await checkIn(p.ana, { mood: 3 }, "2025-02-30")).status, 400);
});

test("classes and blocks: who may create, change and see them", async () => {
  const p = await couple();
  const q = await couple();
  assert.equal((await addClass(p.ana, { who: String(p.b._id) })).status, 403);
  const shared = (await addClass(p.ana)).body.data;
  const hers = (await addClass(p.ana, { who: String(p.a._id), weekday: 2 })).body.data;
  const block = (await addBlock(p.ana)).body.data;
  const seen = await week(p.ben);
  assert.equal(seen.days[0].classes[0].canEdit, true);
  assert.equal(seen.days[1].classes[0].canEdit, false);
  assert.equal((await dayOf(p.ben)).blocks[0].canEdit, false);
  assert.equal((await week(q.ana)).days.flatMap((d: any) => [...d.classes, ...d.blocks]).length, 0);

  assert.equal((await call("PATCH", `/api/study/classes/${shared._id}`, p.ben, { title: "OS lab" })).status, 200);
  assert.equal((await call("PATCH", `/api/study/classes/${hers._id}`, p.ben, { title: "x" })).status, 404);
  assert.equal((await call("DELETE", `/api/study/classes/${hers._id}`, p.ben)).status, 404);
  assert.equal((await call("PATCH", `/api/study/classes/${shared._id}`, p.ben, { who: String(p.a._id) })).status, 403);
  for (const token of [p.ben, q.ana]) {
    assert.equal((await call("PATCH", `/api/study/blocks/${block._id}`, token, { done: true })).status, 404);
    assert.equal((await call("DELETE", `/api/study/blocks/${block._id}`, token)).status, 404);
  }
  assert.equal((await call("PATCH", `/api/study/classes/${shared._id}`, q.ana, { title: "x" })).status, 404);
  assert.equal((await call("DELETE", `/api/study/classes/${shared._id}`, q.ana)).status, 404);

  const track = (await call("POST", "/api/study/tracks", p.ben, { name: "Ben's" })).body.data;
  assert.equal((await addBlock(p.ana, { trackId: track._id })).status, 404);
  const patch = await call("PATCH", `/api/study/blocks/${block._id}`, p.ana, { trackId: track._id });
  assert.equal(patch.status, 404);

  const mine = (await call("POST", "/api/study/tracks", p.ana, { name: "Ana's" })).body.data;
  await call("PATCH", `/api/study/blocks/${block._id}`, p.ana, { trackId: mine._id });
  await call("DELETE", `/api/study/tracks/${mine._id}`, p.ana);
  assert.equal((await StudyBlock.findById(block._id))!.trackId, null);
  assert.equal((await call("DELETE", `/api/study/blocks/${block._id}`, p.ana)).status, 200);
});

test("the end stays after the start, even when both halves change at once", async () => {
  const p = await couple();
  for (const body of [{ start: "10:00", end: "10:00" }, { start: "24:00" }, { start: "9:00" }, { end: "08:00" }]) {
    assert.equal((await addClass(p.ana, body)).status, 400, JSON.stringify(body));
    assert.equal((await addBlock(p.ana, body)).status, 400, JSON.stringify(body));
  }
  const slot = (await addClass(p.ana)).body.data;
  const url = `/api/study/classes/${slot._id}`;
  assert.equal((await call("PATCH", url, p.ana, { end: "08:30" })).status, 400);
  assert.equal((await call("PATCH", url, p.ana, { start: "10:00" })).status, 400);
  for (let i = 0; i < 5; i++) {
    await StudyClass.updateOne({ _id: slot._id }, { $set: { start: "09:00", end: "12:00" } });
    const both = await Promise.all([
      call("PATCH", url, p.ana, { start: "11:00" }),
      call("PATCH", url, p.ben, { end: "10:00" }),
    ]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
    const stored = (await StudyClass.findById(slot._id))!;
    assert.ok(stored.start < stored.end);
  }
});

test("time planned later cannot be done, and moving it later reopens it", async () => {
  const p = await couple();
  const block = (await addBlock(p.ana)).body.data;
  const url = `/api/study/blocks/${block._id}`;
  assert.equal((await call("PATCH", url, p.ana, { done: true })).body.data.done, true);
  const moved = await call("PATCH", url, p.ana, { date: addDays(TODAY, 1) });
  assert.equal(moved.body.data.done, false);
  assert.equal((await call("PATCH", url, p.ana, { done: true })).status, 400);
  assert.equal((await call("PATCH", url, p.ana, { done: true, date: addDays(TODAY, 2) })).status, 400);
});

test("a week runs Monday to Sunday, over a new year and in the study time zone", async () => {
  const p = await couple();
  const data = await week(p.ana, "2025-12-29");
  assert.deepEqual([data.days[0].date, data.days[6].date], ["2025-12-29", "2026-01-04"]);
  assert.equal((await call("GET", "/api/study/week?from=2026-01-01", p.ana)).status, 400);
  assert.equal((await call("GET", "/api/study/week?from=nonsense", p.ana)).status, 400);

  // Sunday 23:30 in India is still Sunday there; 00:30 the next night belongs to the next week.
  for (const [id, at] of [["cf:sun", "2026-01-04T18:00:00Z"], ["cf:mon", "2026-01-04T19:00:00Z"]]) {
    await PracticeContest.create({ _id: id, platform: "codeforces", name: id, startsAt: new Date(at), durationS: 3600 });
    await PracticePlan.create({ userId: p.b._id, contestId: id });
  }
  const contests = (await week(p.ana, "2025-12-29")).days[6].contests;
  assert.deepEqual(contests.map((c: any) => [c._id, c.start]), [["cf:sun", "23:30"]]);
  assert.equal((await week(p.ana, "2026-01-05")).days[0].contests[0]._id, "cf:mon");

  // A zone whose clocks change still gives seven different days.
  process.env.STUDY_TZ = "Europe/London";
  try {
    const spring = await week(p.ana, "2026-03-23");
    assert.equal(spring.days[6].date, "2026-03-29");
    assert.equal(new Set(spring.days.map((d: any) => d.date)).size, 7);
  } finally {
    delete process.env.STUDY_TZ;
  }
});

test("the week gathers tasks, deadlines, goal days and classes on their days", async () => {
  const p = await couple();
  const task = (await call("POST", "/api/study/tasks", p.ana, { title: "SECRETTITLE", estMinutes: 30 })).body.data;
  await call("PATCH", `/api/study/tasks/${task._id}`, p.ana, { done: true });
  await call("POST", "/api/study/deadlines", p.ben, { title: "Exam", day: TODAY });
  await call("POST", "/api/study/goals", p.ben, { title: "Finish", targetDay: TODAY });
  const day = await dayOf(p.ben);
  assert.deepEqual(day.tasks.partner, { total: 1, done: 1, doneMinutes: 30 });
  assert.deepEqual([day.deadlines[0].title, day.goals[0].title], ["Exam", "Finish"]);
});

test("a track removed while a block is being saved is not left on it", async (t) => {
  const p = await couple();
  const { StudyTrack } = await import("../src/models/StudyTrack");
  const { StudyBlock } = await import("../src/models/StudyWeek");
  const track = async (name: string) => String((await StudyTrack.create({ userId: p.a._id, name }))._id);
  const [first, second] = [await track("first"), await track("second")];
  const plain = (await addBlock(p.ana)).body.data;
  const create = StudyBlock.create.bind(StudyBlock);
  t.mock.method(StudyBlock, "create", (async (doc: any) => {
    await StudyTrack.deleteOne({ _id: first });
    return create(doc);
  }) as any);
  assert.equal((await addBlock(p.ana, { trackId: first })).body.data.trackId, null);
  const update = StudyBlock.findOneAndUpdate.bind(StudyBlock);
  t.mock.method(StudyBlock, "findOneAndUpdate", ((...args: any[]) =>
    StudyTrack.deleteOne({ _id: second }).then(() => (update as any)(...args))) as any);
  const moved = await call("PATCH", `/api/study/blocks/${plain._id}`, p.ana, { trackId: second });
  assert.equal(moved.body.data.trackId, null);
  assert.equal(await StudyBlock.countDocuments({ trackId: { $in: [first, second] } }), 0);
});
