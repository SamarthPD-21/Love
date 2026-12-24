import mongoose, { Schema, Document, Types } from "mongoose";

export const MAX_MESSAGE = 1000;

export interface IMessage extends Document {
  _id: Types.ObjectId;
  relationshipId: Types.ObjectId;
  senderId: Types.ObjectId;
  text: string;
  createdAt: Date;
  seenAt: Date | null;
  /** Made by the sending screen, so a retry never adds a second copy. */
  clientId?: string;
  /** Id of the record this was copied from, so an import can be run again safely. */
  importKey?: string;
}

const messageSchema = new Schema<IMessage>({
  relationshipId: { type: Schema.Types.ObjectId, ref: "Relationship", required: true },
  senderId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  text: { type: String, required: true, trim: true, maxlength: MAX_MESSAGE },
  createdAt: { type: Date, default: Date.now },
  seenAt: { type: Date, default: null },
  clientId: { type: String },
  importKey: { type: String },
});

messageSchema.index({ relationshipId: 1, createdAt: -1, _id: -1 });
messageSchema.index({ relationshipId: 1, senderId: 1, seenAt: 1 });
messageSchema.index(
  { relationshipId: 1, senderId: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: "string" } } }
);
messageSchema.index(
  { relationshipId: 1, importKey: 1 },
  { unique: true, partialFilterExpression: { importKey: { $type: "string" } } }
);

export const Message = mongoose.model<IMessage>("Message", messageSchema);
