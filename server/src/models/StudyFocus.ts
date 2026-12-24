import mongoose, { Schema, Document, Types } from "mongoose";

export interface IStudyFocus extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  /** The study day the session started on, YYYY-MM-DD. */
  date: string;
  minutes: number;
  trackId: Types.ObjectId | null;
  taskId: Types.ObjectId | null;
  note: string;
  /** Sent by the device, so a retried save counts once. */
  requestId: string;
  importKey?: string;
  createdAt: Date;
}

const studyFocusSchema = new Schema<IStudyFocus>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  date: { type: String, required: true },
  minutes: {
    type: Number,
    required: true,
    min: 1,
    max: 1440,
    validate: { validator: Number.isInteger, message: "Minutes must be whole" },
  },
  trackId: { type: Schema.Types.ObjectId, ref: "StudyTrack", default: null },
  taskId: { type: Schema.Types.ObjectId, ref: "StudyTask", default: null },
  note: { type: String, default: "" },
  requestId: { type: String, required: true },
  importKey: { type: String },
  createdAt: { type: Date, default: Date.now },
});

studyFocusSchema.index({ userId: 1, requestId: 1 }, { unique: true });
studyFocusSchema.index({ userId: 1, date: 1 });

export const StudyFocus = mongoose.model<IStudyFocus>("StudyFocus", studyFocusSchema);
