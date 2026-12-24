import mongoose, { Schema, Document, Types } from "mongoose";

export const NOTE_TITLE = 120;
export const NOTE_BODY = 20_000;

/** A note both people in a home share. */
export interface IStudyNote extends Document {
  _id: Types.ObjectId;
  relationshipId: Types.ObjectId;
  title: string;
  /** Kept exactly as typed. */
  body: string;
  pinned: boolean;
  /** Goes up with every change; a change names the version it started from. */
  version: number;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  /** Sent by the device with a new note, so a retried save makes one note. */
  requestId?: string;
  importKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Counted by characters, so an emoji is one. */
const within = (max: number) => ({
  validator: (value: string) => [...value].length <= max,
  message: `Can be up to ${max} characters`,
});

// The times are set by whoever writes, so an import keeps the original ones.
const noteSchema = new Schema<IStudyNote>({
  relationshipId: { type: Schema.Types.ObjectId, ref: "Relationship", required: true },
  title: { type: String, required: true, validate: within(NOTE_TITLE) },
  body: { type: String, default: "", validate: within(NOTE_BODY) },
  pinned: { type: Boolean, default: false },
  version: { type: Number, default: 1, min: 1 },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  requestId: { type: String },
  importKey: { type: String },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});

noteSchema.index({ relationshipId: 1, pinned: -1, updatedAt: -1, _id: -1 });
noteSchema.index(
  { relationshipId: 1, importKey: 1 },
  { unique: true, partialFilterExpression: { importKey: { $type: "string" } } }
);
noteSchema.index(
  { relationshipId: 1, createdBy: 1, requestId: 1 },
  { unique: true, partialFilterExpression: { requestId: { $type: "string" } } }
);

export const StudyNote = mongoose.model<IStudyNote>("StudyNote", noteSchema);
