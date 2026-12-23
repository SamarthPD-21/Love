import mongoose, { Schema } from "mongoose";
import { PLATFORMS, Platform } from "./PracticeHandle";

export interface IPracticeContest {
  /** The judge's own id with a prefix, e.g. "cf:2034". */
  _id: string;
  platform: Platform;
  name: string;
  url: string;
  startsAt: Date;
  durationS: number;
}

const contestSchema = new Schema<IPracticeContest>({
  _id: { type: String, required: true },
  platform: { type: String, enum: PLATFORMS, required: true },
  name: { type: String, required: true },
  url: { type: String, default: "" },
  startsAt: { type: Date, required: true, index: true },
  durationS: { type: Number, required: true },
});

/** When each platform's contest list was last tried and last loaded. */
export interface IPracticeFeed {
  _id: Platform;
  attemptedAt: Date;
  goodAt: Date | null;
  error: string | null;
}

const feedSchema = new Schema<IPracticeFeed>({
  _id: { type: String, required: true },
  attemptedAt: { type: Date, required: true },
  goodAt: { type: Date, default: null },
  error: { type: String, default: null },
});

export const PracticeContest = mongoose.model<IPracticeContest>("PracticeContest", contestSchema);
export const PracticeFeed = mongoose.model<IPracticeFeed>("PracticeFeed", feedSchema);
