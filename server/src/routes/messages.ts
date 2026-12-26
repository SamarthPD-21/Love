import { Router, Request, Response, NextFunction } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { accountOf, authMiddleware } from "../middleware/auth";
import { IMessage, Message, MAX_MESSAGE } from "../models/Message";
import { Notification } from "../models/Notification";
import { buildCacheKey, invalidateCacheKeys } from "../config/cache";
import { linkedPartner } from "../services/couple";
import { createNotification } from "../services/notify";
import { chatIsOpen, emitToUser } from "../sockets";

const PAGE = 30;

const router = Router();
router.use(authMiddleware);

const newMessage = z.object({
  text: z.string().trim().min(1, "Write something first").max(MAX_MESSAGE, `Messages can be up to ${MAX_MESSAGE} characters`),
  clientId: z.string().uuid(),
});
const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
/** "<time in ms>_<id>" of the oldest message already held. */
const cursor = z.string().regex(/^\d{1,15}_[a-f0-9]{24}$/i).optional();

type Couple = { me: string; partner: string; relationshipId: Types.ObjectId };

async function coupleOf(req: Request): Promise<Couple | null> {
  const me = accountOf(req);
  const partner = await linkedPartner(me);
  return partner ? { me: String(me._id), partner: String(partner._id), relationshipId: me.relationshipId! } : null;
}

/** Runs a handler for a linked couple; anyone else is told why not. */
const linked =
  (handler: (couple: Couple, req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const couple = await coupleOf(req);
      if (!couple) return void res.status(409).json({ error: "Link with your partner first to chat." });
      await handler(couple, req, res);
    } catch (error) {
      next(error);
    }
  };

const view = (m: Pick<IMessage, "_id" | "senderId" | "text" | "createdAt" | "seenAt" | "clientId">) => ({
  _id: String(m._id),
  senderId: String(m.senderId),
  text: m.text,
  createdAt: m.createdAt,
  seenAt: m.seenAt,
  clientId: m.clientId,
});

/** Everything older than a place in the newest-first order; equal times fall back to the id. */
const before = (createdAt: Date, _id: Types.ObjectId | string, inclusive = false) => [
  { createdAt: { $lt: createdAt } },
  { createdAt, _id: inclusive ? { $lte: _id } : { $lt: _id } },
];

function tell(couple: Couple, event: string, payload: unknown): void {
  emitToUser(couple.me, event, payload);
  emitToUser(couple.partner, event, payload);
}

const unreadFilter = (couple: Couple) => ({
  relationshipId: couple.relationshipId,
  senderId: couple.partner,
  seenAt: null,
});

router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const from = cursor.safeParse(req.query.before);
    if (!from.success) return void res.status(400).json({ error: "Invalid cursor" });
    const { relationshipId } = accountOf(req);
    const [at, id] = from.data?.split("_") ?? [];
    // Read while the link is checked, and dropped unless it holds.
    const [couple, found] = await Promise.all([
      coupleOf(req),
      relationshipId
        ? Message.find({ relationshipId, ...(id ? { $or: before(new Date(Number(at)), id) } : {}) })
            .sort({ createdAt: -1, _id: -1 })
            .limit(PAGE + 1)
            .lean()
        : [],
    ]);
    if (!couple) return void res.json({ success: true, linked: false, data: [], next: null });
    const page = found.slice(0, PAGE);
    const last = page[page.length - 1];
    res.json({
      success: true,
      linked: true,
      data: page.map(view),
      next: found.length > PAGE ? `${last.createdAt.getTime()}_${last._id}` : null,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/unread", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { _id, partnerId, relationshipId } = accountOf(req);
    // Counted while the link is checked, and dropped unless it holds.
    const [couple, count] = await Promise.all([
      coupleOf(req),
      partnerId && relationshipId
        ? Message.countDocuments(unreadFilter({ me: String(_id), partner: String(partnerId), relationshipId }))
        : 0,
    ]);
    res.json({ success: true, count: couple ? count : 0 });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/",
  linked(async (couple, req, res) => {
    const body = newMessage.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: body.error.errors[0].message });
    const { relationshipId, me } = couple;
    const key = { relationshipId, senderId: me, clientId: body.data.clientId };
    let message: IMessage;
    try {
      message = await Message.create({ ...key, text: body.data.text });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      const first = await Message.findOne(key);
      return res.json({ success: true, data: first && view(first) });
    }
    tell(couple, "chat_new", view(message));
    if (!chatIsOpen(couple.partner)) {
      const unread = { relationshipId, senderId: me, seenAt: null };
      void createNotification({
        actorId: me,
        type: "cheer_received",
        entityType: "Chat",
        entityId: String(relationshipId),
        // Both are asked late: the message may have been read while this was on its way.
        seen: async () => !(await Message.exists({ ...unread, _id: message._id })),
        allSeen: async () => !(await Message.exists(unread)),
      });
    }
    res.status(201).json({ success: true, data: view(message) });
  })
);

/**
 * The bell has nothing left to say once `couple.me` has nothing unread. Anything that arrives
 * after this moment keeps its notification. Returns how many are still unread.
 */
async function quietBell(couple: Parameters<typeof unreadFilter>[0]) {
  const asOf = new Date();
  const count = await Message.countDocuments(unreadFilter(couple));
  if (!count) {
    const read = await Notification.updateMany(
      { recipientUserId: couple.me, type: "cheer_received", isRead: false, createdAt: { $lte: asOf } },
      { $set: { isRead: true } }
    );
    if (read.modifiedCount) await invalidateCacheKeys(buildCacheKey("notif-unread", couple.me));
  }
  return count;
}

router.post(
  "/seen",
  linked(async (couple, req, res) => {
    const upTo = objectId.safeParse(req.body?.upTo);
    const last = upTo.success && (await Message.findOne({ _id: upTo.data, relationshipId: couple.relationshipId }));
    if (!last) return res.status(404).json({ error: "Not found" });
    const seenAt = new Date();
    const { modifiedCount } = await Message.updateMany(
      { ...unreadFilter(couple), $or: before(last.createdAt, last._id, true) },
      { $set: { seenAt } }
    );
    if (modifiedCount) {
      tell(couple, "chat_seen", { by: couple.me, upTo: { _id: String(last._id), createdAt: last.createdAt }, seenAt });
    }
    const count = await quietBell(couple);
    res.json({ success: true, count });
  })
);

router.delete(
  "/:id",
  linked(async (couple, req, res) => {
    const id = objectId.safeParse(req.params.id);
    const gone =
      id.success &&
      (await Message.findOneAndDelete({ _id: id.data, relationshipId: couple.relationshipId, senderId: couple.me }));
    if (!gone) return res.status(404).json({ error: "Not found" });
    // It may have been the last thing the other person had not read.
    await quietBell({ ...couple, me: couple.partner, partner: couple.me });
    tell(couple, "chat_deleted", { _id: String(gone._id) });
    res.json({ success: true });
  })
);

export default router;
