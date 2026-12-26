import { redis, isRedisReady } from "./redis";

const DEFAULT_TTL = 120; // 2 minutes default

// Changes made while Redis was away could not clear their copies, so start clean.
redis.on("ready", () => void invalidateCachePattern("home:*"));

/**
 * Helper to build standard key names
 * Format: home:{resource}:{id}[:extra]
 */
export function buildCacheKey(resource: string, scopeId: string, subkey?: string): string {
  return subkey ? `home:${resource}:${scopeId}:${subkey}` : `home:${resource}:${scopeId}`;
}

/**
 * Fetch cached JSON value from Redis
 */
export async function getCache<T>(key: string): Promise<T | null> {
  if (!isRedisReady()) return null;
  try {
    const cachedData = await redis.get(key);
    if (!cachedData) return null;
    return JSON.parse(cachedData) as T;
  } catch (err: any) {
    console.warn(`[Cache GET Error] key=${key}:`, err.message);
    return null;
  }
}

/**
 * Store value as JSON in Redis with specified TTL in seconds
 */
export async function setCache(key: string, data: any, ttlSeconds: number = DEFAULT_TTL): Promise<void> {
  if (!isRedisReady()) return;
  try {
    const serialized = JSON.stringify(data);
    await redis.set(key, serialized, "EX", ttlSeconds);
  } catch (err: any) {
    console.warn(`[Cache SET Error] key=${key}:`, err.message);
  }
}

/**
 * Delete specific keys from Redis
 */
export async function invalidateCacheKeys(...keys: string[]): Promise<void> {
  if (!isRedisReady() || keys.length === 0) return;
  try {
    const filteredKeys = keys.filter(Boolean);
    if (filteredKeys.length > 0) {
      await redis.del(...filteredKeys);
    }
  } catch (err: any) {
    console.warn(`[Cache DEL Error] keys=${keys.join(",")}:`, err.message);
  }
}

/**
 * Invalidate all keys matching a pattern (e.g., "home:memories:relId*")
 */
export async function invalidateCachePattern(pattern: string): Promise<void> {
  if (!isRedisReady()) return;
  try {
    const stream = redis.scanStream({
      match: pattern,
      count: 100,
    });

    const keysToDelete: string[] = [];

    await new Promise<void>((resolve, reject) => {
      stream.on("data", (resultKeys: string[]) => {
        for (const key of resultKeys) {
          keysToDelete.push(key);
        }
      });
      stream.on("end", () => resolve());
      stream.on("error", (err) => reject(err));
    });

    if (keysToDelete.length > 0) {
      await redis.del(...keysToDelete);
    }
  } catch (err: any) {
    console.warn(`[Cache SCAN/DEL Error] pattern=${pattern}:`, err.message);
  }
}
