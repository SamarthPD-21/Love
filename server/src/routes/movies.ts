import { Router, Response } from "express";
import { authMiddleware } from "../middleware/auth";
import { Movie } from "../models/Movie";
import { User } from "../models/User";
import { z } from "zod";
import { fetchWatchLink } from "../services/movieBot";
import { createNotification } from "../services/notify";
import { buildCacheKey, getCache, setCache, invalidateCachePattern, invalidateCacheKeys } from "../config/cache";

const router = Router();
router.use(authMiddleware);

const movieSchema = z.object({
  title: z.string().min(1, "Title is required"),
  type: z.enum(["movie", "show"]).default("movie"),
  status: z.enum(["watchlist", "watched"]).default("watchlist"),
  rating: z.number().min(1).max(5).optional().nullable(),
  review: z.string().optional(),
  watchLink: z.string().optional().nullable(),
  posterUrl: z.string().optional().nullable(),
});

async function invalidateMoviesCache(relId: string, movieId?: string) {
  await Promise.all([
    invalidateCachePattern(`home:movies:${relId}*`),
    movieId ? invalidateCacheKeys(buildCacheKey("movie", relId, movieId)) : Promise.resolve(),
  ]);
}

// GET /api/movies
router.get("/", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const relId = (user.relationshipId || user._id).toString();
    const cacheKey = buildCacheKey("movies", relId);
    const cachedData = await getCache<any>(cacheKey);

    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const movies = await Movie.find({
      $or: [{ relationshipId: relId }, { userId: user._id }],
    })
      .populate("userId", "name avatar")
      .sort({ createdAt: -1 });

    await setCache(cacheKey, movies, 120);

    res.json({ success: true, data: movies });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/movies/:id
router.get("/:id", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const relId = (user.relationshipId || user._id).toString();
    const cacheKey = buildCacheKey("movie", relId, req.params.id);
    const cachedData = await getCache<any>(cacheKey);

    if (cachedData) {
      res.json({ success: true, data: cachedData });
      return;
    }

    const movie = await Movie.findOne({
      _id: req.params.id,
      $or: [{ relationshipId: relId }, { userId: user._id }],
    }).populate("userId", "name avatar");

    if (!movie) {
      res.status(404).json({ error: "Movie not found" });
      return;
    }

    await setCache(cacheKey, movie, 120);

    res.json({ success: true, data: movie });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/movies
router.post("/", async (req: any, res: Response) => {
  try {
    const validation = movieSchema.safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const relId = (user.relationshipId || user._id).toString();

    const movie = new Movie({
      ...validation.data,
      relationshipId: user.relationshipId || user._id,
      userId: user._id,
    });

    await movie.save();
    const populated = await movie.populate("userId", "name avatar");

    await invalidateMoviesCache(relId);

    // Trigger the background bot scraping non-blockingly
    fetchWatchLink(movie._id.toString()).catch((err) =>
      console.error("[MovieBot] background fetch failed:", err)
    );

    // Notify partner if connected
    if (user.partnerId) {
      createNotification({
        actorId: user._id.toString(),
        type: "movie_added",
        entityType: "Movie",
        entityId: movie._id.toString(),
        meta: { detail: movie.title },
      });
    }

    res.status(201).json({ success: true, data: populated });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/movies/:id
router.put("/:id", async (req: any, res: Response) => {
  try {
    const validation = movieSchema.partial().safeParse(req.body);
    if (!validation.success) {
      res.status(400).json({ error: validation.error.errors[0].message });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const relId = (user.relationshipId || user._id).toString();
    const movie = await Movie.findOneAndUpdate(
      {
        _id: req.params.id,
        $or: [{ relationshipId: relId }, { userId: user._id }],
      },
      { $set: validation.data },
      { new: true }
    );

    if (!movie) {
      res.status(404).json({ error: "Movie not found" });
      return;
    }

    await invalidateMoviesCache(relId, req.params.id);

    // If title has been updated, run the background bot scraper again
    if (validation.data.title) {
      fetchWatchLink(movie._id.toString()).catch((err) =>
        console.error("[MovieBot] background fetch after title update failed:", err)
      );
    }

    const populated = await movie.populate("userId", "name avatar");
    res.json({ success: true, data: populated });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/movies/:id
router.delete("/:id", async (req: any, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const relId = (user.relationshipId || user._id).toString();
    const movie = await Movie.findOneAndDelete({
      _id: req.params.id,
      $or: [{ relationshipId: relId }, { userId: user._id }],
    });

    if (!movie) {
      res.status(404).json({ error: "Movie not found" });
      return;
    }

    await invalidateMoviesCache(relId, req.params.id);

    res.json({ success: true, message: "Movie deleted successfully" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
