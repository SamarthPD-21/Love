import mongoose, { Schema, Document, Types } from "mongoose";
import bcrypt from "bcryptjs";

export interface IUser extends Document {
  _id: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  avatar: string;
  partnerId?: Types.ObjectId;
  relationshipId?: Types.ObjectId;
  lastLocation?: {
    lat: number;
    lng: number;
    updatedAt: Date;
  };
  locationSharing: boolean;
  // Partner-issued password reset code (stored hashed, short-lived)
  resetCodeHash?: string;
  resetCodeExpires?: Date;
  resetCodeAttempts?: number;
  // The same for the link sent by email
  resetLinkHash?: string;
  resetLinkExpires?: Date;
  // Bumped on password change; tokens carrying an older value are refused
  tokenVersion: number;
  createdAt: Date;
  comparePassword(candidatePassword: string): Promise<boolean>;
}

const userSchema = new Schema<IUser>({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  passwordHash: {
    type: String,
    required: true,
  },
  avatar: {
    type: String,
    default: "",
  },
  partnerId: {
    type: Schema.Types.ObjectId,
    ref: "User",
    default: undefined,
  },
  relationshipId: {
    type: Schema.Types.ObjectId,
    ref: "Relationship",
    default: undefined,
  },
  lastLocation: {
    lat: { type: Number },
    lng: { type: Number },
    updatedAt: { type: Date }
  },
  // Off until the person turns it on; accounts without the field count as off
  locationSharing: { type: Boolean, default: false },
  resetCodeHash: { type: String, default: undefined },
  resetCodeExpires: { type: Date, default: undefined },
  resetCodeAttempts: { type: Number, default: 0 },
  resetLinkHash: { type: String, default: undefined },
  resetLinkExpires: { type: Date, default: undefined },
  tokenVersion: { type: Number, default: 0 },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

userSchema.methods.comparePassword = async function (
  candidatePassword: string
): Promise<boolean> {
  return bcrypt.compare(candidatePassword, this.passwordHash);
};

// Don't return passwordHash in JSON
userSchema.set("toJSON", {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  transform(_doc: any, ret: any) {
    delete ret.passwordHash;
    // Only GET /api/location/partner may give out a location
    delete ret.lastLocation;
    delete ret.resetCodeHash;
    delete ret.resetCodeExpires;
    delete ret.resetCodeAttempts;
    delete ret.resetLinkHash;
    delete ret.resetLinkExpires;
    delete ret.tokenVersion;
    delete ret.__v;
    return ret;
  },
});

export const User = mongoose.model<IUser>("User", userSchema);
