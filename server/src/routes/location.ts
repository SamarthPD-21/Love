import { Router, Response } from "express";
import { authMiddleware } from "../middleware/auth";
import { User } from "../models/User";
import { z } from "zod";
import { linkedPartner } from "../services/couple";
import { buildCacheKey, invalidateCacheKeys } from "../config/cache";

const router = Router();
router.use(authMiddleware);

const locationSchema = z.object({
  lat: z.number(),
  lng: z.number(),
});

const sharingSchema = z.object({ enabled: z.boolean() });

// PUT /api/location/sharing
router.put("/sharing", async (req: any, res: Response) => {
  try {
    const validation = sharingSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const { enabled } = validation.data;
    // Either way the old position goes: a new one is sent only while sharing is on.
    await User.updateOne({ _id: req.userId }, { $set: { locationSharing: enabled }, $unset: { lastLocation: 1 } });
    await invalidateCacheKeys(buildCacheKey("user-me", req.userId));

    res.json({ success: true, sharing: enabled });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/location
router.put("/", async (req: any, res: Response) => {
  try {
    const validation = locationSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const { lat, lng } = validation.data;
    // The filter makes the check and the write one step, so a switch-off cannot be overtaken
    const { matchedCount } = await User.updateOne(
      { _id: req.userId, locationSharing: true },
      { $set: { lastLocation: { lat, lng, updatedAt: new Date() } } }
    );

    res.json({ success: true, stored: matchedCount === 1 });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/location/partner
router.get("/partner", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const partner = await linkedPartner(user);
    const partnerSharing = partner?.locationSharing === true;
    const last = partner?.lastLocation;

    res.json({
      success: true,
      sharing: user.locationSharing === true,
      noPartner: !partner,
      partnerName: partner?.name ?? null,
      partnerSharing,
      partnerLocation: partnerSharing && last?.lat != null ? last : null,
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
