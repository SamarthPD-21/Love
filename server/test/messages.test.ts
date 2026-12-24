import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { io, Socket } from "socket.io-client";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { initSockets } from "../src/sockets";
import { Message } from "../src/models/Message";
import { Notification } from "../src/models/Notification";
import { User } from "../src/models/User";

let base = "";
before(async () => {
  base = await start((server) => void initSockets(server));
  await Promise.all([Message.init(), User.init()]);
});
after(stop);

async function pair(tag: string) {
  const couple = await makeCouple(tag);
  return { ...couple, ana: tokenFor(couple.a._id), ben: tokenFor(couple.b._id) };
}
const send = (token: string, text: string, clientId: string = randomUUID()) =>
  call("POST", "/api/messages", token, { text, clientId });
const list = async (token: string, cursor?: string) =>
  (await call("GET", `/api/messages${cursor ? `?before=${cursor}` : ""}`, token)).body;
const unread = async (token: string) => (await call("GET", "/api/messages/unread", token)).body.count;

async function until(check: () => Promise<boolean> | boolean, what: string) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await delay(10);
  }
  assert.fail(`timed out waiting for ${what}`);
}

test("text is trimmed and must be 1 to 1000 characters", async () => {
  const p = await pair("text");
  assert.equal((await send(p.ana, "  hello  ")).body.data.text, "hello");
  assert.equal((await send(p.ana, "   ")).status, 400);
  assert.equal((await send(p.ana, "x".repeat(1001))).status, 400);
  assert.equal((await send(p.ana, "x".repeat(1000))).status, 201);
});

test("sending the same client id again adds nothing", async () => {
  const p = await pair("double");
  const id = randomUUID();
  const both = await Promise.all([send(p.ana, "once", id), send(p.ana, "once", id)]);
  assert.equal(both[0].body.data._id, both[1].body.data._id);
  assert.equal((await send(p.ana, "once", id)).status, 200);
  assert.equal(await Message.countDocuments({ relationshipId: p.relationship._id }), 1);
});

test("another couple sees none of it and cannot touch it", async () => {
  const p = await pair("mine");
  const other = await pair("theirs");
  const sent = (await send(p.ana, "private")).body.data;
  assert.deepEqual((await list(other.ana)).data, []);
  assert.equal(await unread(other.ben), 0);
  assert.equal((await call("POST", "/api/messages/seen", other.ben, { upTo: sent._id })).status, 404);
  assert.equal((await call("DELETE", `/api/messages/${sent._id}`, other.ana)).status, 404);
  assert.equal((await Message.findById(sent._id))!.seenAt, null);
});

test("someone without a partner gets a clear answer", async () => {
  const solo = await User.create({ name: "noor", email: "noor@chat.test", passwordHash: "x" });
  const token = tokenFor(solo._id);
  assert.deepEqual(await list(token), { success: true, linked: false, data: [], next: null });
  assert.equal(await unread(token), 0);
  const refused = await send(token, "anyone?");
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /partner/);
  assert.equal((await call("GET", "/api/messages")).status, 401);
});

test("pages of 30 keep a stable order when times are equal", async () => {
  const p = await pair("pages");
  const at = new Date();
  await Message.insertMany(
    Array.from({ length: 65 }, (_, i) => ({ relationshipId: p.relationship._id, senderId: p.a._id, text: `m${i}`, createdAt: at })),
  );
  const seen: string[] = [];
  const sizes: number[] = [];
  let cursor: string | undefined;
  do {
    const page = await list(p.ana, cursor);
    sizes.push(page.data.length);
    seen.push(...page.data.map((m: any) => m.text));
    cursor = page.next ?? undefined;
  } while (cursor);
  assert.deepEqual(sizes, [30, 30, 5]);
  assert.deepEqual(seen, Array.from({ length: 65 }, (_, i) => `m${64 - i}`));
  assert.equal((await call("GET", "/api/messages?before=nonsense", p.ana)).status, 400);
});

test("unread counts the partner's messages and seen goes up to the one named", async () => {
  const p = await pair("seen");
  const one = (await send(p.ana, "one")).body.data;
  await send(p.ana, "two");
  await send(p.ben, "mine");
  assert.equal(await unread(p.ben), 2);
  assert.equal(await unread(p.ana), 1);
  const marked = await call("POST", "/api/messages/seen", p.ben, { upTo: one._id });
  assert.equal(marked.body.count, 1);
  const [mine, two, first] = (await list(p.ana)).data;
  assert.ok(first.seenAt);
  assert.equal(two.seenAt, null);
  assert.equal(mine.seenAt, null);
});

test("only your own message can be deleted", async () => {
  const p = await pair("delete");
  const sent = (await send(p.ana, "oops")).body.data;
  assert.equal((await call("DELETE", `/api/messages/${sent._id}`, p.ben)).status, 404);
  assert.equal((await call("DELETE", "/api/messages/nope", p.ana)).status, 404);
  assert.equal((await call("DELETE", `/api/messages/${sent._id}`, p.ana)).status, 200);
  assert.deepEqual((await list(p.ben)).data, []);
});

