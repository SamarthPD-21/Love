import { after, test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const PORT = 46379;
process.env.REDIS_URL = `redis://127.0.0.1:${PORT}`;

const sockets = new Set<net.Socket>();
/** Answers just enough for a client to connect and clear old copies, and never answers GET. */
const fake = net.createServer((socket) => {
  sockets.add(socket);
  socket.on("error", () => {});
  socket.on("data", (data) => {
    for (const command of data.toString().split(/(?=\*\d+\r\n)/)) {
      const name = command.split("\r\n")[2]?.toLowerCase();
      if (name === "info") socket.write("$30\r\nredis_version:7.0.0\r\nloading:0\r\n");
      else if (name === "scan") socket.write("*2\r\n$1\r\n0\r\n*0\r\n");
      else if (name !== "get") socket.write("+OK\r\n");
    }
  });
});
const listen = () => new Promise<void>((done) => fake.listen(PORT, "127.0.0.1", done));

after(async () => {
  const { redis } = await import("../src/config/redis");
  redis.disconnect();
  sockets.forEach((socket) => socket.destroy());
  fake.close();
});

test("the server starts without Redis, picks it up later, and is not held up by it", async () => {
  const { connectRedis, isRedisReady } = await import("../src/config/redis");
  const { getCache } = await import("../src/config/cache");

  const started = Date.now();
  await connectRedis();
  assert.ok(Date.now() - started < 2000);
  assert.equal(isRedisReady(), false);
  assert.equal(await getCache("home:x:1"), null);

  await listen();
  for (let i = 0; i < 80 && !isRedisReady(); i++) await delay(100);
  assert.equal(isRedisReady(), true);

  const asked = Date.now();
  assert.equal(await getCache("home:x:1"), null);
  assert.ok(Date.now() - asked < 3000);
});
