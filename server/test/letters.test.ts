import { after, before, test } from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { VoiceNote } from "../src/models/VoiceNote";
import { Letter } from "../src/models/Letter";
import { redis } from "../src/config/redis";

before(() => start());
// Notifications are written after the response; let them finish.
after(async () => {
  await delay(300);
  await stop();
});

test("a letter cannot be unlocked before its date; others can", async () => {
  const { a } = await makeCouple("seal");
  const token = tokenFor(a._id);
  const write = async (extra: object) =>
    (await call("POST", "/api/letters", token, { title: "t", content: "secret", ...extra })).body.data._id as string;

  const later = await write({ unlockType: "date", unlockDate: new Date(Date.now() + 86_400_000).toISOString() });
  const refused = await call("POST", `/api/letters/${later}/unlock`, token);
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /unlock date/);
  const still = (await call("GET", `/api/letters/${later}`, token)).body.data;
  assert.equal(still.isUnlocked, false);
  assert.notEqual(still.content, "secret");

  for (const extra of [{ unlockType: "manual" }, { unlockType: "date", unlockDate: "2000-01-01" }]) {
    const res = await call("POST", `/api/letters/${await write(extra)}/unlock`, token);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.content, "secret");
  }
});

const SEALED = { title: "sealed", content: "secret words", voiceNote: "https://example.test/secret.mp3", voiceDuration: 3,
  unlockType: "date", unlockDate: new Date(Date.now() + 86_400_000).toISOString() };

async function sealed(tag: string, extra: object = {}) {
  const { a, b } = await makeCouple(tag);
  const [ana, ben] = [tokenFor(a._id), tokenFor(b._id)];
  const id = (await call("POST", "/api/letters", ana, { ...SEALED, ...extra })).body.data._id as string;
  return { a, b, ana, ben, id };
}

test("only the author edits a letter, so editing cannot open or re-date it", async () => {
  const p = await sealed("edit");
  for (const body of [{ title: "x" }, { unlockType: "manual" }, { unlockDate: "2000-01-01" }]) {
    const res = await call("PUT", `/api/letters/${p.id}`, p.ben, body);
    assert.equal(res.status, 403);
    assert.doesNotMatch(JSON.stringify(res.body), /secret/);
  }
  const mine = await call("PUT", `/api/letters/${p.id}`, p.ana, { title: "renamed" });
  assert.equal(mine.status, 200);
  assert.equal(mine.body.data.content, "secret words");
  assert.equal(mine.body.data.unlockType, "date");
});

test("the voice note of a sealed letter is heard only by its author until it opens", async () => {
  const p = await sealed("voice", { unlockType: "manual", unlockDate: null });
  const heard = async (token: string) => (await call("GET", "/api/voice-notes", token)).body.data.length;
  assert.equal(await heard(p.ana), 1);
  assert.equal(await heard(p.ben), 0);
  assert.doesNotMatch(JSON.stringify((await call("GET", "/api/daily", p.ben)).body), /secret\.mp3/);
  await call("POST", `/api/letters/${p.id}/unlock`, p.ben);
  assert.equal(await heard(p.ben), 1);

  const due = await sealed("voice-due", { unlockDate: "2000-01-01" });
  assert.equal(await heard(due.ben), 1);
});

test("removing a sealed letter does not release its voice note", async () => {
  const p = await sealed("remove");
  assert.equal((await call("DELETE", `/api/letters/${p.id}`, p.ben)).status, 200);
  assert.deepEqual((await call("GET", "/api/voice-notes", p.ben)).body.data, []);
});

test("a voice note cannot point at another couple's letter", async () => {
  const p = await sealed("owner");
  const q = await makeCouple("stranger");
  const token = tokenFor(q.a._id);
  for (const ref of [{ letterId: p.id }, { openWhenLetterId: p.id }, { letterId: "nonsense" }]) {
    const res = await call("POST", "/api/voice-notes", token, { audioUrl: "u", duration: 1, category: "Love", ...ref });
    assert.equal(res.status, 404);
  }
  // A record saved before the check existed.
  await VoiceNote.create({ audioUrl: "u", duration: 1, category: "Love", letterId: p.id,
    relationshipId: q.relationship._id, userId: q.a._id });
  const list = (await call("GET", "/api/voice-notes", token)).body;
  assert.equal(list.data.length, 1);
  assert.doesNotMatch(JSON.stringify(list), /"sealed"/);
});

const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();
const recordings = async (token: string) =>
  (await call("GET", "/api/voice-notes", token)).body.data.map((n: any) => n.audioUrl);

