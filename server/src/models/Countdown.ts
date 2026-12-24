import mongoose, { Schema, Document, Types } from "mongoose";

export interface ICountdown extends Document {
  _id: Types.ObjectId;
  title: string;
  description?: string;
  targetDate: Date;
  coverImage?: string;
  relationshipId: Types.ObjectId;
  userId: Types.ObjectId;
  createdAt: Date;
  // Set only on study deadlines. `who` is null when it is for both.
  study?: boolean;
  who?: Types.ObjectId | null;
  isEstimate?: boolean;
  day?: string;
  importKey?: string;
}

const countdownSchema = new Schema<ICountdown>({
  title: {
    type: String,
    required: true,
    trim: true,
  },
  description: {
    type: String,
    default: "",
  },
  targetDate: {
    type: Date,
    required: true,
  },
  coverImage: {
    type: String,
    default: "",
  },
  relationshipId: {
    type: Schema.Types.ObjectId,
    ref: "Relationship",
    required: true,
    index: true,
  },
  userId: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  study: { type: Boolean },
  who: { type: Schema.Types.ObjectId },
  isEstimate: { type: Boolean },
  day: { type: String },
  importKey: { type: String },
});

countdownSchema.index(
  { relationshipId: 1, importKey: 1 },
  { unique: true, partialFilterExpression: { importKey: { $type: "string" } } }
);

export const Countdown = mongoose.model<ICountdown>("Countdown", countdownSchema);
