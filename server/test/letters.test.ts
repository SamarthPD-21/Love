import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { call, makeCouple, start, stop, tokenFor } from "./helper";

before(() => start());
// Notifications are written after the response; let them finish.
after(async () => {
  await delay(300);
  await stop();
});

test("a letter cannot be unlocked before its date; others can", async () => {
  const { a } = await makeCouple("seal");
  const token = tokenFor(a._id);
  const write = async (extra: object) =>
    (await call("POST", "/api/letters", token, { title: "t", content: "secret", ...extra })).body.data._id as string;

  const later = await write({ unlockType: "date", unlockDate: new Date(Date.now() + 86_400_000).toISOString() });
  const refused = await call("POST", `/api/letters/${later}/unlock`, token);
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /unlock date/);
  const still = (await call("GET", `/api/letters/${later}`, token)).body.data;
  assert.equal(still.isUnlocked, false);
  assert.notEqual(still.content, "secret");

  for (const extra of [{ unlockType: "manual" }, { unlockType: "date", unlockDate: "2000-01-01" }]) {
    const res = await call("POST", `/api/letters/${await write(extra)}/unlock`, token);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.content, "secret");
  }
});
