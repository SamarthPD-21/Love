import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { Memory } from "../src/models/Memory";
import { Gratitude } from "../src/models/Gratitude";

before(() => start());
after(stop);

test("a like and a favourite are set to the value sent, and still flip without one", async () => {
  const { a, relationship } = await makeCouple("switches");
  const token = tokenFor(a._id);
  const owned = { relationshipId: relationship._id, userId: a._id, uploadedBy: a._id, createdBy: a._id };
  const memory = await Memory.collection.insertOne({ ...owned, title: "m", photos: [], date: new Date(), favorite: false });
  const thanks = await Gratitude.create({ ...owned, content: "tea" });

  const favorite = async (body: object) =>
    (await call("POST", `/api/memories/${memory.insertedId}/favorite`, token, body)).body.data?.favorite;
  const likes = async (body: object) =>
    (await call("POST", `/api/gratitude/${thanks._id}/like`, token, body)).body.data?.likes.length;

  assert.deepEqual([await favorite({ favorite: true }), await favorite({ favorite: true })], [true, true]);
  assert.deepEqual([await favorite({}), await favorite({}), await favorite({ favorite: false })], [false, true, false]);
  assert.deepEqual([await likes({ liked: true }), await likes({ liked: true })], [1, 1]);
  assert.deepEqual([await likes({}), await likes({}), await likes({ liked: false })], [0, 1, 0]);
});
