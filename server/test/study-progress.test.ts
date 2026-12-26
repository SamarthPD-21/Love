import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "crypto";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { StudyFocus } from "../src/models/StudyFocus";
import { StudyTask } from "../src/models/StudyTask";
import { StudyCheckin } from "../src/models/StudyWeek";
import { User } from "../src/models/User";
import { addDays, studyToday } from "../src/services/studyDay";
import { progressStats } from "../src/routes/study/progress";

const today = studyToday();
const year = Number(today.slice(0, 4));
const get = (id: unknown, shown = String(year)) =>
  call("GET", `/api/study/progress?year=${shown}`, tokenFor(id));
const focus = (userId: unknown, date: string, minutes: number) =>
  StudyFocus.create({ userId, date, minutes, requestId: randomUUID(), note: "private note", trackId: userId });

test("a run crosses January, allows an empty today and stops at a gap", () => {
  const days = ["2023-12-30", "2023-12-31", "2024-01-01"].map((date) => ({ date, minutes: 10, tasks: 0 }));
  days.push({ date: "2024-01-02", minutes: 0, tasks: 1 });
  assert.deepEqual(progressStats(days, "2024-01-02", 2024), {
    minutes: 10, daysStudied: 1, longestRun: 1, currentRun: 3,
  });
  assert.equal(progressStats(days, "2024-01-03", 2023).currentRun, 0);
  days.push({ date: "2024-01-03", minutes: 5, tasks: 0 });
  assert.equal(progressStats(days, "2024-01-03", 2023).currentRun, 1);
});

before(async () => { await start(); });
after(stop);

test("daily totals stay private to the couple and use the task date", async () => {
  const { a, b } = await makeCouple("prog1");
  const other = await makeCouple("prog2");
  await focus(other.a._id, `${year - 5}-01-01`, 99);
  await focus(other.b._id, today, 99);
  await focus(b._id, today, 20);
  await focus(b._id, today, 60);
  await StudyCheckin.create({ userId: b._id, date: today, wins: "private win" });
  const task = { userId: b._id, title: "private title", done: true, doneAt: new Date() };
  const end = `${year - 1}-12-31`;
  await StudyTask.create([{ ...task, date: end }, { ...task, date: today }, { ...task, date: today, done: false }]);
  const { body: { data } } = await get(a._id);
  assert.equal(data.firstYear, year - 1);
  assert.equal(data.today, today);
  assert.deepEqual(data.me.days, []);
  assert.deepEqual(Object.keys(data.partner).sort(), ["_id", "days", "name", "recent", "stats"]);
  assert.deepEqual(data.partner.days, [{ date: today, minutes: 80, tasks: 1 }]);
  assert.equal(data.partner.recent.length, 14);
  assert.equal(data.partner.recent[0].date, addDays(today, -13));
  assert.deepEqual(data.partner.recent[13], data.partner.days[0]);
  assert.doesNotMatch(JSON.stringify(data), /private|trackId|note|title|checkin|requestId/i);
  const past = (await get(a._id, String(year - 1))).body.data;
  assert.deepEqual(past.partner.days, [{ date: end, minutes: 0, tasks: 1 }]);
  assert.deepEqual(past.partner.recent, data.partner.recent);
});

test("a single account and invalid years", async () => {
  const user = await User.create({ name: "solo", email: "solo@example.test", passwordHash: "x" });
  const { data } = (await get(user._id)).body;
  assert.equal(data.partner, null);
  assert.equal(data.firstYear, year);
  for (const bad of ["", "0000", "1900", "abc", "2020.5", String(year + 1)]) {
    assert.equal((await get(user._id, bad)).status, 400);
  }
});
