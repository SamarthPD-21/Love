import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { io } from "socket.io-client";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { initSockets } from "../src/sockets";
import { User } from "../src/models/User";
import { Relationship } from "../src/models/Relationship";

type Mail = { textContent: string };
let mails: Mail[] = [];
let base = "";
const realFetch = globalThis.fetch;
const OLD = "old-password";

before(async () => {
  base = await start((server) => void initSockets(server));
  await Promise.all([User.init(), Relationship.init()]);
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.brevo.com/")) return realFetch(url, init);
    mails.push(JSON.parse(String(init?.body)));
    return new Response("{}", { status: 201 });
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await stop();
});
beforeEach(() => {
  mails = [];
  process.env.APP_URL = "https://love.example.test";
  process.env.MAIL_FROM = "Home <home@example.test>";
  process.env.BREVO_API_KEY = "test";
  process.env.NODE_ENV = "test";
});

const sha = (code: string) => crypto.createHash("sha256").update(code).digest("hex");
const reset = (email: string, code: string, newPassword = "brand-new") =>
  call("POST", "/api/auth/reset-password", undefined, { email, code, newPassword });
const forgot = (email: string) => call("POST", "/api/auth/forgot-password", undefined, { email });
const change = (token: string, newPassword: string) =>
  call("PUT", "/api/auth/password", token, { currentPassword: OLD, newPassword });
const linkToken = (mail: Mail) => new URL(mail.textContent.match(/https?:\S+/)![0]).searchParams.get("token")!;

async function coupleWithPassword(tag: string) {
  const couple = await makeCouple(tag);
  const passwordHash = await bcrypt.hash(OLD, 4);
  await User.updateOne({ _id: couple.a._id }, { passwordHash });
  return couple;
}

async function invite(tag: string) {
  const res = await call("POST", "/api/auth/invite", undefined, {
    name: "Cat",
    email: `cat-${tag}@example.test`,
    password: OLD,
  });
  return { code: res.body.inviteCode as string, userId: res.body.user._id as string, token: res.body.token as string };
}
const register = (inviteCode: string, email: string) =>
  call("POST", "/api/auth/register", undefined, { name: "Dan", email, password: OLD, inviteCode });