test("live events reach only the two, and one merged notification unless the chat is open", async () => {
  const p = await pair("live");
  const other = await pair("live-other");
  const sockets: Socket[] = [];
  const connect = async (token: string) => {
    const socket = io(base, { auth: { token }, transports: ["websocket"], reconnection: false, forceNew: true });
    const events: string[] = [];
    socket.onAny((event) => events.push(event));
    sockets.push(socket);
    await new Promise<void>((done) => socket.once("connect", () => done()));
    return { socket, events };
  };
  try {
    const [ben, outsider] = [await connect(p.ben), await connect(other.ben)];
    const notes = () => Notification.find({ recipientUserId: p.b._id, type: "cheer_received" }).lean();

    const first = (await send(p.ana, "a")).body.data;
    await until(async () => (await notes()).length === 1, "a notification");
    await send(p.ana, "b");
    await until(async () => /\(x2\)$/.test((await notes())[0].title), "the merged notification");
    assert.equal((await notes()).length, 1);

    ben.socket.emit("chat_open", { open: true });
    await delay(100);
    const last = (await send(p.ana, "c")).body.data;
    await delay(200);
    assert.match((await notes())[0].title, /\(x2\)$/);

    await call("POST", "/api/messages/seen", p.ben, { upTo: last._id });
    await call("DELETE", `/api/messages/${first._id}`, p.ana);
    await until(() => ben.events.includes("chat_deleted"), "the delete");
    assert.equal(ben.events.filter((e) => e === "chat_new").length, 3);
    assert.ok(ben.events.includes("chat_seen"));
    assert.equal((await notes())[0].isRead, true);
    assert.deepEqual(outsider.events.filter((e) => e.startsWith("chat_") || e === "notification"), []);
  } finally {
    sockets.forEach((s) => s.disconnect());
  }
});

const bell = (userId: unknown) => Notification.countDocuments({ recipientUserId: userId, type: "cheer_received", isRead: false });

test("reading up to an older message keeps the bell for the newer one", async () => {
  const p = await pair("cursor");
  const one = (await send(p.ana, "one")).body.data;
  await delay(5);
  await send(p.ana, "two");
  await delay(200);
  await call("POST", "/api/messages/seen", p.ben, { upTo: one._id });
  assert.ok((await bell(p.b._id)) >= 1);
  const [two] = (await list(p.ben)).data;
  await call("POST", "/api/messages/seen", p.ben, { upTo: two._id });
  assert.equal(await bell(p.b._id), 0);
});

test("a notification written after its message was read does not show as unread", async (t) => {
  const p = await pair("late");
  let release = () => {};
  const gate = new Promise<void>((done) => (release = done));
  let waiting = false;
  const create = Notification.create.bind(Notification);
  t.mock.method(Notification, "create", (async (doc: any) => {
    waiting = true;
    await gate;
    return create(doc);
  }) as any);
  const sent = (await send(p.ana, "quick")).body.data;
  await until(() => waiting, "the notification to be on its way");
  await call("POST", "/api/messages/seen", p.ben, { upTo: sent._id });
  release();
  await delay(200);
  assert.equal(await bell(p.b._id), 0);
});

test("tidying a read message's notification leaves a newer one that joined it", async (t) => {
  const p = await pair("joined");
  let release = () => {};
  const gate = new Promise<void>((done) => (release = done));
  let waiting = false;
  const create = Notification.create.bind(Notification);
  t.mock.method(Notification, "create", (async (doc: any) => {
    waiting = true;
    await gate;
    return create(doc);
  }) as any);
  let tidied = false;
  const update = Notification.updateOne.bind(Notification);
  t.mock.method(Notification, "updateOne", ((filter: any, change: any) => {
    tidied = true;
    // A newer message's notification joins this one just before it is tidied away.
    return Notification.collection
      .updateOne({ recipientUserId: p.b._id }, { $set: { createdAt: new Date(Date.now() + 1000), title: "newer (x2)" } })
      .then(() => update(filter, change));
  }) as any);
  const sent = (await send(p.ana, "quick")).body.data;
  await until(() => waiting, "the notification to be on its way");
  await call("POST", "/api/messages/seen", p.ben, { upTo: sent._id });
  release();
  await until(() => tidied, "the tidying");
  await delay(200);
  assert.equal(await bell(p.b._id), 1);
});

test("deleting the last unread message quiets the bell", async () => {
  const p = await pair("unsent");
  const one = (await send(p.ana, "one")).body.data;
  const two = (await send(p.ana, "two")).body.data;
  await delay(200);
  await call("DELETE", `/api/messages/${one._id}`, p.ana);
  assert.ok((await bell(p.b._id)) >= 1);
  await call("DELETE", `/api/messages/${two._id}`, p.ana);
  assert.equal(await bell(p.b._id), 0);
});
