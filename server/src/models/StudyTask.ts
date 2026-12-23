import mongoose, { Schema, Document, Types } from "mongoose";

export const MAX_PINNED = 3;

export interface IStudyTask extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  /** Study day, YYYY-MM-DD. */
  date: string;
  title: string;
  trackId: Types.ObjectId | null;
  estMinutes: number;
  priority: 1 | 2 | 3;
  pinned: boolean;
  /** Which of the day's pin places this open task holds; the unique index enforces the limit. */
  pinSlot?: number;
  pinnedAt: Date | null;
  done: boolean;
  doneAt: Date | null;
  /** Id of the record this was copied from, so an import can be run again safely. */
  legacyId: string | null;
  createdAt: Date;
}

const studyTaskSchema = new Schema<IStudyTask>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    date: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    trackId: { type: Schema.Types.ObjectId, ref: "StudyTrack", default: null },
    estMinutes: { type: Number, default: 25 },
    priority: { type: Number, enum: [1, 2, 3], default: 2 },
    pinned: { type: Boolean, default: false },
    pinSlot: { type: Number },
    pinnedAt: { type: Date, default: null },
    done: { type: Boolean, default: false },
    doneAt: { type: Date, default: null },
    legacyId: { type: String, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  // A save based on a stale read fails instead of undoing a newer change.
  { optimisticConcurrency: true }
);

studyTaskSchema.index({ userId: 1, date: 1 });
studyTaskSchema.index({ userId: 1, trackId: 1 });
studyTaskSchema.index(
  { userId: 1, date: 1, pinSlot: 1 },
  { unique: true, partialFilterExpression: { pinSlot: { $type: "number" } } }
);
studyTaskSchema.index(
  { userId: 1, legacyId: 1 },
  { unique: true, partialFilterExpression: { legacyId: { $type: "string" } } }
);

export const StudyTask = mongoose.model<IStudyTask>("StudyTask", studyTaskSchema);
