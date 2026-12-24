import { Router, Response } from "express";
import { authMiddleware } from "../middleware/auth";
import { VoiceNote } from "../models/VoiceNote";
import { User } from "../models/User";
import { Letter } from "../models/Letter";
import { OpenWhenLetter } from "../models/OpenWhenLetter";
import { audible } from "../services/letters";
import { isValidObjectId, Model } from "mongoose";
import { createNotification } from "../services/notify";
import { z } from "zod";
import { buildCacheKey, getCache, setCache, invalidateCachePattern, invalidateCacheKeys } from "../config/cache";

const router = Router();

// Authenticate all routes
router.use(authMiddleware);

const voiceNoteSchema = z.object({
  title: z.string().optional(),
  audioUrl: z.string().min(1, "Audio URL is required"),
  duration: z.number().min(1, "Duration must be positive"),
  category: z.string().min(1, "Category is required"),
  letterId: z.string().optional().nullable(),
  openWhenLetterId: z.string().optional().nullable(),
});

async function invalidateVoiceNotesCache(relId: string) {
  await Promise.all([
    invalidateCachePattern(`home:voice-notes:${relId}*`),
    invalidateCacheKeys(buildCacheKey("stats", relId)),
  ]);
}

/**
 * GET /api/voice-notes
 * Get all voice notes for the relationship, option to filter by category.
 */
router.get("/", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const { category } = req.query;
    // Kept per person: what a locked letter holds is for its author only.
    const cacheKey = buildCacheKey("voice-notes", relId, `${user._id}:${(category as string) || "all"}`);

    const cachedData = await getCache<any>(cacheKey);
    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const filter: any = { relationshipId: user.relationshipId };
    if (category) {
      filter.category = category;
    }

    const match = { relationshipId: user.relationshipId };
    const found = await VoiceNote.find(filter).sort({ createdAt: -1 });
    const voiceNotes = await VoiceNote.populate(await audible(user.relationshipId, found, user._id), [
      { path: "userId", select: "name avatar" },
      { path: "letterId", select: "title", match },
      { path: "openWhenLetterId", select: "title", match },
    ]);

    // Short, so a letter that reaches its date is not held back for long.
    await setCache(cacheKey, voiceNotes, 30);

    res.json({ success: true, data: voiceNotes });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/voice-notes
 * Save a new voice note.
 */
router.post("/", async (req: any, res: Response) => {
  try {
    const validation = voiceNoteSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const { letterId, openWhenLetterId } = validation.data;
    for (const [model, id] of [[Letter, letterId], [OpenWhenLetter, openWhenLetterId]] as [Model<any>, string?][]) {
      if (id && !(isValidObjectId(id) && (await model.exists({ _id: id, relationshipId: user.relationshipId })))) {
        res.status(404).json({ error: "Letter not found" });
        return;
      }
    }

    const voiceNote = new VoiceNote({
      ...validation.data,
      relationshipId: user.relationshipId,
      userId: user._id,
    });

    await voiceNote.save();

    await invalidateVoiceNotesCache(user.relationshipId.toString());

    createNotification({
      actorId: user._id.toString(),
      type: "voice_created",
      entityType: "VoiceNote",
      entityId: voiceNote._id.toString(),
    });

    res.status(201).json({ success: true, data: voiceNote });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * DELETE /api/voice-notes/:id
 * Delete voice note.
 */
router.delete("/:id", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const voiceNote = await VoiceNote.findOneAndDelete({
      _id: req.params.id,
      relationshipId: user.relationshipId,
    });

    if (!voiceNote) {
      res.status(404).json({ error: "Voice note not found" });
      return;
    }

    await invalidateVoiceNotesCache(user.relationshipId.toString());

    res.json({ success: true, message: "Voice note deleted successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
