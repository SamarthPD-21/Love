import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { z } from "zod";
import { Types } from "mongoose";
import { v4 as uuidv4 } from "uuid";
import { User, IUser } from "../models/User";
import { Relationship } from "../models/Relationship";
import { authMiddleware } from "../middleware/auth";
import { isMailConfigured, sendMail } from "../services/mailer";
import { linkedPartner } from "../services/couple";
import { disconnectUser } from "../sockets";

const router = Router();

// ── Validation schemas ──────────────────────────────────────

const registerSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  email: z.string().email("Invalid email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  inviteCode: z.string().min(1, "Invite code is required"),
});

const loginSchema = z.object({
  email: z.string().email("Invalid email"),
  password: z.string().min(1, "Password is required"),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().min(6, "New password must be at least 6 characters"),
});

const forgotPasswordSchema = z.object({
  email: z.string().email("Invalid email"),
});

/** Public site URL for links in emails — never derived from request headers. */
function appUrl(): string | null {
  // A link carries a secret, so in production its address has to be chosen on purpose.
  const production = process.env.NODE_ENV === "production";
  const url = process.env.APP_URL || (production ? "" : process.env.CLIENT_ORIGIN?.split(",")[0]);
  const clean = url?.trim().replace(/\/$/, "");
  if (!clean || (production && !/^https:\/\/[^/]/i.test(clean))) return null;
  return clean;
}

const resetPasswordSchema = z.object({
  email: z.string().email("Invalid email"),
  code: z.string().min(1, "Reset code is required"),
  newPassword: z.string().min(6, "New password must be at least 6 characters"),
});

const RESET_CODE_TTL_MS = 15 * 60 * 1000;
const RESET_LINK_TTL_MS = 30 * 60 * 1000;
const RESET_CODE_MAX_ATTEMPTS = 5;
const RESET_LINK_COOLDOWN_MS = 5 * 60 * 1000;
// No 0/O/1/I/L — easy to read aloud or over chat.
const RESET_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateResetCode(length = 8): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += RESET_CODE_ALPHABET[crypto.randomInt(RESET_CODE_ALPHABET.length)];
  }
  return code;
}

function hashResetCode(code: string): string {
  return crypto
    .createHash("sha256")
    .update(code.trim().toUpperCase().replace(/[\s-]/g, ""))
    .digest("hex");
}

/** Applied by every password change, so nothing issued earlier can undo it. */
const CLEAR_RESETS = {
  $unset: { resetCodeHash: 1, resetCodeExpires: 1, resetLinkHash: 1, resetLinkExpires: 1 },
  $set: { resetCodeAttempts: 0 },
} as const;

const attemptsLeft = { $not: { $gte: RESET_CODE_MAX_ATTEMPTS } };

// ── Helper ──────────────────────────────────────────────────

function signToken(user: IUser): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET not configured");
  return jwt.sign(
    { userId: user._id.toString(), tokenVersion: user.tokenVersion ?? 0 },
    secret,
    { expiresIn: "30d" }
  );
}

