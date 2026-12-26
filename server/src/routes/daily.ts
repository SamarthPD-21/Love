import { Router, Response } from "express";
import { accountOf, authMiddleware } from "../middleware/auth";
import { DailyMessage } from "../models/DailyMessage";
import { Memory } from "../models/Memory";
import { Letter } from "../models/Letter";
import { VoiceNote } from "../models/VoiceNote";
import { audible } from "../services/letters";
import { z } from "zod";
import { buildCacheKey, getCache, setCache, invalidateCachePattern } from "../config/cache";

const router = Router();

// Authenticate all routes
router.use(authMiddleware);

const dailyMessageSchema = z.object({
  message: z.string().min(1, "Message content is required"),
  scheduledDate: z.string().transform((val) => {
    const d = new Date(val);
    d.setHours(0, 0, 0, 0); // standardize date key
    return d;
  }),
});

/**
 * GET /api/daily/message
 * Get today's message.
 */
router.get("/message", async (req: any, res: Response) => {
  try {
    const user = accountOf(req);
    if (!user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dateKey = today.toISOString().split("T")[0];
    const cacheKey = buildCacheKey("daily-msg", relId, dateKey);

    const cachedData = await getCache<any>(cacheKey);
    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const message = await DailyMessage.findOne({
      relationshipId: user.relationshipId,
      scheduledDate: today,
    }).populate("userId", "name avatar");

    if (!message) {
      const fallback = {
        message: "You're the best part of every single day. Never forget that. ❤️",
        isFallback: true,
      };
      void setCache(cacheKey, fallback, 60);
      res.json({
        success: true,
        data: fallback,
      });
      return;
    }

    void setCache(cacheKey, message, 60);
    res.json({ success: true, data: message });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/daily/message
 * Schedule/set daily message.
 */
router.post("/message", async (req: any, res: Response) => {
  try {
    const validation = dailyMessageSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const user = accountOf(req);
    if (!user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    // Upsert the message for that date (only one message per day per relationship)
    const { message, scheduledDate } = validation.data;

    const msg = await DailyMessage.findOneAndUpdate(
      { relationshipId: user.relationshipId, scheduledDate },
      {
        message,
        userId: user._id,
        scheduledDate,
      },
      { upsert: true, new: true }
    );

    await invalidateCachePattern(`home:daily*`);

    res.status(201).json({ success: true, data: msg });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Everything a daily surprise may be picked from
async function surprisePoolOf(relationshipId: any) {
  const [memories, letters, voiceNotes] = await Promise.all([
    Memory.find({ relationshipId }).select("title photos story date"),
    Letter.find({ relationshipId, isUnlocked: true }).select("title content"),
    // Shared by both, so only what either may hear goes in.
    VoiceNote.find({ relationshipId })
      .select("title category audioUrl duration letterId userId")
      .then((notes) => audible(relationshipId, notes)),
  ]);

  const surprisePool: any[] = [];

  memories.forEach((m) => {
    surprisePool.push({
      type: "memory",
      title: `Memory of the Day: ${m.title}`,
      detail: m.story || "A beautiful memory you shared.",
      media: m.photos?.[0] || "",
      link: `/scrapbook/${m._id}`,
    });
  });

  letters.forEach((l) => {
    surprisePool.push({
      type: "letter",
      title: `A Hidden Letter: ${l.title}`,
      detail: l.content.slice(0, 100) + "...",
      link: `/letters/${l._id}`,
    });
  });

  voiceNotes.forEach((vn) => {
    surprisePool.push({
      type: "voice",
      title: `Voice Whisper: ${vn.title || vn.category}`,
      detail: `A voice note recorded for you (${Math.round(vn.duration)}s).`,
      media: vn.audioUrl,
      link: `/letters?tab=voice-notes`,
    });
  });

  return surprisePool;
}

/** A stable pick based on day of year */
function surpriseForDay(surprisePool: any[], dayOffset: number) {
  if (surprisePool.length === 0) {
    return {
      type: "quote",
      title: "Today's Quote",
      detail: "Home is wherever I am with you.",
      link: "/",
    };
  }

  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const diff = now.getTime() - start.getTime();
  const oneDay = 1000 * 60 * 60 * 24;
  const dayOfYear = Math.floor(diff / oneDay) + dayOffset;

  const idx = ((dayOfYear % surprisePool.length) + surprisePool.length) % surprisePool.length;
  return surprisePool[idx];
}

/**
 * GET /api/daily
 * Get today's summary (both message and surprise).
 */
router.get("/", async (req: any, res: Response) => {
  try {
    const user = accountOf(req);
    if (!user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dateKey = today.toISOString().split("T")[0];
    const cacheKey = buildCacheKey("daily-summary", relId, dateKey);

    const cachedData = await getCache<any>(cacheKey);
    if (cachedData) {
      res.json({ success: true, ...cachedData });
      return;
    }

    const [messageDoc, pool] = await Promise.all([
      DailyMessage.findOne({ relationshipId: user.relationshipId, scheduledDate: today }),
      surprisePoolOf(user.relationshipId),
    ]);
    const message = messageDoc?.message || "You're the best part of every single day. Never forget that. ❤️";

    const surprise = surpriseForDay(pool, 0);

    const summaryData = { message, surprise };
    void setCache(cacheKey, summaryData, 60);

    res.json({ success: true, ...summaryData });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/daily/history
 * Get past surprises history list.
 */
router.get("/history", async (req: any, res: Response) => {
  try {
    const user = accountOf(req);
    if (!user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dateKey = today.toISOString().split("T")[0];
    const cacheKey = buildCacheKey("daily-history", relId, dateKey);

    const cachedData = await getCache<any>(cacheKey);
    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const historyList: any[] = [];
    const pool = await surprisePoolOf(user.relationshipId);
    for (let i = 1; i <= 7; i++) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const surprise = surpriseForDay(pool, -i);
      historyList.push({
        day: date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }),
        title: surprise.title,
        detail: surprise.detail,
      });
    }

    void setCache(cacheKey, historyList, 60);

    res.json({ success: true, data: historyList });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/daily/surprise
 * Get today's daily surprise. Rotates daily based on day of year.
 */
router.get("/surprise", async (req: any, res: Response) => {
  try {
    const user = accountOf(req);
    if (!user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dateKey = today.toISOString().split("T")[0];
    const cacheKey = buildCacheKey("daily-surprise", relId, dateKey);

    const cachedData = await getCache<any>(cacheKey);
    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const surprise = surpriseForDay(await surprisePoolOf(user.relationshipId), 0);
    void setCache(cacheKey, surprise, 60);

    res.json({ success: true, data: surprise });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
