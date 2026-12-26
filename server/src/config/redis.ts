import dotenv from "dotenv";
dotenv.config();

import Redis from "ioredis";
import { isProduction } from "./env";

/** Redis only keeps copies of what was read; everything is stored in MongoDB. Without it, reads go there. */
const redisUrl = process.env.REDIS_URL || (isProduction ? "" : "redis://localhost:6379");

export const redis = new Redis(redisUrl || "redis://localhost:6379", {
  lazyConnect: true,
  // A command must not hold up a page while Redis is away.
  maxRetriesPerRequest: 1,
  commandTimeout: 2_000,
  // Keep trying: a free Redis can be away for a while and come back.
  retryStrategy: (times) => Math.min(times * 300, 30_000),
});

let reported = "";
function report(state: string, detail = "") {
  if (state === reported) return;
  reported = state;
  if (state === "on") console.log("✅ Redis connected successfully");
  else console.warn(`⚠️ Redis is unavailable, reading from the database instead. ${detail}`);
}

redis.on("ready", () => report("on"));
redis.on("error", (err) => report("off", err.message));

/** Starts connecting, and waits a little so the first pages can already use it. */
export async function connectRedis(): Promise<void> {
  if (!redisUrl) return report("off", "REDIS_URL is not set.");
  redis.connect().catch(() => {}); // reported above, and retried
  for (let i = 0; i < 40 && !isRedisReady() && reported !== "off"; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export function isRedisReady(): boolean {
  return redis.status === "ready";
}
