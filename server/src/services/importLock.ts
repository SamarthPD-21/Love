import mongoose from "mongoose";

/** A lock older than this was left by a run that stopped. */
export const IMPORT_LOCK_STALE_MS = 10 * 60_000;

/** Whether the planner import is writing right now. */
export async function importRunning(): Promise<boolean> {
  const lock = await mongoose.connection
    .collection<{ _id: string; at: Date }>("duoimports")
    .findOne({ _id: "lock", at: { $gte: new Date(Date.now() - IMPORT_LOCK_STALE_MS) } });
  return !!lock;
}
