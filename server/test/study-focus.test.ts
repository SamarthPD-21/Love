import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "crypto";
import { io, Socket } from "socket.io-client";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { initSockets } from "../src/sockets";
import { addDays, mondayOf, studyToday } from "../src/services/studyDay";
import { StudyFocus } from "../src/models/StudyFocus";

let base = "";
const sockets: Socket[] = [];
before(async () => {
  base = await start((server) => void initSockets(server));
  await StudyFocus.init();
});
after(async () => {
  sockets.forEach((socket) => socket.close());
  await stop();
});

const TODAY = studyToday();
let tags = 0;
async function couple() {
  const { a, b } = await makeCouple(`focus${++tags}`);
  return { a, b, ana: tokenFor(a._id), ben: tokenFor(b._id) };
}
const save = (token: string, body: object = {}) =>
  call("POST", "/api/study/focus", token, { requestId: randomUUID(), date: TODAY, minutes: 25, ...body });
const today = async (token: string) => (await call("GET", "/api/study/today", token)).body.data;
const dayOfWeek = async (token: string) =>
  (await call("GET", `/api/study/week?from=${mondayOf(TODAY)}`, token)).body.data.days.find((d: any) => d.date === TODAY);
const make = async (token: string, kind: "tasks" | "tracks") =>
  (await call("POST", `/api/study/${kind}`, token, kind === "tasks" ? { title: "Read" } : { name: "DSA" })).body.data._id;

test("the owner sees their entries, the partner only the minutes", async () => {
  const p = await couple();
  const seen: string[] = [];
  const socket = io(base, { auth: { token: p.ben }, transports: ["websocket"], reconnection: false, forceNew: true });
  sockets.push(socket);
  socket.onAny((event, payload) => seen.push(JSON.stringify([event, payload])));
  await new Promise<void>((done) => socket.on("connect", () => done()));

  const taskId = await make(p.ana, "tasks");
  const saved = await save(p.ana, { note: "secretnote", taskId });
  assert.equal(saved.status, 201);
  await save(p.ana, { minutes: 55 });
  await new Promise((done) => setTimeout(done, 100));

  const mine = await today(p.ana);
  assert.equal(mine.me.focusMinutes, 80);
  assert.deepEqual(mine.me.focus.map((f: any) => f.note).sort(), ["", "secretnote"]);
  const theirs = await today(p.ben);
  assert.equal(theirs.partner.focusMinutes, 80);
  assert.equal(theirs.me.focusMinutes, 0);
  assert.deepEqual(theirs.me.focus, []);
  assert.equal(theirs.partner.focus, undefined);
  assert.deepEqual((await dayOfWeek(p.ben)).focus, { me: 0, partner: 80 });
  assert.deepEqual((await dayOfWeek(p.ana)).focus, { me: 80, partner: 0 });
  const week = await call("GET", `/api/study/week?from=${mondayOf(TODAY)}`, p.ben);
  assert.doesNotMatch(JSON.stringify([theirs.partner.focusMinutes, theirs.me, week.body]), /secretnote/);
  assert.doesNotMatch(JSON.stringify(theirs), new RegExp(`secretnote|${saved.body.data._id}`));
  assert.ok(seen.length);
  assert.doesNotMatch(seen.join(), /secretnote|minutes/);

  // Neither the partner nor another couple can delete or reuse it.
  const other = await couple();
  for (const token of [p.ben, other.ana]) {
    assert.equal((await call("DELETE", `/api/study/focus/${saved.body.data._id}`, token)).status, 404);
  }
  assert.equal((await today(other.ben)).partner.focusMinutes, 0);
  assert.equal((await call("DELETE", `/api/study/focus/${saved.body.data._id}`, p.ana)).status, 200);
  assert.equal((await today(p.ben)).partner.focusMinutes, 55);
});

test("one request id is saved once, even when sent twice at once", async () => {
  const p = await couple();
  const body = { requestId: randomUUID(), note: "once" };
  const both = await Promise.all([save(p.ana, body), save(p.ana, body)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 201]);
  assert.equal(both[0].body.data._id, both[1].body.data._id);
  assert.equal((await today(p.ana)).me.focusMinutes, 25);

  const clash = await save(p.ana, { ...body, minutes: 30 });
  assert.equal(clash.status, 409);
  assert.equal(clash.body.focus.note, "once");
  assert.equal(clash.body.focus.minutes, 25);
  // The same id is free for someone else, and tells them nothing about mine.
  assert.equal((await save(p.ben, { ...body, minutes: 30 })).status, 201);
});

test("links must be your own, and deleting them keeps the minutes", async () => {
  const p = await couple();
  const [taskId, trackId] = [await make(p.ana, "tasks"), await make(p.ana, "tracks")];
  assert.equal((await save(p.ben, { taskId })).status, 404);
  assert.equal((await save(p.ben, { trackId })).status, 404);
  const body = { requestId: randomUUID(), taskId, trackId };
  assert.equal((await save(p.ana, body)).status, 201);
  await call("DELETE", `/api/study/tasks/${taskId}`, p.ana);
  await call("DELETE", `/api/study/tracks/${trackId}`, p.ana);
  const { me } = await today(p.ana);
  assert.equal(me.focusMinutes, 25);
  assert.deepEqual([me.focus[0].taskId, me.focus[0].trackId], [null, null]);
  // A retry of the first request is a conflict that shows what is stored.
  const retry = await save(p.ana, body);
  assert.equal(retry.status, 409);
  assert.equal(retry.body.focus.taskId, null);
  assert.equal((await save(p.ana, { taskId })).body.error, "Task not found");
});

test("bounds and days", async () => {
  const p = await couple();
  for (const bad of [
    { minutes: 0 }, { minutes: 1441 }, { minutes: 1.5 }, { minutes: "25" }, { note: "x".repeat(1001) },
    { requestId: "nope" }, { date: "2026-02-31" }, { date: addDays(TODAY, 1) },
  ]) {
    assert.equal((await save(p.ana, bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await save(p.ana, { minutes: 1440, note: "😀".repeat(1000), date: addDays(TODAY, -30) })).status, 201);
  assert.equal((await save(p.ana, { minutes: 1 })).status, 201);
  assert.equal((await today(p.ana)).me.focusMinutes, 1);
});