test("an opened letter is sealed again when its author moves it to later or changes how it opens", async () => {
  for (const [tag, start, change] of [
    ["later", { unlockType: "date", unlockDate: "2000-01-01" }, { unlockDate: tomorrow() }],
    ["retype", { unlockType: "manual", unlockDate: null }, { unlockType: "event", unlockEvent: "graduation" }],
  ] as const) {
    const p = await sealed(`reseal-${tag}`, start);
    assert.equal((await call("POST", `/api/letters/${p.id}/unlock`, p.ben)).status, 200);
    // A plain edit leaves it open.
    await call("PUT", `/api/letters/${p.id}`, p.ana, { title: "typo", unlockType: start.unlockType });
    assert.equal((await call("GET", `/api/letters/${p.id}`, p.ben)).body.data.isUnlocked, true);

    assert.equal((await call("PUT", `/api/letters/${p.id}`, p.ana, { ...change, content: "new secret" })).status, 200);
    const seen = (await call("GET", `/api/letters/${p.id}`, p.ben)).body.data;
    assert.equal(seen.isUnlocked, false);
    assert.notEqual(seen.content, "new secret");
    assert.deepEqual(await recordings(p.ben), []);
  }
});

test("the attached recording follows the letter when it is replaced or taken out", async () => {
  const p = await sealed("swap", { unlockType: "manual", unlockDate: null });
  await call("PUT", `/api/letters/${p.id}`, p.ana, { voiceNote: "https://example.test/second.mp3" });
  assert.deepEqual(await recordings(p.ana), ["https://example.test/second.mp3"]);
  await call("PUT", `/api/letters/${p.id}`, p.ana, { voiceNote: "" });
  assert.deepEqual(await recordings(p.ana), []);
  await call("PUT", `/api/letters/${p.id}`, p.ana, { voiceNote: "https://example.test/third.mp3" });
  assert.deepEqual(await recordings(p.ana), ["https://example.test/third.mp3"]);
  assert.deepEqual(await recordings(p.ben), []);
});

test("a removal that stops half way leaves a sealed letter to try again", async (t) => {
  const p = await sealed("halfway");
  const failing = t.mock.method(VoiceNote, "deleteMany", (() => Promise.reject(new Error("stopped"))) as any);
  assert.equal((await call("DELETE", `/api/letters/${p.id}`, p.ana)).status, 500);
  failing.mock.restore();
  assert.deepEqual(await recordings(p.ben), []);
  assert.equal((await call("DELETE", `/api/letters/${p.id}`, p.ana)).status, 200);
  assert.deepEqual(await recordings(p.ana), []);
});

test("an opened letter's recording stays after removal; one left without its letter is its author's only", async () => {
  const p = await sealed("kept", { unlockType: "manual", unlockDate: null });
  await call("POST", `/api/letters/${p.id}/unlock`, p.ben);
  assert.equal((await call("DELETE", `/api/letters/${p.id}`, p.ana)).status, 200);
  const [note] = (await call("GET", "/api/voice-notes", p.ben)).body.data;
  assert.equal(note.letterId, null);
  assert.match(note.title, /"sealed"/);
  assert.equal((await VoiceNote.findById(note._id))!.letterId, null);

  // As left by a removal from before recordings were detached.
  const old = await sealed("orphan");
  await Letter.deleteOne({ _id: old.id });
  assert.equal((await recordings(old.ana)).length, 1);
  assert.deepEqual(await recordings(old.ben), []);
  assert.doesNotMatch(JSON.stringify((await call("GET", "/api/daily", old.ben)).body), /secret\.mp3/);
});

const A = "https://example.test/secret.mp3";
const B = "https://example.test/second.mp3";

test("a failed edit exposes no new recording, and trying again finishes it", async (t) => {
  const p = await sealed("failed", { unlockType: "manual", unlockDate: null });
  await call("POST", `/api/letters/${p.id}/unlock`, p.ben);
  assert.equal((await call("PUT", `/api/letters/${p.id}`, p.ana, { voiceNote: B, unlockDate: "nonsense" })).status, 400);
  assert.equal((await call("POST", "/api/letters", p.ana, { ...SEALED, unlockDate: "nonsense" })).status, 400);
  const failing = t.mock.method(Letter, "findOneAndUpdate", (() => Promise.reject(new Error("stopped"))) as any);
  await call("PUT", `/api/letters/${p.id}`, p.ana, { voiceNote: B, unlockType: "date", unlockDate: tomorrow() });
  failing.mock.restore();
  assert.deepEqual(await recordings(p.ben), [A]);

  const create = t.mock.method(VoiceNote, "create", (() => Promise.reject(new Error("stopped"))) as any);
  assert.equal((await call("PUT", `/api/letters/${p.id}`, p.ana, { voiceNote: B })).status, 500);
  create.mock.restore();
  assert.deepEqual(await recordings(p.ben), []);
  assert.equal((await call("PUT", `/api/letters/${p.id}`, p.ana, { voiceNote: B })).status, 200);
  assert.deepEqual(await recordings(p.ben), [B]);
  assert.deepEqual(await recordings(p.ana), [B]);
});

