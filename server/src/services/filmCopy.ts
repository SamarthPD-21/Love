import mongoose from "mongoose";

/**
 * Cinema lives in the memory of the server both partners are connected to. This copy in the shared
 * database lets another server, or this one after a restart, pick the film up where it was.
 */
const copies = () => mongoose.connection.collection<{ _id: string; session: object; at: Date }>("cinemacopies");

/** Longer than a sleeping standby takes to wake up; older copies are from another evening. */
const KEPT_MS = 3 * 60_000;

export async function saveFilm(coupleId: string, session: { movieId: string }): Promise<void> {
  if (!session.movieId) return;
  try {
    await copies().replaceOne({ _id: coupleId }, { session, at: new Date() }, { upsert: true });
  } catch (error) {
    console.error("Film copy could not be saved:", error);
  }
}

export async function savedFilm<T>(coupleId: string): Promise<T | undefined> {
  try {
    const copy = await copies().findOne({ _id: coupleId, at: { $gte: new Date(Date.now() - KEPT_MS) } });
    return copy?.session as T | undefined;
  } catch (error) {
    console.error("Film copy could not be read:", error);
  }
}

export async function forgetFilm(coupleId: string): Promise<void> {
  try {
    await copies().deleteOne({ _id: coupleId });
  } catch (error) {
    console.error("Film copy could not be removed:", error);
  }
}
