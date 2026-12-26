import { after, before, test } from "node:test";
import { Readable } from "node:stream";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { Memory } from "../src/models/Memory";
import { Message } from "../src/models/Message";
import { Movie } from "../src/models/Movie";
import { Song } from "../src/models/Song";
import { User } from "../src/models/User";
import { redis } from "../src/config/redis";

before(() => start());
after(async () => {
  await delay(300);
  await stop();
});

test("one partner is never sent the other's cached films or songs", async (t) => {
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

  const { a, b } = await makeCouple("viewer");
  const [ana, ben] = [tokenFor(a._id), tokenFor(b._id)];
  // Kept from before the two were linked, so only its owner lists it.
  const own = { relationshipId: a._id, userId: a._id };
  const movie = await Movie.create({ title: "only ana's film", ...own });
  await Song.create({ title: "only ana's song", artist: "x", url: "https://example.test/x", ...own });

  for (const path of ["/api/movies", "/api/songs", `/api/movies/${movie._id}`]) {
    assert.match(JSON.stringify((await call("GET", path, ana)).body), /only ana's/);
    assert.doesNotMatch(JSON.stringify((await call("GET", path, ben)).body), /only ana's/);
  }

  // A change by one clears what was kept for both.
  // Made directly: adding one through the API goes looking for a link to it.
  const shared = String((await Movie.create({ title: "both", relationshipId: (await User.findById(a._id))!.relationshipId, userId: a._id }))._id);
  for (const token of [ana, ben]) assert.match(JSON.stringify((await call("GET", `/api/movies/${shared}`, token)).body), /both/);
  await call("DELETE", `/api/movies/${shared}`, ben);
  assert.equal((await call("GET", `/api/movies/${shared}`, ana)).status, 404);
});

test("once the link no longer holds, nothing of the former partner is read", async () => {
  const { a, b, relationship } = await makeCouple("unlinked");
  const ana = tokenFor(a._id);
  await Message.create({ relationshipId: relationship._id, senderId: b._id, text: "private words" });
  assert.equal((await call("GET", "/api/messages/unread", ana)).body.count, 1);
  assert.match(JSON.stringify((await call("GET", "/api/messages", ana)).body), /private words/);

  await User.updateOne({ _id: b._id }, { $unset: { partnerId: 1 } });
  const chat = (await call("GET", "/api/messages", ana)).body;
  assert.equal(chat.linked, false);
  assert.deepEqual(chat.data, []);
  assert.equal((await call("GET", "/api/messages/unread", ana)).body.count, 0);
  assert.equal((await call("GET", "/api/study/today", ana)).body.data.partner, null);
});

test("albums carry their own memory counts", async () => {
  const { a, relationship } = await makeCouple("counts");
  const ana = tokenFor(a._id);
  const album = async (name: string) => (await call("POST", "/api/albums", ana, { name })).body.data._id as string;
  const [full, empty] = [await album("full"), await album("empty")];
  for (const title of ["one", "two"]) {
    await Memory.create({ title, date: new Date(), albumId: full, relationshipId: relationship._id, userId: a._id });
  }
  const list = (await call("GET", "/api/albums", ana)).body.data;
  const count = (id: string) => list.find((item: any) => item._id === id).memoryCount;
  assert.deepEqual([count(full), count(empty)], [2, 0]);
  assert.equal((await call("GET", `/api/albums/${full}`, ana)).body.data.memoryCount, 2);
});