test("a recording its letter no longer carries stays with its author; a linked note is heard once open", async () => {
  const p = await sealed("stale", { unlockType: "manual", unlockDate: null });
  // As left by a replacement from before recordings followed their letters.
  await Letter.updateOne({ _id: p.id }, { voiceNote: B });
  const linked = { audioUrl: "linked.mp3", duration: 1, category: "Love", letterId: p.id };
  assert.equal((await call("POST", "/api/voice-notes", p.ana, linked)).status, 201);
  await call("POST", `/api/letters/${p.id}/unlock`, p.ben);
  assert.deepEqual(await recordings(p.ben), ["linked.mp3"]);
  assert.equal((await recordings(p.ana)).length, 2);
  assert.doesNotMatch(JSON.stringify((await call("GET", "/api/daily", p.ben)).body), /secret\.mp3/);
  await call("DELETE", `/api/letters/${p.id}`, p.ana);
  // The current recording is given a note of its own; the dropped one stays private.
  assert.deepEqual(await recordings(p.ben), [B, "linked.mp3"]);
});

test("an unlock that read an older schedule does not open a letter moved to later", async (t) => {
  for (const [tag, method, path] of [["read", "GET", ""], ["press", "POST", "/unlock"]] as const) {
    const p = await sealed(`race-${tag}`, { unlockDate: "2000-01-01" });
    const stale = (await Letter.findById(p.id))!;
    await Letter.updateOne({ _id: p.id }, { unlockDate: new Date(tomorrow()) });
    t.mock.method(Letter, "findOne", (() => ({ populate: async () => stale, then: (done: any) => done(stale) })) as any, { times: 1 });
    const res = await call(method, `/api/letters/${p.id}${path}`, p.ben);
    assert.doesNotMatch(JSON.stringify(res.body), /secret words/);
    assert.equal((await Letter.findById(p.id))!.isUnlocked, false);
  }
});

test("removing an opened letter always leaves its current recording playable", async (t) => {
  const p = await sealed("lasting", { unlockType: "manual", unlockDate: null });
  // The attached note is still the one a replacement left behind.
  await Letter.updateOne({ _id: p.id }, { voiceNote: B });
  await call("POST", `/api/letters/${p.id}/unlock`, p.ben);
  const create = t.mock.method(VoiceNote, "create", (() => Promise.reject(new Error("stopped"))) as any);
  assert.equal((await call("DELETE", `/api/letters/${p.id}`, p.ana)).status, 500);
  create.mock.restore();
  assert.ok(await Letter.exists({ _id: p.id }));
  assert.equal((await call("DELETE", `/api/letters/${p.id}`, p.ana)).status, 200);
  assert.deepEqual(await recordings(p.ben), [B]);
});

test("sealing a letter again also forgets the past surprises that quoted it", async (t) => {
  const store = new Map<string, string>();
  Object.defineProperty(redis, "status", { configurable: true, get: () => "ready" });
  t.after(() => void delete (redis as any).status);
  t.mock.method(redis, "get", (async (key: string) => store.get(key) ?? null) as any);
  t.mock.method(redis, "set", (async (key: string, value: string) => void store.set(key, value)) as any);
  t.mock.method(redis, "del", (async (...keys: string[]) => keys.forEach((key) => store.delete(key))) as any);
  t.mock.method(redis, "scanStream", (({ match }: { match: string }) => {
    const pattern = new RegExp(`^${match.split("*").join(".*")}$`);
    return Readable.from([[...store.keys()].filter((key) => pattern.test(key))]);
  }) as any);

  const p = await sealed("history", { unlockType: "manual", unlockDate: null, voiceNote: "" });
  await call("POST", `/api/letters/${p.id}/unlock`, p.ben);
  const history = async () => JSON.stringify((await call("GET", "/api/daily/history", p.ben)).body);
  assert.match(await history(), /secret words/);
  await call("PUT", `/api/letters/${p.id}`, p.ana, { unlockType: "date", unlockDate: tomorrow() });
  assert.doesNotMatch(await history(), /secret words/);
});

