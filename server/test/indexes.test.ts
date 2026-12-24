import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { start, stop } from "./helper";
import { ensureIndexes } from "../src/config/indexes";

before(() => start());
after(stop);

const unique = async (collection: string) =>
  (await mongoose.connection.db!.collection(collection).indexes()).filter((index) => index.unique).length;

test("the unique indexes exist once startup has waited for them", async () => {
  await ensureIndexes();
  for (const name of ["users", "relationships", "studytasks", "practicehandles", "practicesolves", "practicetargets"]) {
    assert.ok(await unique(name), name);
  }
});

test("a model whose indexes cannot be built is named, and startup goes on", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  const { User } = await import("../src/models/User");
  t.mock.method(User, "init", async () => {
    throw new Error("duplicate key");
  });
  await ensureIndexes();
  assert.equal(logged.mock.callCount(), 1);
  assert.match(String(logged.mock.calls[0].arguments[0]), /\bUser\b/);
});
