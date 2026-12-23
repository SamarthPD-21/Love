import mongoose, { Schema, Types } from "mongoose";

export interface IPracticePlan {
  userId: Types.ObjectId;
  contestId: string;
}

const schema = new Schema<IPracticePlan>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  contestId: { type: String, required: true },
});
schema.index({ userId: 1, contestId: 1 }, { unique: true });

export const PracticePlan = mongoose.model<IPracticePlan>("PracticePlan", schema);
