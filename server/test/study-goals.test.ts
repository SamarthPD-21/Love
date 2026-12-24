import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { addDays, dayEnd, studyToday } from "../src/services/studyDay";
import { Countdown } from "../src/models/Countdown";
import { Dream } from "../src/models/Dream";
import { StudyTrack } from "../src/models/StudyTrack";

before(async () => {
  await start();
  await Promise.all([Dream.init(), Countdown.init()]);
});
after(stop);

let tags = 0;
async function couple() {
  const { a, b, relationship } = await makeCouple(`goals${++tags}`);
  return { a, b, relationship, ana: tokenFor(a._id), ben: tokenFor(b._id) };
}
const list = async (token: string) => (await call("GET", "/api/study/goals", token)).body.data;
const goalOf = async (token: string, body: object = {}) =>
  (await call("POST", "/api/study/goals", token, { title: "Finish DSA", ...body })).body.data;
const stepOf = async (token: string, goal: string, title: string) =>
  (await call("POST", `/api/study/goals/${goal}/milestones`, token, { title })).body.data.milestones.at(-1);
const deadlineOf = async (token: string, body: object = {}) =>
  (await call("POST", "/api/study/deadlines", token, { title: "OS exam", day: "2030-03-04", ...body })).body.data;

test("both see goals and deadlines; only the owner changes a goal; another couple sees nothing", async () => {
  const p = await couple();
  const q = await couple();
  const goal = await goalOf(p.ana, { targetDay: "2030-05-01" });
  const step = await stepOf(p.ana, goal._id, "Trees");
  const deadline = await deadlineOf(p.ana);
  const seen = await list(p.ben);
  assert.deepEqual([seen.goals.length, seen.deadlines.length, seen.goals[0].targetDay], [1, 1, "2030-05-01"]);
  assert.equal((await list(q.ana)).goals.length + (await list(q.ana)).deadlines.length, 0);

  const g = `/api/study/goals/${goal._id}`;
  for (const token of [p.ben, q.ana]) {
    assert.equal((await call("PATCH", g, token, { title: "x" })).status, 404);
    assert.equal((await call("DELETE", g, token)).status, 404);
    assert.equal((await call("POST", `${g}/milestones`, token, { title: "x" })).status, 404);
    assert.equal((await call("PATCH", `${g}/milestones/${step._id}`, token, { done: true })).status, 404);
    assert.equal((await call("DELETE", `${g}/milestones/${step._id}`, token)).status, 404);
    assert.equal((await call("PUT", `${g}/milestones/order`, token, { ids: [step._id] })).status, 404);
  }
  assert.equal((await call("PATCH", `/api/study/deadlines/${deadline._id}`, q.ana, { title: "x" })).status, 404);
});

test("the old routes cannot change or remove study records, and cannot create them", async () => {
  const p = await couple();
  const goal = await goalOf(p.ana);
  const deadline = await deadlineOf(p.ana, { who: String(p.a._id) });
  for (const token of [p.ana, p.ben]) {
    assert.equal((await call("PUT", `/api/dreams/${goal._id}`, token, { isCompleted: true })).status, 403);
    assert.equal((await call("DELETE", `/api/dreams/${goal._id}`, token)).status, 403);
    assert.equal((await call("PUT", `/api/countdowns/${deadline._id}`, token, { title: "x" })).status, 403);
    assert.equal((await call("DELETE", `/api/countdowns/${deadline._id}`, token)).status, 403);
  }
  assert.equal((await Dream.findById(goal._id))!.isCompleted, false);
  assert.equal((await Countdown.findById(deadline._id))!.title, "OS exam");
  // Both lists show them, marked.
  assert.equal((await call("GET", "/api/dreams", p.ben)).body.data[0].study, true);
  assert.equal((await call("GET", "/api/countdowns", p.ben)).body.data[0].study, true);
  const made = await call("POST", "/api/dreams", p.ana, { title: "Plain", study: true, milestones: [] });
  assert.equal(made.body.data.study, undefined);
});

