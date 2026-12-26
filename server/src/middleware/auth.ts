import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { isValidObjectId } from "mongoose";
import { User, IUser } from "../models/User";

/** What routes may know about the signed-in person without reading them again. No secrets. */
export type Account = Pick<IUser, "_id" | "name" | "avatar" | "partnerId" | "relationshipId" | "locationSharing">;

// Extend Express Request to include userId
declare global {
  namespace Express {
    interface Request {
      userId?: string;
      account?: Account;
    }
  }
}

interface JwtPayload {
  userId: string;
  tokenVersion?: number;
  iat: number;
  exp: number;
}

/** The signed-in person, as read when this request's token was checked. */
export const accountOf = (req: Request): Account => req.account!;

/**
 * The user id behind a token, or null when the token is invalid, expired,
 * belongs to a deleted account or predates a password change.
 * Throws if the database can't be read.
 */
export async function sessionUserId(token: string, secret: string): Promise<string | null> {
  return (await sessionAccount(token, secret)) && (jwt.decode(token) as JwtPayload).userId;
}

async function sessionAccount(token: string, secret: string): Promise<Account | null> {
  let decoded: JwtPayload;
  try {
    decoded = jwt.verify(token, secret) as JwtPayload;
  } catch {
    return null;
  }
  if (!isValidObjectId(decoded.userId)) return null;

  const user = await User.findById(decoded.userId)
    .select("tokenVersion name avatar partnerId relationshipId locationSharing")
    .lean();
  // Tokens and accounts from before versioning both count as version 0.
  if (!user || (user.tokenVersion ?? 0) !== (decoded.tokenVersion ?? 0)) return null;
  const { tokenVersion: _, ...account } = user;
  // A lean read skips the schema's default.
  return { ...account, avatar: account.avatar ?? "" } as Account;
}

export async function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "No token provided" });
    return;
  }

  const token = authHeader.split(" ")[1];
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    res.status(500).json({ error: "JWT secret not configured" });
    return;
  }

  let account: Account | null;
  try {
    account = await sessionAccount(token, secret);
  } catch (error) {
    // Not a 401: the client signs the user out on one.
    console.error("Session check error:", error);
    res.status(503).json({ error: "Service temporarily unavailable" });
    return;
  }

  if (!account) {
    res.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  req.userId = String(account._id);
  req.account = account;
  next();
}
