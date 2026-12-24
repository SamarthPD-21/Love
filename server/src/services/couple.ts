import { User, IUser } from "../models/User";
import { Relationship } from "../models/Relationship";

type Account = Pick<IUser, "_id" | "partnerId" | "relationshipId">;

/** Whether the relationship the account names also names the account. */
export async function isMember(me: Account): Promise<boolean> {
  return (await membersOf(me))?.includes(String(me._id)) ?? false;
}

async function membersOf(me: Account): Promise<string[] | null> {
  if (!me.relationshipId) return null;
  const relationship = await Relationship.findById(me.relationshipId).select("user1 user2").lean();
  return relationship && [String(relationship.user1), String(relationship.user2)];
}

/**
 * The person's partner, only when the link holds from both ends: the two accounts
 * point at each other, share a relationship and are both members of it.
 */
export async function linkedPartner(me: Account): Promise<IUser | null> {
  if (!me.partnerId || !me.relationshipId || String(me.partnerId) === String(me._id)) return null;
  const [partner, members] = await Promise.all([
    User.findOne({ _id: me.partnerId, partnerId: me._id, relationshipId: me.relationshipId }),
    membersOf(me),
  ]);
  if (!partner || !members) return null;
  return members.includes(String(me._id)) && members.includes(String(partner._id)) ? partner : null;
}
