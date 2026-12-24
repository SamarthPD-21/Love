import mongoose, { Schema, Document, Types } from "mongoose";

export const BLOCK_KINDS = ["focus", "dsa", "class", "other"] as const;
export const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** One person's note on their own day. Only they are ever sent what is in it. */
export interface IStudyCheckin extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  date: string;
  energy: number | null;
  mood: number | null;
  hours: number | null;
  wins: string;
  blockers: string;
  tomorrow: string;
}

const scale = { type: Number, min: 1, max: 5, default: null };

const checkinSchema = new Schema<IStudyCheckin>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  date: { type: String, required: true },
  energy: scale,
  mood: scale,
  hours: { type: Number, min: 0, max: 24, default: null },
  // Kept exactly as written: no trimming.
  wins: { type: String, default: "" },
  blockers: { type: String, default: "" },
  tomorrow: { type: String, default: "" },
});
checkinSchema.index({ userId: 1, date: 1 }, { unique: true });

const owned = {
  relationshipId: { type: Schema.Types.ObjectId, ref: "Relationship", required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  title: { type: String, required: true, trim: true },
  start: { type: String, required: true, match: CLOCK },
  end: { type: String, required: true, match: CLOCK },
  importKey: { type: String },
  createdAt: { type: Date, default: Date.now },
} as const;

/** A class held every week. `who` is null when it is for both. */
export interface IStudyClass extends Document {
  _id: Types.ObjectId;
  relationshipId: Types.ObjectId;
  userId: Types.ObjectId;
  title: string;
  /** 1 is Monday. */
  weekday: number;
  start: string;
  end: string;
  place: string;
  who: Types.ObjectId | null;
  note: string;
  importKey?: string;
  createdAt: Date;
}

const classSchema = new Schema<IStudyClass>({
  ...owned,
  weekday: { type: Number, required: true, min: 1, max: 7 },
  place: { type: String, default: "" },
  who: { type: Schema.Types.ObjectId, default: null },
  note: { type: String, default: "" },
});

/** Time one person has planned on one day. */
export interface IStudyBlock extends Document {
  _id: Types.ObjectId;
  relationshipId: Types.ObjectId;
  userId: Types.ObjectId;
  date: string;
  start: string;
  end: string;
  title: string;
  trackId: Types.ObjectId | null;
  kind: (typeof BLOCK_KINDS)[number];
  done: boolean;
  importKey?: string;
  createdAt: Date;
}

const blockSchema = new Schema<IStudyBlock>({
  ...owned,
  date: { type: String, required: true },
  trackId: { type: Schema.Types.ObjectId, ref: "StudyTrack", default: null },
  kind: { type: String, enum: BLOCK_KINDS, default: "focus" },
  done: { type: Boolean, default: false },
});

blockSchema.index({ relationshipId: 1, date: 1 });
for (const schema of [classSchema, blockSchema]) {
  schema.index(
    { relationshipId: 1, importKey: 1 },
    { unique: true, partialFilterExpression: { importKey: { $type: "string" } } }
  );
}

export const StudyCheckin = mongoose.model<IStudyCheckin>("StudyCheckin", checkinSchema);
export const StudyClass = mongoose.model<IStudyClass>("StudyClass", classSchema);
export const StudyBlock = mongoose.model<IStudyBlock>("StudyBlock", blockSchema);
