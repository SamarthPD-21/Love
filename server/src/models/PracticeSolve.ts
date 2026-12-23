import mongoose, { Schema, Types } from "mongoose";
import { PLATFORMS, Platform } from "./PracticeHandle";

export interface IPracticeSolve {
  userId: Types.ObjectId;
  platform: Platform;
  problemKey: string;
  title: string;
  url: string | null;
  difficulty: string | null;
  solvedAt: Date;
  /** Study day of solvedAt. */
  date: string;
}

const schema = new Schema<IPracticeSolve>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  platform: { type: String, enum: PLATFORMS, required: true },
  problemKey: { type: String, required: true },
  title: { type: String, required: true },
  url: { type: String, default: null },
  difficulty: { type: String, default: null },
  solvedAt: { type: Date, required: true },
  date: { type: String, required: true },
});
schema.index({ userId: 1, platform: 1, problemKey: 1 }, { unique: true });
schema.index({ userId: 1, date: 1 });

export const PracticeSolve = mongoose.model<IPracticeSolve>("PracticeSolve", schema);
