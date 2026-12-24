import { Router, Response } from "express";
import { authMiddleware } from "../middleware/auth";
import { OpenWhenLetter } from "../models/OpenWhenLetter";
import { attachRecording, keepRecording } from "../services/letters";
import { User } from "../models/User";
import { z } from "zod";
import { buildCacheKey, getCache, setCache, invalidateCachePattern, invalidateCacheKeys } from "../config/cache";

const router = Router();

// Authenticate all routes
router.use(authMiddleware);

const openWhenLetterSchema = z.object({
  category: z.string().min(1, "Category is required"),
  title: z.string().min(1, "Title is required"),
  content: z.string().min(1, "Content is required"),
  photos: z.array(z.string()).default([]),
  voiceNote: z.string().optional(),
  voiceDuration: z.number().optional(),
  videoUrl: z.string().optional(),
  songLink: z.string().optional(),
  gifUrl: z.string().optional(),
  customBackground: z.string().optional(),
});

async function invalidateOpenWhenCache(relId: string, id?: string) {
  await Promise.all([
    invalidateCachePattern(`home:open-when*:${relId}*`),
    invalidateCachePattern(`home:voice-notes:${relId}*`),
    id ? invalidateCacheKeys(buildCacheKey("open-when-item", relId, id)) : Promise.resolve(),
  ]);
}

/**
 * GET /api/open-when
 * Get all Open When letters.
 */
router.get("/", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const cacheKey = buildCacheKey("open-when", relId);
    const cachedData = await getCache<any>(cacheKey);

    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const letters = await OpenWhenLetter.find({ relationshipId: user.relationshipId })
      .populate("userId", "name avatar")
      .sort({ createdAt: -1 });

    await setCache(cacheKey, letters, 120);

    res.json({ success: true, data: letters });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/open-when/category/:category
 * Get letters in a specific category.
 */
router.get("/category/:category", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const cacheKey = buildCacheKey("open-when-cat", relId, req.params.category);
    const cachedData = await getCache<any>(cacheKey);

    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const letters = await OpenWhenLetter.find({
      relationshipId: user.relationshipId,
      category: req.params.category,
    })
      .populate("userId", "name avatar")
      .sort({ createdAt: -1 });

    await setCache(cacheKey, letters, 120);

    res.json({ success: true, data: letters });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/open-when/:id
 * Get single Open When letter details.
 */
router.get("/:id", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const cacheKey = buildCacheKey("open-when-item", relId, req.params.id);
    const cachedData = await getCache<any>(cacheKey);

    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const letter = await OpenWhenLetter.findOne({
      _id: req.params.id,
      relationshipId: user.relationshipId,
    }).populate("userId", "name avatar");

    if (!letter) {
      res.status(404).json({ error: "Letter not found" });
      return;
    }

    await setCache(cacheKey, letter, 120);

    res.json({ success: true, data: letter });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/open-when
 * Create an Open When letter.
 */
router.post("/", async (req: any, res: Response) => {
  try {
    const validation = openWhenLetterSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const letter = new OpenWhenLetter({
      ...validation.data,
      relationshipId: user.relationshipId,
      userId: user._id,
    });

    await letter.save();

    // If a voiceNote is attached, also save it as a standalone VoiceNote document
    if (validation.data.voiceNote) {
      await attachRecording(letter, validation.data.voiceNote, validation.data.voiceDuration || 0, "openWhenLetterId");
    }

    await invalidateOpenWhenCache(user.relationshipId.toString());

    res.status(201).json({ success: true, data: letter });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * PUT /api/open-when/:id
 * Update Open When letter.
 */
router.put("/:id", async (req: any, res: Response) => {
  try {
    const validation = openWhenLetterSchema.partial().safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const { voiceNote, voiceDuration } = validation.data;
    const own = { _id: req.params.id, relationshipId: user.relationshipId };
    const before = await OpenWhenLetter.findOne(own);
    // Either partner may replace the recording: the new one belongs to whoever did.
    const replaced = !!voiceNote && voiceNote !== before?.voiceNote;
    const letter = await OpenWhenLetter.findOneAndUpdate(
      own,
      { $set: { ...validation.data, ...(replaced && { voiceNoteBy: user._id }) } },
      { new: true }
    );

    if (!letter) {
      res.status(404).json({ error: "Letter not found" });
      return;
    }

    try {
      if (replaced) await keepRecording(letter, "openWhenLetterId", voiceDuration);
    } finally {
      await invalidateOpenWhenCache(user.relationshipId.toString(), req.params.id);
    }

    res.json({ success: true, data: letter });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * DELETE /api/open-when/:id
 * Delete Open When letter.
 */
router.delete("/:id", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const letter = await OpenWhenLetter.findOne({
      _id: req.params.id,
      relationshipId: user.relationshipId,
    });

    if (!letter) {
      res.status(404).json({ error: "Letter not found" });
      return;
    }

    // Its recording may have been replaced since the note was made. If this fails, the letter stays.
    await keepRecording(letter, "openWhenLetterId");
    await letter.deleteOne();

    await invalidateOpenWhenCache(user.relationshipId.toString(), req.params.id);

    res.json({ success: true, message: "Letter deleted successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