test("a letter that opens on a date cannot be made without one", async () => {
  const p = await sealed("undated", { unlockType: "manual", unlockDate: null });
  for (const unlockDate of [undefined, "", null]) {
    const res = await call("POST", "/api/letters", p.ana, { ...SEALED, unlockDate });
    assert.equal(res.status, 400, String(unlockDate));
  }
  assert.equal((await call("PUT", `/api/letters/${p.id}`, p.ana, { unlockType: "date" })).status, 400);

  // One saved like that before the check: the other person cannot open it, its author can repair it.
  await Letter.updateOne({ _id: p.id }, { $set: { unlockType: "date" }, $unset: { unlockDate: 1 } });
  assert.equal((await call("POST", `/api/letters/${p.id}/unlock`, p.ben)).status, 403);
  assert.equal((await call("PUT", `/api/letters/${p.id}`, p.ana, { unlockDate: "2000-01-01" })).status, 200);
  assert.equal((await call("POST", `/api/letters/${p.id}/unlock`, p.ben)).status, 200);
});

test("removing an open-when letter keeps the recording it carries now", async (t) => {
  const { a, b } = await makeCouple("openwhen");
  const [ana, ben] = [tokenFor(a._id), tokenFor(b._id)];
  const made = await call("POST", "/api/open-when", ana, { category: "Comfort", title: "rain", content: "c", voiceNote: A });
  const path = `/api/open-when/${made.body.data._id}`;
  assert.equal((await call("PUT", path, ana, { voiceNote: B })).status, 200);
  // As left by an edit from before replacing one kept a note of it.
  await VoiceNote.deleteOne({ openWhenLetterId: made.body.data._id, audioUrl: B });
  const create = t.mock.method(VoiceNote, "create", (() => Promise.reject(new Error("stopped"))) as any);
  assert.equal((await call("DELETE", path, ana)).status, 500);
  create.mock.restore();
  assert.equal((await call("GET", path, ana)).status, 200);
  assert.equal((await call("DELETE", path, ana)).status, 200);
  assert.deepEqual((await recordings(ben)).sort(), [B, A].sort());
});

test("emptying a letter's date removes it, and leaving it out does not", async () => {
  const p = await sealed("emptied", { unlockDate: "2000-01-01" });
  const path = `/api/letters/${p.id}`;
  assert.equal((await call("PUT", path, p.ana, { unlockType: "manual" })).status, 200);
  assert.ok((await Letter.findById(p.id))!.unlockDate);
  assert.equal((await call("PUT", path, p.ana, { unlockDate: null })).status, 200);
  assert.equal((await Letter.findById(p.id))!.unlockDate ?? null, null);
  // Without this the old date, long past, would open it at once.
  assert.equal((await call("PUT", path, p.ana, { unlockType: "date" })).status, 400);
});

test("a recording replaced in an open-when letter belongs to whoever replaced it", async () => {
  const { a, b } = await makeCouple("openwhen-by");
  const [ana, ben] = [tokenFor(a._id), tokenFor(b._id)];
  const made = await call("POST", "/api/open-when", ana, { category: "Comfort", title: "rain", content: "c", voiceNote: A });
  const path = `/api/open-when/${made.body.data._id}`;
  const replaced = await call("PUT", path, ben, { voiceNote: B, voiceDuration: 7 });
  assert.equal(replaced.body.data.voiceNote, B);
  assert.equal((await call("PUT", path, ana, { voiceNote: B, title: "storm" })).status, 200);
  assert.equal((await call("DELETE", path, ana)).status, 200);
  const notes = await VoiceNote.find({ relationshipId: a.relationshipId }).sort({ audioUrl: 1 }).lean();
  assert.deepEqual(
    notes.map((n) => [n.audioUrl, String(n.userId)]).sort(),
    [[A, String(a._id)], [B, String(b._id)]].sort()
  );
  assert.equal(notes.find((n) => n.audioUrl === B)!.duration, 7);

  // Also when its note was removed before the letter was.
  const again = await call("POST", "/api/open-when", ana, { category: "Comfort", title: "sun", content: "c", voiceNote: A });
  const C = "https://example.test/c.mp3";
  await call("PUT", `/api/open-when/${again.body.data._id}`, ben, { voiceNote: C });
  await VoiceNote.deleteOne({ audioUrl: C });
  assert.equal((await call("DELETE", `/api/open-when/${again.body.data._id}`, ana)).status, 200);
  assert.equal(String((await VoiceNote.findOne({ audioUrl: C }))!.userId), String(b._id));
});
