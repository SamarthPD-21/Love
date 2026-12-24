/**
 * Admin: reset a user's password in place. Only `passwordHash` changes (and
 * outstanding reset codes and sessions are cancelled) — the account, relationship, and all memories are untouched.
 *
 * Usage (from server/):
 *   npx tsx scripts/reset-password.ts you@example.com
 *     → generates a random password and prints it
 *   NEW_PASSWORD='your-new-pass' npx tsx scripts/reset-password.ts you@example.com
 *     → sets the password you choose
 *
 * Connects to MONGODB_URI from server/.env — make sure that is the same
 * database your deployed API uses.
 */
import dotenv from "dotenv";
dotenv.config();

import crypto from "crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { User } from "../src/models/User";

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error("Usage: npx tsx scripts/reset-password.ts <email>");
    process.exit(1);
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is not set (check server/.env)");
    process.exit(1);
  }

  const newPassword = process.env.NEW_PASSWORD || crypto.randomBytes(9).toString("base64url");
  if (newPassword.length < 6) {
    console.error("NEW_PASSWORD must be at least 6 characters");
    process.exit(1);
  }

  await mongoose.connect(uri);

  const user = await User.findOne({ email });
  if (!user) {
    const count = await User.countDocuments();
    console.error(`No user with email "${email}" (database has ${count} user(s)).`);
    await mongoose.disconnect();
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(newPassword, await bcrypt.genSalt(12));
  // Any reset link or code issued earlier stops working with the old password.
  await User.updateOne(
    { _id: user._id },
    {
      $set: { passwordHash, resetCodeAttempts: 0 },
      $inc: { tokenVersion: 1 },
      $unset: { resetCodeHash: 1, resetCodeExpires: 1, resetLinkHash: 1, resetLinkExpires: 1 },
    },
  );

  console.log(`✅ Password reset for ${user.email} (${user.name ?? "unnamed"})`);
  if (!process.env.NEW_PASSWORD) console.log(`   New password: ${newPassword}`);

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("Reset failed:", err);
  await mongoose.disconnect();
  process.exit(1);
});
