import mongoose, { Schema, Types } from "mongoose";

export const DEFAULT_TARGET = 3;

export interface IPracticeTarget {
  userId: Types.ObjectId;
  target: number;
}

const schema = new Schema<IPracticeTarget>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  target: { type: Number, required: true, min: 1, max: 20 },
});

export const PracticeTarget = mongoose.model<IPracticeTarget>("PracticeTarget", schema);
