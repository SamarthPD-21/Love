import dotenv from "dotenv";
dotenv.config();

import Redis from "ioredis";

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

export const redis = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  retryStrategy(times) {
    if (times > 10) {
      return null;
    }
    return Math.min(times * 300, 3000);
  },
});

let isLoggedReady = false;

redis.on("ready", () => {
  if (!isLoggedReady) {
    console.log("✅ Redis connected successfully");
    isLoggedReady = true;
  }
});

redis.on("error", (err) => {
  if (redis.status === "reconnecting" || !err.message) return;
  console.warn("⚠️ Redis warning:", err.message);
});

export async function connectRedis(): Promise<void> {
  if (redis.status === "ready") {
    if (!isLoggedReady) {
      console.log("✅ Redis connected successfully");
      isLoggedReady = true;
    }
    return;
  }

  try {
    await new Promise<void>((resolve) => {
      if (redis.status === "ready") {
        if (!isLoggedReady) {
          console.log("✅ Redis connected successfully");
          isLoggedReady = true;
        }
        return resolve();
      }

      const timer = setTimeout(() => {
        cleanup();
        resolve();
      }, 4000);

      const onReady = () => {
        cleanup();
        resolve();
      };

      const onError = () => {
        cleanup();
        resolve();
      };

      function cleanup() {
        redis.removeListener("ready", onReady);
        redis.removeListener("error", onError);
        clearTimeout(timer);
      }

      redis.once("ready", onReady);
      redis.once("error", onError);
    });
  } catch (err: any) {
    console.warn("⚠️ Redis connection wait timed out. Backend running with cache fallback (direct DB):", err?.message || err);
  }
}

export function isRedisReady(): boolean {
  return redis.status === "ready";
}
