import { existsSync } from "fs";
import http from "http";
import type { AddressInfo } from "net";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

process.env.JWT_SECRET = "test-secret-that-is-long-enough-for-tests";
process.env.NODE_ENV = "test";
// Use an installed MongoDB when there is one; otherwise the package downloads its own.
if (!process.env.MONGOMS_SYSTEM_BINARY && existsSync("/usr/bin/mongod")) {
  process.env.MONGOMS_SYSTEM_BINARY = "/usr/bin/mongod";
  process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK = "false";
}

let mongo: MongoMemoryServer;
let server: http.Server;
let base = "";

/** Starts a throwaway database and the real app. Call in `before`. */
export async function start(attach?: (server: http.Server) => void): Promise<string> {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const { app } = await import("../src/app");
  server = http.createServer(app);
  attach?.(server);
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return base;
}

export async function stop(): Promise<void> {
  server?.closeAllConnections();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  await mongoose.disconnect();
  await mongo?.stop();
}

/** Two linked users. */
export async function makeCouple(tag: string) {
  const { User } = await import("../src/models/User");
  const { Relationship } = await import("../src/models/Relationship");
  const make = (name: string) => User.create({ name, email: `${name}-${tag}@example.test`, passwordHash: "x" });
  const [a, b] = [await make("ana"), await make("ben")];
  const relationship = await Relationship.create({ user1: a._id, user2: b._id, inviteCode: tag, status: "active" });
  for (const [me, other] of [[a, b], [b, a]] as const) {
    me.partnerId = other._id;
    me.relationshipId = relationship._id;
    await me.save();
  }
  return { a, b, relationship };
}

export const tokenFor = (userId: unknown, extra: object = {}): string =>
  jwt.sign({ userId: String(userId), ...extra }, process.env.JWT_SECRET!, { expiresIn: "1h" });

export async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}
