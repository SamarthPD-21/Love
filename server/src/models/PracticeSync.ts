import mongoose, { Schema } from "mongoose";

/** A lease for a couple's running sync, or one person's last manual sync. */
export interface IPracticeSync {
  _id: string;
  runningUntil: Date | null;
  token: string | null;
  manualAt: Date | null;
}

const schema = new Schema<IPracticeSync>({
  _id: { type: String, required: true },
  runningUntil: { type: Date, default: null },
  token: { type: String, default: null },
  manualAt: { type: Date, default: null },
});

export const PracticeSync = mongoose.model<IPracticeSync>("PracticeSync", schema);
