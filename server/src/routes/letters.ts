import { Router, Response } from "express";
import { authMiddleware } from "../middleware/auth";
import { Letter } from "../models/Letter";
import { VoiceNote } from "../models/VoiceNote";
import { User } from "../models/User";
import { createNotification } from "../services/notify";
import { isOpen, RECORDING_TITLE, sealLocked } from "../services/letters";
import { z } from "zod";
import { buildCacheKey, getCache, setCache, invalidateCachePattern, invalidateCacheKeys } from "../config/cache";

const router = Router();

// Authenticate all routes
router.use(authMiddleware);

const letterCreateSchema = z.object({
  title: z.string().min(1, "Title is required"),
  content: z.string().min(1, "Content is required"),
  photos: z.array(z.string()).default([]),
  voiceNote: z.string().optional(),
  voiceDuration: z.number().optional(),
  songLink: z.string().optional(),
  unlockType: z.enum(["date", "event", "manual"]).default("manual"),
  unlockDate: z.string().optional().nullable().transform((val) => val ? new Date(val) : undefined)
    .refine((date) => !date || !Number.isNaN(date.getTime()), "Unlock date is not a valid date"),
  unlockEvent: z.string().optional(),
});

async function invalidateLettersCache(relId: string, letterId?: string) {
  await Promise.all([
    invalidateCachePattern(`home:letters:${relId}*`),
    invalidateCachePattern(`home:voice-notes:${relId}*`),
    invalidateCachePattern(`home:daily*:${relId}*`),
    invalidateCacheKeys(buildCacheKey("stats", relId)),
    letterId ? invalidateCacheKeys(buildCacheKey("letter", relId, letterId)) : Promise.resolve(),
  ]);
}

/** The recordings made for a letter by these routes, as opposed to notes linked to it by hand. */
const recordingsOf = (letter: any) => ({
  letterId: letter._id,
  relationshipId: letter.relationshipId,
  userId: letter.userId,
  title: { $regex: `^${RECORDING_TITLE}` },
});

/** The standalone voice note kept for a letter's recording. */
function attachRecording(letter: any, audioUrl: string, duration: number) {
  return VoiceNote.create({
    title: `${RECORDING_TITLE}${letter.title}"`,
    audioUrl,
    duration,
    category: "Love", // default category for letters
    relationshipId: letter.relationshipId,
    userId: letter.userId,
    letterId: letter._id,
  });
}

/** Opens a letter only while it is still scheduled as it was read; null when it no longer is. */
function openAsRead(letter: any) {
  return Letter.findOneAndUpdate(
    { _id: letter._id, unlockType: letter.unlockType, unlockDate: letter.unlockDate ?? null },
    { $set: { isUnlocked: true } },
    { new: true }
  );
}

// Helper function to check and update letter unlock status
async function processLetterUnlock(letter: any) {
  if (letter.isUnlocked || !isOpen(letter)) return letter;

  if (await openAsRead(letter)) {
    letter.isUnlocked = true;
    return letter;
  }
  // Changed since it was read: show it as it is now.
  return (await Letter.findById(letter._id).populate("userId", "name avatar")) ?? letter;
}

/**
 * GET /api/letters
 * Get all letters.
 */