test("a deadline for both is changed by either; one for a person only by that person", async () => {
  const p = await couple();
  const both = await deadlineOf(p.ana, { isEstimate: true, note: "room 4" });
  assert.deepEqual([both.who, both.isEstimate, both.note, both.canEdit], [null, true, "room 4", true]);
  const hers = await deadlineOf(p.ana, { who: String(p.a._id) });
  assert.equal(hers.isEstimate, false);
  assert.equal((await call("PATCH", `/api/study/deadlines/${both._id}`, p.ben, { isEstimate: false })).status, 200);
  assert.equal((await list(p.ben)).deadlines.find((d: any) => d._id === hers._id).canEdit, false);
  assert.equal((await call("PATCH", `/api/study/deadlines/${hers._id}`, p.ben, { title: "x" })).status, 404);
  assert.equal((await call("DELETE", `/api/study/deadlines/${hers._id}`, p.ben)).status, 404);
  assert.equal((await call("PATCH", `/api/study/deadlines/${both._id}`, p.ben, { who: String(p.a._id) })).status, 403);
  assert.equal((await call("POST", "/api/study/deadlines", p.ben, { title: "x", day: "2030-01-01", who: String(p.a._id) })).status, 403);
  assert.equal((await call("DELETE", `/api/study/deadlines/${both._id}`, p.ben)).status, 200);
  assert.equal((await call("POST", "/api/study/deadlines", p.ana, { title: "x", day: "2030-02-31" })).status, 400);
});

test("a goal takes only its owner's track, and deleting the track clears it", async () => {
  const p = await couple();
  const theirs = await StudyTrack.create({ userId: p.b._id, name: "His" });
  const hers = await StudyTrack.create({ userId: p.a._id, name: "Hers" });
  assert.equal((await call("POST", "/api/study/goals", p.ana, { title: "x", trackId: String(theirs._id) })).status, 404);
  const goal = await goalOf(p.ana, { trackId: String(hers._id) });
  assert.equal((await call("PATCH", `/api/study/goals/${goal._id}`, p.ana, { trackId: String(theirs._id) })).status, 404);
  assert.equal((await call("DELETE", `/api/study/tracks/${hers._id}`, p.ana)).status, 200);
  assert.equal((await list(p.ana)).goals[0].trackId, null);
});

test("steps: two quick ticks both stay; rename, reorder, delete; the goal is finished only when asked", async () => {
  const p = await couple();
  const goal = await goalOf(p.ana, { targetDay: "2030-05-01" });
  const g = `/api/study/goals/${goal._id}`;
  const [a, b, c] = [await stepOf(p.ana, goal._id, "a"), await stepOf(p.ana, goal._id, "b"), await stepOf(p.ana, goal._id, "c")];
  await Promise.all([a, b, c].map((s) => call("PATCH", `${g}/milestones/${s._id}`, p.ana, { done: true })));
  let now = (await list(p.ana)).goals[0];
  assert.deepEqual(now.milestones.map((s: any) => s.done), [true, true, true]);
  assert.equal(now.done, false);
  await call("PUT", `${g}/milestones/order`, p.ana, { ids: [c._id, a._id, b._id] });
  await call("PATCH", `${g}/milestones/${a._id}`, p.ana, { title: "A" });
  await call("DELETE", `${g}/milestones/${b._id}`, p.ana);
  now = (await list(p.ana)).goals[0];
  assert.deepEqual(now.milestones.map((s: any) => [s.title, s.done]), [["c", true], ["A", true]]);
  assert.equal((await call("PATCH", g, p.ana, { done: true, targetDay: null })).body.data.done, true);
  const stored = (await Dream.findById(goal._id))!;
  assert.ok(stored.doneAt);
  assert.equal(stored.targetDate, undefined);
  await call("PATCH", g, p.ana, { done: false });
  assert.equal((await Dream.findById(goal._id))!.doneAt, null);
});

