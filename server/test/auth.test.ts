import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { io, Socket } from "socket.io-client";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { initSockets } from "../src/sockets";
import { User } from "../src/models/User";

let base = "";
before(async () => {
  base = await start((server) => void initSockets(server));
});
after(stop);

const OLD = "old-password";
const NEW = "new-password";

async function coupleWithPassword(tag: string) {
  const couple = await makeCouple(tag);
  couple.a.passwordHash = await bcrypt.hash(OLD, 4);
  await couple.a.save();
  return couple;
}

const open = (token: string): Socket =>
  io(base, { auth: { token }, transports: ["websocket"], reconnection: false, forceNew: true });

/** Resolves "connected" or the handshake error message. */
const handshake = (socket: Socket) =>
  new Promise<string>((done) => {
    socket.once("connect", () => done("connected"));
    socket.once("connect_error", (err) => done(err.message));
  });

const me = (token: string) => call("GET", "/api/users/me", token);

test("changing the password signs out other devices and keeps this one", async () => {
  const { a } = await coupleWithPassword("change");
  const here = tokenFor(a._id);
  const elsewhere = tokenFor(a._id);
  const socket = open(elsewhere);
  assert.equal(await handshake(socket), "connected");
  const dropped = new Promise<string>((done) => socket.once("disconnect", done));

  const res = await call("PUT", "/api/auth/password", here, { currentPassword: OLD, newPassword: NEW });

  assert.equal(res.status, 200);
  assert.equal(res.body.message, "Password updated");
  assert.equal(await dropped, "io server disconnect");
  assert.equal((await me(elsewhere)).status, 401);
  assert.equal((await me(res.body.token)).status, 200);

  const stale = open(elsewhere);
  assert.equal(await handshake(stale), "Invalid or expired token");
  const fresh = open(res.body.token);
  assert.equal(await handshake(fresh), "connected");
  stale.disconnect();
  fresh.disconnect();

  const login = await call("POST", "/api/auth/login", undefined, { email: a.email, password: NEW });
  assert.equal((await me(login.body.token)).status, 200);
});

test("a failed password change signs nobody out", async () => {
  const { a } = await coupleWithPassword("wrong");
  const token = tokenFor(a._id);
  const res = await call("PUT", "/api/auth/password", token, { currentPassword: "nope", newPassword: NEW });
  assert.equal(res.status, 401);
  assert.equal((await me(token)).status, 200);
});

test("resetting a forgotten password signs out earlier sessions", async () => {
  const { a } = await coupleWithPassword("reset");
  const before = tokenFor(a._id);
  await User.updateOne(
    { _id: a._id },
    {
      resetCodeHash: crypto.createHash("sha256").update("ABCD2345").digest("hex"),
      resetCodeExpires: new Date(Date.now() + 60_000),
    }
  );
  const socket = open(before);
  assert.equal(await handshake(socket), "connected");
  const dropped = new Promise<string>((done) => socket.once("disconnect", done));

  const res = await call("POST", "/api/auth/reset-password", undefined, {
    email: a.email,
    code: "ABCD2345",
    newPassword: NEW,
  });

  assert.equal(res.status, 200);
  assert.equal(await dropped, "io server disconnect");
  assert.equal((await me(before)).status, 401);
  assert.equal((await me(res.body.token)).status, 200);
});

test("tokens and accounts from before versioning keep working", async () => {
  const { a } = await coupleWithPassword("legacy");
  await User.collection.updateOne({ _id: a._id }, { $unset: { tokenVersion: "" } });
  const legacy = tokenFor(a._id);

  assert.equal((await me(legacy)).status, 200);
  const socket = open(legacy);
  assert.equal(await handshake(socket), "connected");
  socket.disconnect();

  const res = await call("PUT", "/api/auth/password", legacy, { currentPassword: OLD, newPassword: NEW });
  assert.equal(res.status, 200);
  assert.equal((await me(legacy)).status, 401);
  assert.equal((await me(res.body.token)).status, 200);
});

test("the token version is never sent to clients", async () => {
  const { a, b } = await coupleWithPassword("private");
  const token = tokenFor(a._id);
  const responses = [
    await call("POST", "/api/auth/login", undefined, { email: a.email, password: OLD }),
    await call("GET", "/api/auth/me", token),
    await me(token),
    await call("GET", "/api/users/partner", token),
    await me(tokenFor(b._id)),
  ];
  for (const res of responses) {
    assert.equal(res.status, 200);
    assert.ok(!JSON.stringify(res.body).includes("tokenVersion"));
  }
});

test("new accounts receive a token that works", async () => {
  const invite = await call("POST", "/api/auth/invite", undefined, {
    name: "Cat",
    email: "cat@example.test",
    password: OLD,
  });
  const register = await call("POST", "/api/auth/register", undefined, {
    name: "Dan",
    email: "dan@example.test",
    password: OLD,
    inviteCode: invite.body.inviteCode,
  });
  for (const res of [invite, register]) {
    assert.equal(res.status, 201);
    assert.equal((jwt.decode(res.body.token) as { tokenVersion: number }).tokenVersion, 0);
    assert.equal((await me(res.body.token)).status, 200);
  }
});

test("a deleted account is signed out", async () => {
  const { a } = await makeCouple("gone");
  const token = tokenFor(a._id);
  await User.deleteOne({ _id: a._id });

  assert.equal((await me(token)).status, 401);
  const socket = open(token);
  assert.equal(await handshake(socket), "Invalid or expired token");
  socket.disconnect();
});

test("a database failure is not reported as a bad session", async (t) => {
  const { a } = await makeCouple("outage");
  t.mock.method(console, "error", () => {});
  t.mock.method(User, "findById", () => {
    throw new Error("database unavailable");
  });
  assert.equal((await me(tokenFor(a._id))).status, 503);
});