// ── POST /register ──────────────────────────────────────────
router.post("/register", async (req: Request, res: Response) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0].message });
      return;
    }

    const { name, email, password, inviteCode } = parsed.data;

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      res.status(409).json({ error: "Email already registered" });
      return;
    }

    // Find relationship by invite code
    const relationship = await Relationship.findOne({ inviteCode });
    if (!relationship) {
      res.status(404).json({ error: "Invalid invite code" });
      return;
    }

    // Check if relationship already has 2 users
    if (relationship.user2) {
      res.status(400).json({ error: "Invite code has already been used" });
      return;
    }

    // Hash password
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(password, salt);

    // Take the place first: only one of two registrations can find it vacant.
    const userId = new Types.ObjectId();
    const claimed = await Relationship.findOneAndUpdate(
      { _id: relationship._id, user2: null },
      { $set: { user2: userId, status: "active" } },
      { new: true }
    );
    if (!claimed) {
      res.status(400).json({ error: "Invite code has already been used" });
      return;
    }

    let user: IUser;
    try {
      const user1 = await User.findById(claimed.user1);
      user = await User.create({
        _id: userId,
        name,
        email,
        passwordHash,
        relationshipId: claimed._id,
        partnerId: user1?._id,
      });
      if (user1) await User.updateOne({ _id: user1._id }, { $set: { partnerId: userId } });
    } catch (error) {
      await User.deleteOne({ _id: userId });
      await Relationship.updateOne(
        { _id: claimed._id, user2: userId },
        { $unset: { user2: 1 }, $set: { status: relationship.status } }
      );
      // The same address was registered while this one was being made.
      if ((error as { code?: number }).code === 11000) {
        res.status(409).json({ error: "Email already registered" });
        return;
      }
      throw error;
    }

    const token = signToken(user);

    res.status(201).json({
      token,
      user: user.toJSON(),
    });
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /login ─────────────────────────────────────────────
router.post("/login", async (req: Request, res: Response) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0].message });
      return;
    }

    const { email, password } = parsed.data;

    const user = await User.findOne({ email });
    if (!user) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      res.status(401).json({ error: "Invalid email or password" });
      return;
    }

    const token = signToken(user);

    res.json({
      token,
      user: user.toJSON(),
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /invite ────────────────────────────────────────────
// Creates a new relationship + invite code for the first user
router.post("/invite", async (req: Request, res: Response) => {
  try {
    const inviteSchema = z.object({
      name: z.string().min(1, "Name is required").max(100),
      email: z.string().email("Invalid email"),
      password: z.string().min(6, "Password must be at least 6 characters"),
    });

    const parsed = inviteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0].message });
      return;
    }

    const { name, email, password } = parsed.data;

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      res.status(409).json({ error: "Email already registered" });
      return;
    }

    // Hash password
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(password, salt);

    // Create user first
    const user = await User.create({
      name,
      email,
      passwordHash,
    });

    // Generate invite code and create relationship
    const inviteCode = uuidv4().slice(0, 8).toUpperCase();

    const relationship = await Relationship.create({
      user1: user._id,
      inviteCode,
      status: "pending",
    });

    // Link relationship to user
    user.relationshipId = relationship._id;
    await user.save();

    const token = signToken(user);

    res.status(201).json({
      token,
      user: user.toJSON(),
      inviteCode,
    });
  } catch (error) {
    console.error("Invite error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── GET /me ─────────────────────────────────────────────────
router.get("/me", authMiddleware, async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.userId)
      .select("-passwordHash")
      .populate("partnerId", "name email avatar")
      .populate("relationshipId");

    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    res.json({ user });
  } catch (error) {
    console.error("Get me error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── PUT /password ───────────────────────────────────────────
// Change your own password while logged in.
router.put("/password", authMiddleware, async (req: Request, res: Response) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0].message });
      return;
    }

    const user = await User.findById(req.userId);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    if (!(await user.comparePassword(parsed.data.currentPassword))) {
      res.status(401).json({ error: "Current password is incorrect" });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.newPassword, await bcrypt.genSalt(12));
    // Written only if the password and version are still the ones just checked.
    const updated = await User.findOneAndUpdate(
      {
        _id: user._id,
        passwordHash: user.passwordHash,
        // An account from before versioning has no version at all.
        tokenVersion: user.tokenVersion ? user.tokenVersion : { $in: [0, null] },
      },
      { $unset: CLEAR_RESETS.$unset, $set: { ...CLEAR_RESETS.$set, passwordHash }, $inc: { tokenVersion: 1 } },
      { new: true }
    );
    if (!updated) {
      res.status(409).json({ error: "Your password was just changed somewhere else. Try again." });
      return;
    }
    disconnectUser(updated._id.toString());

    res.json({ message: "Password updated", token: signToken(updated) });
  } catch (error) {
    console.error("Change password error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /partner-reset-code ────────────────────────────────
// A logged-in user generates a one-time code that lets their partner
// reset a forgotten password without email.
router.post("/partner-reset-code", authMiddleware, async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.userId);
    const partner = user && (await linkedPartner(user));
    if (!partner) {
      res.status(400).json({ error: "You need a linked partner to do this" });
      return;
    }

    const code = generateResetCode();
    const expiresAt = new Date(Date.now() + RESET_CODE_TTL_MS);
    await User.updateOne(
      { _id: partner._id },
      { $set: { resetCodeHash: hashResetCode(code), resetCodeExpires: expiresAt, resetCodeAttempts: 0 } }
    );

    res.json({ code, partnerEmail: partner.email, expiresAt });
  } catch (error) {
    console.error("Partner reset code error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /forgot-password ───────────────────────────────────
// Email a one-time reset link. Always answers the same way whether or not
// the email exists, so the endpoint can't be used to discover accounts.
router.post("/forgot-password", async (req: Request, res: Response) => {
  try {
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0].message });
      return;
    }

    const baseUrl = appUrl();
    if (!isMailConfigured() || !baseUrl) {
      console.error("Forgot password: email provider or APP_URL not configured");
      res.status(503).json({ error: "Password reset by email isn't set up yet. Ask your partner for a reset code." });
      return;
    }

    const user = await User.findOne({ email: parsed.data.email.toLowerCase() });
    const token = generateResetCode(32);
    // A link issued in the last few minutes is left as it is, and nothing is sent.
    const issued =
      user &&
      (await User.updateOne(
        {
          _id: user._id,
          resetLinkExpires: { $not: { $gt: new Date(Date.now() + RESET_LINK_TTL_MS - RESET_LINK_COOLDOWN_MS) } },
        },
        {
          $set: {
            resetLinkHash: hashResetCode(token),
            resetLinkExpires: new Date(Date.now() + RESET_LINK_TTL_MS),
          },
        }
      ));
    if (user && issued?.modifiedCount) {
      const link = `${baseUrl}/reset-password?email=${encodeURIComponent(user.email)}&token=${token}`;
      // Not awaited: a slow or failed send would reveal that the account exists.
      void sendMail({
        to: user.email,
        subject: "Reset your Home password",
        text: `Hi ${user.name},\n\nReset your password here (link works once, for 30 minutes):\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
        html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px;color:#2d2433">
  <h2 style="margin:0 0 12px">Hi ${user.name.replace(/[<>&"]/g, "")} ❤️</h2>
  <p>Tap the button below to choose a new password. The link works once and expires in 30 minutes.</p>
  <p style="text-align:center;margin:28px 0">
    <a href="${link}" style="background:#d9577a;color:#fff;padding:12px 24px;border-radius:12px;text-decoration:none;font-weight:600">Reset my password</a>
  </p>
  <p style="font-size:12px;color:#7a6f80">If the button doesn't work, paste this into your browser:<br>${link}</p>
  <p style="font-size:12px;color:#7a6f80">If you didn't ask for this, you can ignore this email — your password stays the same.</p>
</div>`,
      }).catch((error) => console.error("Reset email failed:", error));
    }

    res.json({ message: "If that email is registered, a reset link is on its way." });
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── POST /reset-password ────────────────────────────────────
// Reset a forgotten password with the code your partner generated.
router.post("/reset-password", async (req: Request, res: Response) => {
  try {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0].message });
      return;
    }

    const { email, code, newPassword } = parsed.data;
    const invalid = () =>
      res.status(400).json({ error: "This reset link or code is invalid or has expired. Request a new one." });

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      invalid();
      return;
    }

    const supplied = hashResetCode(code);
    // The emailed link and the partner's code are kept apart, so neither replaces the other.
    // Only the short code limits guesses: a link is too long to guess, and a limit
    // would let anyone who knows the address use it up.
    const usable = () => [
      { resetCodeHash: supplied, resetCodeExpires: { $gt: new Date() }, resetCodeAttempts: attemptsLeft },
      { resetLinkHash: supplied, resetLinkExpires: { $gt: new Date() } },
    ];
    if (!(await User.exists({ _id: user._id, $or: usable() }))) {
      // Counted in the database, against the same code that was guessed at.
      if (user.resetCodeHash) {
        await User.updateOne(
          { _id: user._id, resetCodeHash: user.resetCodeHash, resetCodeAttempts: attemptsLeft },
          { $inc: { resetCodeAttempts: 1 } }
        );
      }
      invalid();
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, await bcrypt.genSalt(12));
    // Using a credential and removing it is one step, so it works only once.
    const updated = await User.findOneAndUpdate(
      { _id: user._id, $or: usable() },
      { $unset: CLEAR_RESETS.$unset, $set: { ...CLEAR_RESETS.$set, passwordHash }, $inc: { tokenVersion: 1 } },
      { new: true }
    );
    if (!updated) {
      invalid();
      return;
    }
    disconnectUser(updated._id.toString());

    res.json({ token: signToken(updated), user: updated.toJSON() });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
