import mongoose, { Schema, Document, Types } from "mongoose";

export interface IStudyTrack extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  emoji: string;
  color: string;
  sort: number;
  /** Id of the record this was copied from, so an import can be run again safely. */
  legacyId: string | null;
  createdAt: Date;
}

const studyTrackSchema = new Schema<IStudyTrack>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  name: { type: String, required: true, trim: true },
  emoji: { type: String, default: "" },
  color: { type: String, default: "" },
  sort: { type: Number, default: 0 },
  legacyId: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
});

studyTrackSchema.index({ userId: 1, sort: 1, createdAt: 1 });
studyTrackSchema.index(
  { userId: 1, legacyId: 1 },
  { unique: true, partialFilterExpression: { legacyId: { $type: "string" } } }
);

export const StudyTrack = mongoose.model<IStudyTrack>("StudyTrack", studyTrackSchema);
