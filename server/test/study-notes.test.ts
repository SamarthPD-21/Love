import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { StudyNote } from "../src/models/StudyNote";
import { User } from "../src/models/User";

before(async () => {
  await start();
  await StudyNote.init();
});
after(stop);

let tags = 0;
async function couple() {
  const { a, b } = await makeCouple(`notes${++tags}`);
  return { a, b, ana: tokenFor(a._id), ben: tokenFor(b._id) };
}
const make = async (token: string, body: object = {}) =>
  (await call("POST", "/api/study/notes", token, { title: "Trip", ...body })).body.data;
const list = async (token: string, q = "") =>
  (await call("GET", `/api/study/notes${q ? `?q=${encodeURIComponent(q)}` : ""}`, token)).body.data;
const one = (id: string) => `/api/study/notes/${id}`;

test("both may read, change, pin and delete; another couple and a person with no home may not", async () => {
  const p = await couple();
  const q = await couple();
  const solo = await User.create({ name: "noor", email: "noor-notes@example.test", passwordHash: "x" });
  const noor = tokenFor(solo._id);
  const note = await make(p.ana, { body: "packing" });
  assert.equal((await call("GET", one(note._id), p.ben)).body.data.note.body, "packing");
  const changed = await call("PATCH", one(note._id), p.ben, { version: 1, pinned: true, body: "packed" });
  assert.deepEqual(
    [changed.status, changed.body.data.version, changed.body.data.pinned, changed.body.data.updatedBy],
    [200, 2, true, String(p.b._id)],
  );
  assert.equal((await list(q.ana)).notes.length, 0);
  assert.equal((await list(noor)).joined, false);
  for (const [token, status] of [[q.ana, 404], [noor, 409]] as const) {
    for (const res of [
      await call("GET", one(note._id), token),
      await call("PATCH", one(note._id), token, { version: 2, title: "x" }),
      await call("DELETE", `${one(note._id)}?version=2`, token),
    ]) {
      assert.equal(res.status, status);
      assert.equal(res.body.note, undefined);
    }
  }
  assert.equal((await call("POST", "/api/study/notes", noor, { title: "x" })).status, 409);
  assert.equal((await call("GET", "/api/study/notes")).status, 401);
  assert.equal((await call("DELETE", `${one(note._id)}?version=2`, p.ana)).status, 200);
});

test("of two changes from one version, one lands and the other is shown what did", async () => {
  const p = await couple();
  const note = await make(p.ana);
  const both = await Promise.all(
    [p.ana, p.ben].map((token, i) => call("PATCH", one(note._id), token, { version: 1, body: `text ${i}` })),
  );
  assert.deepEqual(both.map((res) => res.status).sort(), [200, 409]);
  const won = both.find((res) => res.status === 200)!.body.data;
  const lost = both.find((res) => res.status === 409)!.body.note;
  assert.deepEqual([lost.body, lost.version], [won.body, 2]);

  const stale = await call("DELETE", `${one(note._id)}?version=1`, p.ben);
  assert.deepEqual([stale.status, stale.body.note.version], [409, 2]);
  assert.equal(await StudyNote.countDocuments({ _id: note._id }), 1);
  assert.equal((await call("DELETE", `${one(note._id)}?version=2`, p.ben)).status, 200);
  assert.equal((await call("PATCH", one(note._id), p.ana, { version: 2, body: "late" })).status, 404);
  assert.equal((await call("DELETE", `${one(note._id)}?version=2`, p.ana)).status, 404);
});

test("limits count characters, and the text stays exactly as typed", async () => {
  const p = await couple();
  const post = (body: object) => call("POST", "/api/study/notes", p.ana, body);
  assert.equal((await post({ title: "🌿".repeat(120), body: "🌿".repeat(20_000) })).status, 201);
  assert.equal((await post({ title: "🌿".repeat(121) })).status, 400);
  assert.equal((await post({ title: "x", body: "🌿".repeat(20_001) })).status, 400);
  assert.equal((await post({ title: "   " })).status, 400);
  const body = "  indented\n\n\ttab  \n";
  const note = await make(p.ana, { title: "  Spaces  ", body });
  assert.equal(note.title, "Spaces");
  assert.equal((await call("GET", one(note._id), p.ben)).body.data.note.body, body);
  assert.equal((await call("PATCH", one(note._id), p.ana, { title: "x" })).status, 400);
  assert.equal((await call("PATCH", one(note._id), p.ana, { version: 1 })).status, 400);
  assert.equal((await call("DELETE", one(note._id), p.ana)).status, 400);
});

test("pinned come first, then the latest change; the list carries only a preview", async () => {
  const p = await couple();
  const q = await couple();
  const first = await make(p.ana, { title: "first", body: "a".repeat(500) });
  await make(p.ana, { title: "pinned", pinned: true });
  await make(p.ben, { title: "latest", body: "c++ (draft)" });
  await make(q.ana, { title: "theirs c++" });
  const titles = async (query = "") => (await list(p.ben, query)).notes.map((n: any) => n.title);
  assert.deepEqual(await titles(), ["pinned", "latest", "first"]);
  await call("PATCH", one(first._id), p.ben, { version: 1, title: "first again" });
  const seen = await list(p.ana);
  assert.deepEqual(seen.notes.map((n: any) => n.title), ["pinned", "first again", "latest"]);
  assert.equal(seen.notes[1].preview.length, 140);
  assert.equal(seen.notes[1].body, undefined);
  assert.equal(seen.total, 3);
  assert.deepEqual(await titles("C++ ("), ["latest"]);
  assert.deepEqual(await titles(".*"), []);
  assert.deepEqual(await titles("aaaa"), ["first again"]);
  assert.equal((await list(p.ana, "nothing")).total, 3);
  assert.equal((await call("GET", "/api/study/notes?q=a&q=b", p.ana)).status, 400);
});

test("a new note sent again is made once, and changed text is told what was saved", async () => {
  const p = await couple();
  const requestId = "3f0c1c0e-6a55-4f0e-9d53-0d6c7a1f2b11";
  const send = (token: string, body: string) =>
    call("POST", "/api/study/notes", token, { title: "Once", body, requestId });
  const tries = await Promise.all([send(p.ana, "x"), send(p.ana, "x"), send(p.ana, "x")]);
  assert.deepEqual(tries.map((res) => res.status).sort(), [200, 200, 201]);
  assert.equal(new Set(tries.map((res) => res.body.data._id)).size, 1);
  const changed = await send(p.ana, "y");
  assert.deepEqual([changed.status, changed.body.note.body], [409, "x"]);
  const pinned = await call("POST", "/api/study/notes", p.ana, { title: "Once", body: "x", requestId, pinned: true });
  assert.equal(pinned.status, 409, "a different pin state is not the same note");
  // The partner's own request with the same id is a separate note.
  assert.equal((await send(p.ben, "x")).status, 201);
  assert.equal((await list(p.ana)).total, 2);
});