test("two registrations on one invitation make one account", async () => {
  const first = await invite("race");
  const results = await Promise.all([register(first.code, "d1@example.test"), register(first.code, "d2@example.test")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
  const lost = results.find((r) => r.status === 400)!;
  assert.equal(lost.body.error, "Invite code has already been used");
  assert.equal(await User.countDocuments({ email: { $in: ["d1@example.test", "d2@example.test"] } }), 1);
  const winner = results.find((r) => r.status === 201)!.body.user;
  const relationship = (await Relationship.findOne({ inviteCode: first.code }).lean())!;
  assert.equal(String(relationship.user2), winner._id);
  assert.equal(relationship.status, "active");
  assert.equal(winner.partnerId, first.userId);
  assert.equal(String((await User.findById(first.userId))!.partnerId), winner._id);
});

test("a registration that fails leaves the invitation free", async (t) => {
  t.mock.method(console, "error", () => {});
  const first = await invite("undo");
  const failing = t.mock.method(User, "create", async () => {
    throw new Error("disk full");
  });
  assert.equal((await register(first.code, "e1@example.test")).status, 500);
  failing.mock.restore();
  const relationship = (await Relationship.findOne({ inviteCode: first.code }).lean())!;
  assert.deepEqual([relationship.user2, relationship.status], [undefined, "pending"]);
  assert.equal((await register(first.code, "e1@example.test")).status, 201);
});

test("an account that only points at someone gets nothing of theirs", async () => {
  const { a, b, relationship } = await makeCouple("intruder");
  const intruder = await User.create({
    name: "eve",
    email: "eve@example.test",
    passwordHash: "x",
    partnerId: a._id,
    relationshipId: relationship._id,
  });
  await User.updateOne({ _id: a._id }, { partnerId: intruder._id });
  const token = tokenFor(intruder._id);

  assert.equal((await call("GET", "/api/study/today", token)).body.data.partner, null);
  assert.equal((await call("GET", "/api/study/practice", token)).body.data.partner, null);
  assert.equal((await call("POST", "/api/auth/partner-reset-code", token)).status, 400);
  assert.equal((await User.findById(a._id))!.resetCodeHash, undefined);

  const socket = io(base, { auth: { token }, transports: ["websocket"], reconnection: false, forceNew: true });
  const seen: string[] = [];
  socket.onAny((event) => seen.push(event));
  await new Promise<void>((done) => socket.on("connect", done));
  socket.emit("join_cinema", { relationshipId: String(relationship._id) });
  await new Promise((done) => setTimeout(done, 300));
  socket.disconnect();
  assert.deepEqual(seen, []);
  assert.ok(b);
});

test("a reset code used twice at once works once", async () => {
  const { a, b } = await makeCouple("twice");
  const { code } = (await call("POST", "/api/auth/partner-reset-code", tokenFor(b._id))).body;
  const results = await Promise.all([reset(a.email, code, "first-new"), reset(a.email, code, "second-new")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  const winner = results[0].status === 200 ? "first-new" : "second-new";
  const user = (await User.findById(a._id))!;
  assert.ok(await user.comparePassword(winner));
  assert.equal(user.tokenVersion, 1);
});

test("two password changes at once: one wins, the other is told", async () => {
  const { a } = await coupleWithPassword("both");
  // An account from before token versions existed.
  await User.collection.updateOne({ _id: a._id }, { $unset: { tokenVersion: "" } });
  const token = tokenFor(a._id);
  const results = await Promise.all([change(token, "first-new"), change(token, "second-new")]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.ok(results.find((r) => r.status === 409)!.body.error);
  const user = (await User.findById(a._id))!;
  assert.equal(user.tokenVersion, 1);
  assert.ok(await user.comparePassword(results[0].status === 200 ? "first-new" : "second-new"));
});

test("changing the password cancels every outstanding reset", async () => {
  const { a, b } = await coupleWithPassword("cancel");
  const { code } = (await call("POST", "/api/auth/partner-reset-code", tokenFor(b._id))).body;
  await forgot(a.email);
  assert.equal((await change(tokenFor(a._id), "first-new")).status, 200);
  assert.equal((await reset(a.email, code)).status, 400);
  assert.equal((await reset(a.email, linkToken(mails[0]))).status, 400);
  // A new link can be asked for straight away.
  await forgot(a.email);
  assert.equal(mails.length, 2);
});

test("the emailed link and the partner's code do not replace each other", async () => {
  const { a, b } = await makeCouple("separate");
  const issue = async () => (await call("POST", "/api/auth/partner-reset-code", tokenFor(b._id))).body.code as string;
  await issue();
  await forgot(a.email);
  const code = await issue();
  assert.equal((await reset(a.email, linkToken(mails[0]))).status, 200);
  assert.equal((await reset(a.email, code)).status, 400, "a reset also cancels the other");

  await forgot(a.email);
  const later = await issue();
  assert.equal((await reset(a.email, later)).status, 200);
});

test("a second link is not sent within five minutes, and the answer is the same", async () => {
  const { a } = await makeCouple("cooldown");
  const answers = await Promise.all([forgot(a.email), forgot(a.email)]);
  assert.deepEqual(answers[0], answers[1]);
  assert.equal(mails.length, 1);
  assert.deepEqual(await forgot(a.email), answers[0]);
  assert.equal(mails.length, 1);
  await User.updateOne({ _id: a._id }, { resetLinkExpires: new Date(Date.now() + 24 * 60_000) });
  await forgot(a.email);
  assert.equal(mails.length, 2);
});

test("wrong guesses sent at once are all counted, up to the limit", async () => {
  const { a } = await makeCouple("flood");
  await User.updateOne(
    { _id: a._id },
    { resetCodeHash: sha("ABCD2345"), resetCodeExpires: new Date(Date.now() + 60_000) },
  );
  await Promise.all(Array.from({ length: 4 }, () => reset(a.email, "WRONG234")));
  assert.equal((await User.findById(a._id))!.resetCodeAttempts, 4);
  await Promise.all(Array.from({ length: 4 }, () => reset(a.email, "WRONG234")));
  assert.equal((await User.findById(a._id))!.resetCodeAttempts, 5);
  assert.equal((await reset(a.email, "ABCD2345")).status, 400);
});

test("in production, links need an https APP_URL", async (t) => {
  t.mock.method(console, "error", () => {});
  const { a } = await makeCouple("prod");
  const origin = process.env.CLIENT_ORIGIN;
  process.env.NODE_ENV = "production";
  process.env.CLIENT_ORIGIN = "https://staging.example.test";
  try {
    for (const url of [undefined, "http://love.example.test", "love.example.test"]) {
      if (url === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = url;
      assert.equal((await forgot(a.email)).status, 503, String(url));
    }
    assert.equal(mails.length, 0);
    process.env.APP_URL = "https://love.example.test";
    assert.equal((await forgot(a.email)).status, 200);
    assert.equal(mails.length, 1);
    process.env.NODE_ENV = "development";
    delete process.env.APP_URL;
    process.env.CLIENT_ORIGIN = "http://localhost:3000";
    await User.updateOne({ _id: a._id }, { $unset: { resetLinkExpires: "" } });
    assert.equal((await forgot(a.email)).status, 200);
    assert.equal(mails.length, 2);
  } finally {
    process.env.NODE_ENV = "test";
    if (origin === undefined) delete process.env.CLIENT_ORIGIN;
    else process.env.CLIENT_ORIGIN = origin;
  }
});