test("days are decided in the study time zone, also around midnight and a clock change", async () => {
  const zone = process.env.STUDY_TZ;
  for (const tz of ["Asia/Kolkata", "America/New_York"]) {
    process.env.STUDY_TZ = tz;
    for (const day of ["2030-03-09", "2030-03-10", "2030-11-03", "2030-12-31"]) {
      const end = dayEnd(day);
      assert.equal(studyToday(end), day);
      assert.equal(studyToday(new Date(end.getTime() + 60_000)), addDays(day, 1));
    }
  }
  process.env.STUDY_TZ = "Asia/Kolkata";
  assert.equal(dayEnd("2030-03-04").toISOString(), "2030-03-04T18:29:00.000Z");
  const p = await couple();
  const deadline = await deadlineOf(p.ana);
  assert.equal((await Countdown.findById(deadline._id))!.targetDate.toISOString(), "2030-03-04T18:29:00.000Z");
  assert.equal((await list(p.ana)).today, studyToday());
  if (zone === undefined) delete process.env.STUDY_TZ;
  else process.env.STUDY_TZ = zone;
});

test("records saved before study fields existed are served and changed as before", async () => {
  const p = await couple();
  const base = { relationshipId: p.relationship._id, userId: p.a._id, createdAt: new Date(), description: "" };
  const dream = (await Dream.collection.insertOne({ ...base, title: "Kyoto", category: "travel", isCompleted: false })).insertedId;
  const countdown = (await Countdown.collection.insertOne({ ...base, title: "Visit", targetDate: new Date("2030-01-01"), coverImage: "" })).insertedId;
  const extra = ["study", "trackId", "milestones", "doneAt", "importKey", "who", "isEstimate", "day"];
  for (const path of ["dreams", "countdowns"]) {
    const [record] = (await call("GET", `/api/${path}`, p.ben)).body.data;
    assert.deepEqual(extra.filter((key) => key in record), []);
  }
  assert.equal((await call("PUT", `/api/dreams/${dream}`, p.ben, { isCompleted: true })).body.data.isCompleted, true);
  assert.equal((await call("PUT", `/api/countdowns/${countdown}`, p.ben, { title: "Trip" })).body.data.title, "Trip");
  const stored = await Dream.collection.findOne({ _id: dream });
  assert.deepEqual(extra.filter((key) => key in stored!), []);
  assert.equal((await list(p.ana)).goals.length, 0);
  assert.equal((await call("DELETE", `/api/dreams/${dream}`, p.ben)).status, 200);
  assert.equal((await call("DELETE", `/api/countdowns/${countdown}`, p.ben)).status, 200);
});

test("a track removed while a goal is being saved is not left on it", async (t) => {
  const p = await couple();
  const track = async (name: string) => String((await StudyTrack.create({ userId: p.a._id, name }))._id);
  const [first, second] = [await track("first"), await track("second")];
  const goal = await goalOf(p.ana);
  const create = Dream.create.bind(Dream);
  t.mock.method(Dream, "create", (async (doc: any) => {
    await StudyTrack.deleteOne({ _id: first });
    return create(doc);
  }) as any);
  assert.equal((await goalOf(p.ana, { trackId: first })).trackId, null);
  const update = Dream.findOneAndUpdate.bind(Dream);
  t.mock.method(Dream, "findOneAndUpdate", ((...args: any[]) =>
    StudyTrack.deleteOne({ _id: second }).then(() => (update as any)(...args))) as any);
  const moved = await call("PATCH", `/api/study/goals/${goal._id}`, p.ana, { trackId: second });
  assert.equal(moved.body.data.trackId, null);
  assert.equal(await Dream.countDocuments({ trackId: { $in: [first, second] } }), 0);
});

test("steps added together get their own places, and a reorder names every step once", async () => {
  const p = await couple();
  const goal = await goalOf(p.ana);
  const g = `/api/study/goals/${goal._id}`;
  await Promise.all(["a", "b", "c", "d"].map((title) => stepOf(p.ana, goal._id, title)));
  const steps = (await list(p.ana)).goals[0].milestones;
  assert.deepEqual(steps.map((s: any) => s.sort), [0, 1, 2, 3]);
  const ids = steps.map((s: any) => s._id);
  for (const wrong of [ids.slice(1), [ids[0], ids[0], ids[1], ids[2]], [...ids.slice(1), goal._id], []]) {
    const res = await call("PUT", `${g}/milestones/order`, p.ana, { ids: wrong });
    assert.ok([400, 409].includes(res.status), `${res.status} for ${wrong.length}`);
  }
  assert.equal((await call("PUT", `${g}/milestones/order`, p.ana, { ids: [...ids].reverse() })).status, 200);
});