router.get("/", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const cacheKey = buildCacheKey("letters", relId);
    const cachedData = await getCache<any>(cacheKey);

    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const letters = await Letter.find({ relationshipId: user.relationshipId })
      .populate("userId", "name avatar")
      .sort({ createdAt: -1 });

    // Process unlocks for date-based letters
    const processedLetters = await Promise.all(
      letters.map(async (letter) => sealLocked(await processLetterUnlock(letter)))
    );

    // Short TTL (30s) due to time-sensitive unlock date logic
    await setCache(cacheKey, processedLetters, 30);

    res.json({ success: true, data: processedLetters });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/letters/:id
 * Get single letter details.
 */
router.get("/:id", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const relId = user.relationshipId.toString();
    const cacheKey = buildCacheKey("letter", relId, req.params.id);
    const cachedData = await getCache<any>(cacheKey);

    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const foundLetter = await Letter.findOne({
      _id: req.params.id,
      relationshipId: user.relationshipId,
    }).populate("userId", "name avatar");

    if (!foundLetter) {
      res.status(404).json({ error: "Letter not found" });
      return;
    }

    const letter = await processLetterUnlock(foundLetter);

    const responseData = sealLocked(letter);

    await setCache(cacheKey, responseData, 30);

    res.json({ success: true, data: responseData });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/letters
 * Write a new letter.
 */
router.post("/", async (req: any, res: Response) => {
  try {
    const validation = letterCreateSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const letter = new Letter({
      title: validation.data.title,
      content: validation.data.content,
      photos: validation.data.photos,
      voiceNote: validation.data.voiceNote,
      songLink: validation.data.songLink,
      unlockType: validation.data.unlockType,
      unlockDate: validation.data.unlockDate,
      unlockEvent: validation.data.unlockEvent,
      relationshipId: user.relationshipId,
      userId: user._id,
      isUnlocked: false,
    });
    await letter.save();

    // If a voiceNote is attached, also save it as a standalone VoiceNote document
    if (validation.data.voiceNote) {
      await attachRecording(letter, validation.data.voiceNote, validation.data.voiceDuration || 0);
    }

    await invalidateLettersCache(user.relationshipId.toString());

    createNotification({
      actorId: user._id.toString(),
      type: "letter_created",
      entityType: "Letter",
      entityId: letter._id.toString(),
      meta: { detail: letter.title },
    });

    res.status(201).json({ success: true, data: letter });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/letters/:id/unlock
 * Manually unlock a letter.
 */
router.post("/:id/unlock", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    let letter = null;
    // Read again if the schedule changes between the check and the write.
    for (let attempt = 0; attempt < 3 && !letter; attempt++) {
      const found = await Letter.findOne({
        _id: req.params.id,
        relationshipId: user.relationshipId,
      });

      if (!found) {
        res.status(404).json({ error: "Letter not found" });
        return;
      }

      if (found.unlockType === "date" && found.unlockDate && found.unlockDate > new Date()) {
        res.status(403).json({ error: "This letter stays sealed until its unlock date." });
        return;
      }

      letter = await openAsRead(found);
    }

    if (!letter) {
      res.status(409).json({ error: "This letter was changed at the same time. Try again." });
      return;
    }

    await invalidateLettersCache(user.relationshipId.toString(), req.params.id);

    createNotification({
      actorId: user._id.toString(),
      type: "letter_unlocked",
      entityType: "Letter",
      entityId: letter._id.toString(),
      meta: { detail: letter.title },
    });

    res.json({ success: true, data: letter });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * PUT /api/letters/:id
 * Edit letter.
 */
router.put("/:id", async (req: any, res: Response) => {
  try {
    const validation = letterCreateSchema.partial().safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const stored = await Letter.findOne({ _id: req.params.id, relationshipId: user.relationshipId });
    if (!stored) {
      res.status(404).json({ error: "Letter not found" });
      return;
    }
    // Editing returns the whole letter and can change when it opens.
    if (!stored.userId.equals(user._id)) {
      res.status(403).json({ error: "Only the person who wrote this letter can edit it." });
      return;
    }

    const next = validation.data;
    const type = next.unlockType ?? stored.unlockType;
    const date = "unlockDate" in next ? next.unlockDate : stored.unlockDate;
    // Moved to a later day, or to another way of opening, it is sealed again in the same write.
    const reseal =
      (type === "date" && !!date && date > new Date()) ||
      (type !== stored.unlockType && !isOpen({ unlockType: type, unlockDate: date }));

    const letter = await Letter.findOneAndUpdate(
      { _id: stored._id, relationshipId: user.relationshipId, userId: user._id },
      { $set: { ...next, ...(reseal && { isUnlocked: false }) } },
      { new: true }
    );

    if (!letter) {
      res.status(404).json({ error: "Letter not found" });
      return;
    }

    // The letter is written first and decides which recording is heard. Its attached note is
    // brought into step after, also when an earlier try stopped before getting that far.
    try {
      if (next.voiceNote !== undefined) {
        const recordings = recordingsOf(letter);
        await VoiceNote.deleteMany({ ...recordings, audioUrl: { $ne: letter.voiceNote } });
        if (letter.voiceNote && !(await VoiceNote.exists(recordings))) {
          await attachRecording(letter, letter.voiceNote, next.voiceDuration || 0);
        }
      }
    } finally {
      await invalidateLettersCache(user.relationshipId.toString(), req.params.id);
    }

    res.json({ success: true, data: letter });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * DELETE /api/letters/:id
 * Delete letter.
 */
router.delete("/:id", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user || !user.relationshipId) {
      res.status(404).json({ error: "Relationship not found" });
      return;
    }

    const letter = await Letter.findOne({
      _id: req.params.id,
      relationshipId: user.relationshipId,
    });

    if (!letter) {
      res.status(404).json({ error: "Letter not found" });
      return;
    }

    // Recordings are dealt with first, so a removal that stops can be tried again. An opened
    // letter's stay as notes of their own; a sealed letter's go with it.
    const attached = { letterId: letter._id, relationshipId: user.relationshipId };
    // A recording the letter had already dropped is not released with them.
    const dropped = { ...recordingsOf(letter), audioUrl: { $ne: letter.voiceNote } };
    if (isOpen(letter)) {
      // The letter is the one sure holder of its current recording: see that a note has it first.
      const current = { relationshipId: user.relationshipId, audioUrl: letter.voiceNote, letterId: { $in: [letter._id, null] } };
      if (letter.voiceNote && !(await VoiceNote.exists(current))) await attachRecording(letter, letter.voiceNote, 0);
      await VoiceNote.updateMany({ ...attached, $nor: [dropped] }, { $set: { letterId: null } });
    } else await VoiceNote.deleteMany(attached);
    await letter.deleteOne();

    await invalidateLettersCache(user.relationshipId.toString(), req.params.id);

    createNotification({
      actorId: user._id.toString(),
      type: "letter_deleted",
      entityType: "Letter",
      meta: { detail: letter.title },
    });

    res.json({ success: true, message: "Letter deleted successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
