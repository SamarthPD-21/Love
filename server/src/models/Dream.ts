import mongoose, { Schema, Document, Types } from "mongoose";

export interface IDream extends Document {
  _id: Types.ObjectId;
  title: string;
  description?: string;
  category: "travel" | "fun" | "house" | "career" | "general";
  isCompleted: boolean;
  targetDate?: Date;
  relationshipId: Types.ObjectId;
  userId: Types.ObjectId;
  createdAt: Date;
  // Set only on study goals.
  study?: boolean;
  trackId?: Types.ObjectId | null;
  milestones?: Types.DocumentArray<IMilestone & Types.Subdocument>;
  doneAt?: Date | null;
  importKey?: string;
}

export interface IMilestone {
  _id: Types.ObjectId;
  title: string;
  done: boolean;
  sort: number;
}

const milestoneSchema = new Schema<IMilestone>({
  title: { type: String, required: true, trim: true },
  done: { type: Boolean, default: false },
  sort: { type: Number, default: 0 },
});

const dreamSchema = new Schema<IDream>({
  title: {
    type: String,
    required: true,
    trim: true,
  },
  description: {
    type: String,
    default: "",
  },
  category: {
    type: String,
    enum: ["travel", "fun", "house", "career", "general"],
    default: "general",
  },
  isCompleted: {
    type: Boolean,
    default: false,
  },
  targetDate: {
    type: Date,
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
  // No defaults: a record that is not a study goal stores none of these.
  study: { type: Boolean },
  trackId: { type: Schema.Types.ObjectId },
  milestones: { type: [milestoneSchema], default: undefined },
  doneAt: { type: Date },
  importKey: { type: String },
});

dreamSchema.index(
  { relationshipId: 1, importKey: 1 },
  { unique: true, partialFilterExpression: { importKey: { $type: "string" } } }
);

export const Dream = mongoose.model<IDream>("Dream", dreamSchema);
