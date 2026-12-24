import { after, before, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { addDays, daySchema, isDay, studyToday } from "../src/services/studyDay";

type Sent = { room: string; event: string; payload: unknown };
const sent: Sent[] = [];
let tags = 0;

before(async () => {
  const { initSockets } = await import("../src/sockets");
  await start((server) => {
    const io = initSockets(server);
    mock.method(io, "to", (room: string) => ({
      emit: (event: string, payload: unknown) => sent.push({ room, event, payload }),
    }));
  });
});
after(stop);
beforeEach(() => {
  sent.length = 0;
});

async function couple() {
  const { a, b } = await makeCouple(`today${++tags}`);
  return { a, b, ana: tokenFor(a._id), ben: tokenFor(b._id) };
}

async function single() {
  const { User } = await import("../src/models/User");
  const user = await User.create({ name: "sol", email: `sol-${++tags}@example.test`, passwordHash: "x" });
  return { user, sol: tokenFor(user._id) };
}

const add = async (token: string, body: object = {}) => {
  const res = await call("POST", "/api/study/tasks", token, { title: "Read", ...body });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
};
const change = (token: string, id: string, body: unknown) => call("PATCH", `/api/study/tasks/${id}`, token, body);
const view = async (token: string, date?: string) => {
  const res = await call("GET", `/api/study/today${date ? `?date=${date}` : ""}`, token);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
};
const addTrack = async (token: string, name = "Maths") => {
  const res = await call("POST", "/api/study/tracks", token, { name });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
};
const ids = (list: { _id: string }[]) => list.map((item) => item._id);
const openPins = async (token: string, date: string) =>
  (await view(token, date)).me.tasks.filter((t: any) => t.pinned && !t.done).length;

test("the study day turns over at midnight in India", () => {
  assert.equal(studyToday(new Date("2026-03-10T18:29:59.999Z")), "2026-03-10");
  assert.equal(studyToday(new Date("2026-03-10T18:30:00.000Z")), "2026-03-11");
});

test("the study zone can be changed", () => {
  process.env.STUDY_TZ = "UTC";
  try {
    assert.equal(studyToday(new Date("2026-03-10T23:59:00Z")), "2026-03-10");
  } finally {
    delete process.env.STUDY_TZ;
  }
});

test("days are added across months and only real dates are accepted", () => {
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(isDay("2028-02-29"), true);
  for (const bad of ["2026-02-29", "2026-13-01", "2026-1-01", "today", ""]) assert.equal(isDay(bad), false, bad);
  assert.equal(daySchema.safeParse("2026-04-31").success, false);
  assert.equal(daySchema.safeParse("2026-04-30").success, true);
});

test("around midnight the server's day is used", async () => {
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-03-10T18:30:00Z") });
  try {
    const { sol } = await single();
    const task = await add(sol);
    assert.equal(task.date, "2026-03-11");
    const data = await view(sol);
    assert.equal(data.today, "2026-03-11");
    assert.equal(data.date, "2026-03-11");
  } finally {
    mock.timers.reset();
  }
});

test("a new task has the agreed shape and defaults", async () => {
  const { a, ana } = await couple();
  const task = await add(ana, { title: "  Graphs  " });
  assert.deepEqual(Object.keys(task).sort(), [
    "_id", "createdAt", "date", "done", "doneAt", "estMinutes", "pinned", "priority", "title", "trackId", "userId",
  ]);
  assert.equal(task.title, "Graphs");
  assert.equal(task.userId, String(a._id));
  assert.equal(task.date, studyToday());
  assert.deepEqual(
    [task.estMinutes, task.priority, task.pinned, task.done, task.doneAt, task.trackId],
    [25, 2, false, false, null, null],
  );
});

test("a track has the agreed shape and keeps its order", async () => {
  const { a, ana } = await couple();
  const first = await addTrack(ana, "Maths");
  const second = (await call("POST", "/api/study/tracks", ana, { name: "DSA", emoji: "🧮", color: "#206149" })).body.data;
  assert.deepEqual(Object.keys(first).sort(), ["_id", "color", "emoji", "name", "sort", "userId"]);
  assert.equal(first.userId, String(a._id));
  assert.deepEqual([second.emoji, second.color], ["🧮", "#206149"]);
  assert.ok(second.sort > first.sort);
  const renamed = await call("PATCH", `/api/study/tracks/${second._id}`, ana, { name: "Algorithms" });
  assert.equal(renamed.status, 200);
  assert.deepEqual(renamed.body.data, { ...second, name: "Algorithms" });
  assert.deepEqual(ids((await view(ana)).me.tracks), [first._id, second._id]);
});

test("both people read both lists", async () => {
  const { a, b, ana, ben } = await couple();
  const mine = await add(ana);
  const theirs = await add(ben);
  const track = await addTrack(ben);
  const data = await view(ana);
  assert.deepEqual(ids(data.me.tasks), [mine._id]);
  assert.deepEqual(data.me.carry, []);
  assert.equal(data.partner._id, String(b._id));
  assert.equal(data.partner.name, "ben");
  assert.equal(data.partner.avatar, "");
  assert.deepEqual(ids(data.partner.tasks), [theirs._id]);
  assert.deepEqual(ids(data.partner.tracks), [track._id]);
  assert.equal((await view(ben)).partner._id, String(a._id));
});

test("someone with no partner can use every endpoint", async () => {
  const { sol } = await single();
  const track = await addTrack(sol);
  const task = await add(sol, { trackId: track._id });
  assert.equal((await change(sol, task._id, { done: true })).status, 200);
  assert.equal((await view(sol)).partner, null);
  assert.equal((await call("DELETE", `/api/study/tracks/${track._id}`, sol)).status, 200);
  assert.equal((await call("DELETE", `/api/study/tasks/${task._id}`, sol)).status, 200);
  assert.deepEqual((await view(sol)).me, { tracks: [], tasks: [], carry: [], checkin: null, focus: [], focusMinutes: 0 });
});

test("signing in is required", async () => {
  assert.equal((await call("GET", "/api/study/today")).status, 401);
  assert.equal((await call("POST", "/api/study/tasks", undefined, { title: "x" })).status, 401);
});

test("only the owner can change a record", async () => {
  const { ana, ben } = await couple();
  const task = await add(ana);
  const track = await addTrack(ana);
  assert.equal((await change(ben, task._id, { title: "mine now" })).status, 404);
  assert.equal((await call("DELETE", `/api/study/tasks/${task._id}`, ben)).status, 404);
  assert.equal((await call("PATCH", `/api/study/tracks/${track._id}`, ben, { name: "x" })).status, 404);
  assert.equal((await call("DELETE", `/api/study/tracks/${track._id}`, ben)).status, 404);
  const data = await view(ana);
  assert.equal(data.me.tasks[0].title, "Read");
  assert.equal(data.me.tracks[0].name, "Maths");
});

test("missing ids give 404 and malformed ids are refused", async () => {
  const { sol } = await single();
  const missing = String(new mongoose.Types.ObjectId());
  for (const kind of ["tasks", "tracks"]) {
    const body = kind === "tasks" ? { title: "x" } : { name: "x" };
    for (const [id, expected] of [[missing, 404], ["nope", 404], ["123456789012", 404]] as const) {
      assert.equal((await call("PATCH", `/api/study/${kind}/${id}`, sol, body)).status, expected);
      assert.equal((await call("DELETE", `/api/study/${kind}/${id}`, sol)).status, expected);
    }
  }
});

test("a task can only be filed under its owner's track", async () => {
  const { ana, ben } = await couple();
  const theirs = await addTrack(ben);
  const mine = await addTrack(ana);
  const post = (trackId: unknown) => call("POST", "/api/study/tasks", ana, { title: "x", trackId });
  assert.equal((await post(theirs._id)).status, 404);
  assert.equal((await post("bad")).status, 400);
  const task = await add(ana, { trackId: mine._id });
  assert.equal((await change(ana, task._id, { trackId: theirs._id })).status, 404);
  assert.equal((await change(ana, task._id, { trackId: null })).body.data.trackId, null);
});

test("deleting a track keeps its tasks", async () => {
  const { sol } = await single();
  const track = await addTrack(sol);
  const task = await add(sol, { trackId: track._id });
  assert.equal((await call("DELETE", `/api/study/tracks/${track._id}`, sol)).status, 200);
  const data = await view(sol);
  assert.deepEqual(data.me.tracks, []);
  assert.deepEqual(ids(data.me.tasks), [task._id]);
  assert.equal(data.me.tasks[0].trackId, null);
});

test("bad input is refused with a message", async () => {
  const { sol } = await single();
  for (const body of [
    {},
    { title: "   " },
    { title: "x".repeat(201) },
    { title: "x", estMinutes: 0 },
    { title: "x", estMinutes: 1441 },
    { title: "x", estMinutes: 2.5 },
    { title: "x", priority: 4 },
    { title: "x", date: "2026-02-30" },
    { title: "x", pinned: "yes" },
  ]) {
    const res = await call("POST", "/api/study/tasks", sol, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(typeof res.body.error, "string");
  }
  const task = await add(sol, { title: "x".repeat(200), estMinutes: 1440 });
  for (const body of [{}, { done: "yes" }, { title: "" }, { userId: task.userId }]) {
    assert.equal((await change(sol, task._id, body)).status, 400, JSON.stringify(body));
  }
  for (const body of [{}, { name: " " }, { name: "x".repeat(81) }]) {
    assert.equal((await call("POST", "/api/study/tracks", sol, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await call("GET", "/api/study/today?date=2026-02-30", sol)).status, 400);
  assert.equal((await call("GET", "/api/study/today?date=1&date=2", sol)).status, 400);
});

test("a change touches only the fields sent", async () => {
  const { sol } = await single();
  const track = await addTrack(sol);
  const task = await add(sol, { trackId: track._id, estMinutes: 50, priority: 1, pinned: true });
  const res = await change(sol, task._id, { title: "Trees" });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, { ...task, title: "Trees" });
});

test("finishing a task stamps it once and unpins it", async () => {
  const { sol } = await single();
  const task = await add(sol, { pinned: true });
  const done = (await change(sol, task._id, { done: true })).body.data;
  assert.equal(done.done, true);
  assert.equal(done.pinned, false);
  assert.ok(!Number.isNaN(Date.parse(done.doneAt)));
  assert.equal((await change(sol, task._id, { done: true })).body.data.doneAt, done.doneAt);
  assert.equal((await change(sol, task._id, { pinned: true })).body.data.pinned, false);
  const open = (await change(sol, task._id, { done: false })).body.data;
  assert.deepEqual([open.done, open.doneAt, open.pinned], [false, null, false]);
});

test("a task planned for later cannot be finished yet", async () => {
  const { sol } = await single();
  const later = addDays(studyToday(), 3);
  const task = await add(sol, { date: later });
  assert.equal((await change(sol, task._id, { done: true })).status, 400);
  assert.equal((await change(sol, task._id, { date: studyToday(), done: true })).status, 200);
  assert.equal((await change(sol, task._id, { date: later })).status, 400);
  assert.equal((await change(sol, task._id, { date: later, done: false })).status, 200);
});

test("tasks are ordered open first, pinned then priority, finished latest first", async () => {
  const { sol } = await single();
  const low = await add(sol, { priority: 3 });
  const pinA = await add(sol, { pinned: true, priority: 3 });
  const high = await add(sol, { priority: 1 });
  const pinB = await add(sol, { pinned: true, priority: 1 });
  const early = await add(sol);
  const late = await add(sol);
  await change(sol, early._id, { done: true });
  await new Promise((done) => setTimeout(done, 5));
  await change(sol, late._id, { done: true });
  await change(sol, pinA._id, { title: "still first" });
  assert.deepEqual(
    ids((await view(sol)).me.tasks),
    [pinA, pinB, high, low, late, early].map((t) => t._id),
  );
});

test("at most three open tasks can be pinned on a day", async () => {
  const { sol } = await single();
  const today = studyToday();
  const pinned = [];
  for (let i = 0; i < 3; i++) pinned.push(await add(sol, { pinned: true }));
  const refused = await call("POST", "/api/study/tasks", sol, { title: "4", pinned: true });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /3/);
  assert.equal((await view(sol)).me.tasks.length, 3);

  const loose = await add(sol);
  assert.equal((await change(sol, loose._id, { pinned: true, title: "no" })).status, 409);
  assert.equal((await view(sol)).me.tasks.find((t: any) => t._id === loose._id).title, "Read");
  assert.equal((await change(sol, pinned[0]._id, { pinned: true, title: "edit" })).status, 200);

  await change(sol, pinned[0]._id, { done: true });
  assert.equal((await change(sol, loose._id, { pinned: true })).status, 200);
  assert.equal((await change(sol, pinned[0]._id, { done: false, pinned: true })).status, 409);
  assert.equal((await change(sol, pinned[0]._id, { done: false })).status, 200);
  assert.equal(await openPins(sol, today), 3);
});

test("moving a pinned task respects the limit of the new day", async () => {
  const { sol } = await single();
  const next = addDays(studyToday(), 1);
  for (let i = 0; i < 3; i++) await add(sol, { pinned: true });
  const moving = await add(sol, { pinned: true, date: next });
  assert.equal((await change(sol, moving._id, { date: studyToday() })).status, 409);
  assert.equal((await view(sol, next)).me.tasks[0].date, next);
  assert.equal((await change(sol, moving._id, { date: studyToday(), pinned: false })).status, 200);
});

test("the pin limit holds when requests race", async () => {
  const { sol } = await single();
  const today = studyToday();
  const results = await Promise.all(
    Array.from({ length: 8 }, () => call("POST", "/api/study/tasks", sol, { title: "x", pinned: true })),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 201, 201, 409, 409, 409, 409, 409]);
  assert.equal(await openPins(sol, today), 3);

  const next = addDays(today, 1);
  const loose = [];
  for (let i = 0; i < 6; i++) loose.push(await add(sol, { date: next }));
  const pins = await Promise.all(loose.map((t) => change(sol, t._id, { pinned: true })));
  assert.equal(pins.filter((r) => r.status === 200).length, 3);
  assert.equal(pins.filter((r) => r.status === 409).length, 3);
  assert.equal(await openPins(sol, next), 3);
});

test("finishing and pinning at the same time never leaves a finished task pinned", async () => {
  const { sol } = await single();
  for (let i = 0; i < 5; i++) {
    const task = await add(sol);
    await Promise.all([change(sol, task._id, { done: true }), change(sol, task._id, { pinned: true })]);
    const after = (await view(sol)).me.tasks.find((t: any) => t._id === task._id);
    assert.deepEqual([after.done, after.pinned], [true, false]);
  }
});

test("carry lists my open tasks from the fourteen days before today", async () => {
  const { ana, ben } = await couple();
  const today = studyToday();
  const yesterday = await add(ana, { date: addDays(today, -1) });
  const oldest = await add(ana, { date: addDays(today, -14) });
  await add(ana, { date: addDays(today, -15) });
  await add(ana, { date: today });
  await add(ana, { date: addDays(today, 1) });
  const finished = await add(ana, { date: addDays(today, -2) });
  await change(ana, finished._id, { done: true });
  await add(ben, { date: addDays(today, -1) });
  const data = await view(ana, addDays(today, 5));
  assert.equal(data.today, today);
  assert.equal(data.date, addDays(today, 5));
  assert.deepEqual(ids(data.me.carry), [yesterday._id, oldest._id]);
});

test("an import id is unique per person and never returned", async () => {
  const { StudyTask } = await import("../src/models/StudyTask");
  const { StudyTrack } = await import("../src/models/StudyTrack");
  await Promise.all([StudyTask.init(), StudyTrack.init()]);
  const { a, b, ana } = await couple();
  const task = (userId: unknown) => ({ userId, date: studyToday(), title: "old", legacyId: "7" });
  await StudyTask.create(task(a._id));
  await StudyTask.create(task(b._id));
  await assert.rejects(StudyTask.create(task(a._id)), /duplicate key/);
  await StudyTrack.create({ userId: a._id, name: "old", legacyId: "7" });
  await assert.rejects(StudyTrack.create({ userId: a._id, name: "again", legacyId: "7" }), /duplicate key/);
  await add(ana);
  await add(ana);
  assert.doesNotMatch(JSON.stringify(await view(ana)), /legacyId|pinSlot|pinnedAt|__v/);
});

test("pinned tasks brought in without a place still count towards the limit", async () => {
  const { StudyTask } = await import("../src/models/StudyTask");
  const { user, sol } = await single();
  const base = { userId: user._id, date: studyToday(), title: "old", pinned: true };
  await StudyTask.create([base, base, base]);
  assert.equal((await call("POST", "/api/study/tasks", sol, { title: "4", pinned: true })).status, 409);
});

test("every write tells both people to refetch", async () => {
  const { a, b, ana } = await couple();
  const expected = [`user:${a._id}`, `user:${b._id}`];
  const check = () => {
    assert.deepEqual(sent.map((s) => s.room), expected);
    for (const s of sent) assert.deepEqual([s.event, s.payload], ["study_changed", { area: "today" }]);
    sent.length = 0;
  };
  const track = await addTrack(ana);
  check();
  await call("PATCH", `/api/study/tracks/${track._id}`, ana, { name: "n" });
  check();
  const task = await add(ana);
  check();
  await change(ana, task._id, { done: true });
  check();
  await call("DELETE", `/api/study/tasks/${task._id}`, ana);
  check();
  await call("DELETE", `/api/study/tracks/${track._id}`, ana);
  check();
  await view(ana);
  assert.equal(sent.length, 0);

  const { user, sol } = await single();
  await add(sol);
  assert.deepEqual(sent.map((s) => s.room), [`user:${user._id}`]);
});

test("a task can be moved to today, whatever day the server says that is", async () => {
  const { ana } = await couple();
  const task = await add(ana, { date: addDays(studyToday(), -2) });
  const res = await change(ana, task._id, { date: "today" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.date, studyToday());
  assert.equal((await change(ana, task._id, { date: "tomorrow" })).status, 400);
});

test("a track deleted while a task is being saved is not left on it", async (t) => {
  const { ana } = await couple();
  const { StudyTask } = await import("../src/models/StudyTask");
  const { StudyTrack } = await import("../src/models/StudyTrack");
  const save = StudyTask.prototype.save;
  let doomed = "";
  t.mock.method(StudyTask.prototype, "save", async function (this: any, ...args: any[]) {
    if (doomed) await StudyTrack.deleteOne({ _id: doomed });
    return save.apply(this, args);
  });

  const first = await addTrack(ana);
  doomed = first._id;
  const created = await add(ana, { trackId: first._id });
  assert.equal(created.trackId, null);

  doomed = "";
  const second = await addTrack(ana);
  doomed = second._id;
  const moved = await change(ana, created._id, { trackId: second._id });
  assert.equal(moved.body.data.trackId, null);
  assert.equal((await StudyTask.findById(created._id))!.trackId, null);
});
