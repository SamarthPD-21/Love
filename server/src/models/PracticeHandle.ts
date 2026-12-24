import mongoose, { Schema, Types } from "mongoose";

export const PLATFORMS = ["leetcode", "codeforces", "codechef"] as const;
export type Platform = (typeof PLATFORMS)[number];

/** The judges take no notice of capitals in a name, so neither does anything that compares two. */
export const sameHandle = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A connected judge handle with the last numbers read for it. */
export interface IPracticeHandle {
  userId: Types.ObjectId;
  platform: Platform;
  handle: string;
  /** When this handle was set. Solves from before it are not counted. */
  since: Date;
  attemptAt: Date | null;
  fetchedAt: Date | null;
  lastGoodAt: Date | null;
  ok: boolean | null;
  error: string | null;
  solved: number | null;
  easy: number | null;
  medium: number | null;
  hard: number | null;
  rating: number | null;
  maxRating: number | null;
  rankLabel: string | null;
  contests: number | null;
  /** Highest CodeChef total seen, so that only new solves are estimated. */
  highWater: number | null;
  /** Set once every submission has been read, not only the latest. */
  fullHistory: boolean | null;
  /** Set until the previous handle's solves are gone. */
  clearing?: boolean;
}

const optional = (type: NumberConstructor | StringConstructor | DateConstructor | BooleanConstructor) => ({
  type,
  default: null,
});

const schema = new Schema<IPracticeHandle>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  platform: { type: String, enum: PLATFORMS, required: true },
  handle: { type: String, required: true },
  since: { type: Date, required: true },
  attemptAt: optional(Date),
  fetchedAt: optional(Date),
  lastGoodAt: optional(Date),
  ok: optional(Boolean),
  error: optional(String),
  solved: optional(Number),
  easy: optional(Number),
  medium: optional(Number),
  hard: optional(Number),
  rating: optional(Number),
  maxRating: optional(Number),
  rankLabel: optional(String),
  contests: optional(Number),
  highWater: optional(Number),
  fullHistory: optional(Boolean),
  clearing: { type: Boolean },
});
schema.index({ userId: 1, platform: 1 }, { unique: true });

export const PracticeHandle = mongoose.model<IPracticeHandle>("PracticeHandle", schema);
