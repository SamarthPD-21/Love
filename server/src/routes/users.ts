import { Router, Request, Response } from "express";
import { z } from "zod";
import { User } from "../models/User";
import { Relationship } from "../models/Relationship";
import { authMiddleware } from "../middleware/auth";
import { createNotification } from "../services/notify";
import { buildCacheKey, getCache, setCache, invalidateCacheKeys } from "../config/cache";

const router = Router();

// All user routes require authentication
router.use(authMiddleware);

// ── GET /me ─────────────────────────────────────────────────
router.get("/me", async (req: Request, res: Response) => {
  try {
    const cacheKey = buildCacheKey("user-me", req.userId!);
    const cachedData = await getCache<any>(cacheKey);

    if (cachedData) {
      res.json({ user: cachedData });
      return;
    }

    const user = await User.findById(req.userId)
      .select("-passwordHash")
      .populate("partnerId", "name email avatar createdAt")
      .populate("relationshipId");

    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    await setCache(cacheKey, user, 60);

    res.json({ user });
  } catch (error) {
    console.error("Get user error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PUT /me ─────────────────────────────────────────────────
router.put("/me", async (req: Request, res: Response) => {
  try {
    const updateSchema = z.object({
      name: z.string().min(1).max(100).optional(),
      avatar: z.string().url().optional(),
    });

    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0].message });
      return;
    }

    const updates: Record<string, string> = {};
    if (parsed.data.name) updates.name = parsed.data.name;
    if (parsed.data.avatar) updates.avatar = parsed.data.avatar;

    if (Object.keys(updates).length === 0) {
      res.status(400).json({ error: "No valid fields to update" });
      return;
    }

    const user = await User.findByIdAndUpdate(req.userId, updates, {
      new: true,
    }).select("-passwordHash");

    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    // Invalidate /me cache and partner's /partner cache
    const myCacheKey = buildCacheKey("user-me", req.userId!);
    const partnerCacheKey = user.partnerId ? buildCacheKey("user-partner", user.partnerId.toString()) : "";
    await invalidateCacheKeys(myCacheKey, partnerCacheKey);

    // Light-touch: only ping the partner when the avatar actually changed.
    if (parsed.data.avatar) {
      createNotification({
        actorId: user._id.toString(),
        type: "profile_updated",
        entityType: "User",
        entityId: user._id.toString(),
      });
    }

    res.json({ user });
  } catch (error) {
    console.error("Update user error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /partner ────────────────────────────────────────────
router.get("/partner", async (req: Request, res: Response) => {
  try {
    const cacheKey = buildCacheKey("user-partner", req.userId!);
    const cachedData = await getCache<any>(cacheKey);

    if (cachedData) {
      res.json({ partner: cachedData });
      return;
    }

    const user = await User.findById(req.userId);

    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    if (!user.partnerId) {
      res.status(404).json({ error: "No partner linked yet" });
      return;
    }

    const partner = await User.findById(user.partnerId).select(
      "-passwordHash"
    );

    if (!partner) {
      res.status(404).json({ error: "Partner not found" });
      return;
    }

    await setCache(cacheKey, partner, 60);

    res.json({ partner });
  } catch (error) {
    console.error("Get partner error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PUT /relationship ──────────────────────────────────────────
router.put("/relationship", async (req: Request, res: Response) => {
  try {
    const relationshipSchema = z.object({
      startDate: z.string().transform((val) => new Date(val)),
    });

    const parsed = relationshipSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0].message });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relationship = await Relationship.findByIdAndUpdate(
      user.relationshipId,
      { startDate: parsed.data.startDate },
      { new: true }
    );

    const relId = user.relationshipId.toString();
    await invalidateCacheKeys(buildCacheKey("stats", relId), buildCacheKey("user-me", req.userId!));

    res.json({ relationship });
  } catch (error) {
    console.error("Update relationship error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /hugs ──────────────────────────────────────────────────
router.get("/hugs", async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.json({
        success: true,
        myHugs: 0,
        partnerHugs: 0,
        noRelationship: true,
      });
      return;
    }

    const relId = user.relationshipId.toString();
    const myId = user._id.toString();
    const cacheKey = buildCacheKey("hugs", relId, myId);

    const cachedData = await getCache<any>(cacheKey);
    if (cachedData) {
      res.json({ success: true, ...cachedData });
      return;
    }

    const relationship = await Relationship.findById(user.relationshipId);
    if (!relationship) {
      res.json({
        success: true,
        myHugs: 0,
        partnerHugs: 0,
        noRelationship: true,
      });
      return;
    }

    const hugsMap = relationship.hugs || new Map();
    const partnerId = user.partnerId ? user.partnerId.toString() : null;

    const myHugs = hugsMap.get(myId) || 0;
    const partnerHugs = partnerId ? (hugsMap.get(partnerId) || 0) : 0;

    const responseData = { myHugs, partnerHugs };
    await setCache(cacheKey, responseData, 30);

    res.json({
      success: true,
      ...responseData,
    });
  } catch (error) {
    console.error("Get hugs error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /hugs ─────────────────────────────────────────────────
// Accepts optional body { count?: number, batchId?: uuid } to batch multiple hugs
// in a single request. Capped at 50 per call to prevent abuse. A batchId sent
// again adds nothing and returns the current totals.
router.post("/hugs", async (req: Request, res: Response) => {
  try {
    const rawCount = Math.trunc(Number(req.body?.count) || 1);
    const count = Math.max(1, Math.min(rawCount, 50)); // whole number, 1–50

    const batch = z.string().uuid().optional().safeParse(req.body?.batchId);
    if (!batch.success) {
      res.status(400).json({ error: "batchId must be a UUID" });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.json({
        success: true,
        myHugs: 0,
        partnerHugs: 0,
        noRelationship: true,
      });
      return;
    }

    const myId = user._id.toString();
    // Incremented in the database so hugs sent at the same moment all count, and
    // the batch is noted in the same step so a retry cannot slip in between.
    const batchKey = batch.data && `${myId}:${batch.data}`;
    const added = await Relationship.findOneAndUpdate(
      { _id: user.relationshipId, ...(batchKey ? { hugBatches: { $ne: batchKey } } : {}) },
      {
        $inc: { [`hugs.${myId}`]: count },
        ...(batchKey ? { $push: { hugBatches: { $each: [batchKey], $slice: -100 } } } : {}),
      },
      { new: true }
    );
    const relationship = added ?? (await Relationship.findById(user.relationshipId));
    if (!relationship) {
      res.json({
        success: true,
        myHugs: 0,
        partnerHugs: 0,
        noRelationship: true,
      });
      return;
    }

    const partnerId = user.partnerId ? user.partnerId.toString() : null;
    const partnerHugs = partnerId ? (relationship.hugs.get(partnerId) || 0) : 0;

    const relId = user.relationshipId.toString();
    const myCacheKey = buildCacheKey("hugs", relId, myId);
    const partnerCacheKey = partnerId ? buildCacheKey("hugs", relId, partnerId) : "";
    await invalidateCacheKeys(myCacheKey, partnerCacheKey);

    // Only one notification per batch to avoid spam
    if (added) createNotification({
      actorId: user._id.toString(),
      type: "hug_sent",
      entityType: "Relationship",
      entityId: relationship._id.toString(),
    });

    res.json({
      success: true,
      myHugs: relationship.hugs.get(myId) || 0,
      partnerHugs,
    });
  } catch (error) {
    console.error("Increment hugs error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
