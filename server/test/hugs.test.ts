import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { call, makeCouple, start, stop, tokenFor } from "./helper";

before(() => start());
// Hug notifications are written after the response; let them finish.
after(async () => {
  await delay(300);
  await stop();
});

test("20 hugs sent at once are all counted", async () => {
  const { a, b } = await makeCouple("burst");
  const token = tokenFor(a._id);

  const results = await Promise.all(Array.from({ length: 20 }, () => call("POST", "/api/users/hugs", token, {})));

  assert.deepEqual(results.map((r) => r.status), Array(20).fill(200));
  assert.deepEqual(
    results.map((r) => r.body.myHugs).sort((x, y) => x - y),
    Array.from({ length: 20 }, (_, i) => i + 1)
  );
  assert.equal((await call("GET", "/api/users/hugs", token)).body.myHugs, 20);
  assert.equal((await call("GET", "/api/users/hugs", tokenFor(b._id))).body.partnerHugs, 20);
});

test("each call adds a whole number of hugs between 1 and 50", async () => {
  const { a, b } = await makeCouple("clamp");
  await call("POST", "/api/users/hugs", tokenFor(b._id), { count: 3 });

  const cases: [unknown, number][] = [
    [undefined, 1],
    ["abc", 1],
    [0, 1],
    [-4, 1],
    [0.4, 1],
    [2.7, 2],
    ["5", 5],
    [500, 50],
  ];
  let total = 0;
  for (const [count, added] of cases) {
    total += added;
    const res = await call("POST", "/api/users/hugs", tokenFor(a._id), { count });
    assert.equal(res.status, 200);
    assert.equal(res.body.myHugs, total, `count ${JSON.stringify(count)}`);
    assert.equal(res.body.partnerHugs, 3);
  }
});

test("a batch sent again is not counted again, and its id is never returned", async () => {
  const { a, b } = await makeCouple("retry");
  const token = tokenFor(a._id);
  const batchId = "6f1c2b9e-4a3d-4c8e-9b1a-2d5e7f809a1b";
  const send = (body: object) => call("POST", "/api/users/hugs", token, body);

  const results = await Promise.all([send({ count: 4, batchId }), send({ count: 4, batchId })]);
  assert.deepEqual(results.map((r) => r.body), Array(2).fill({ success: true, myHugs: 4, partnerHugs: 0 }));
  assert.deepEqual((await send({ count: 4, batchId })).body, { success: true, myHugs: 4, partnerHugs: 0 });
  assert.equal((await send({ count: 2, batchId: "0b7e5d1c-9f2a-4b6d-8c3e-1a4f6d8b2c70" })).body.myHugs, 6);
  // The same id from the other person is their own batch.
  assert.equal((await call("POST", "/api/users/hugs", tokenFor(b._id), { batchId })).body.myHugs, 1);
  assert.equal((await send({ batchId: "not-a-uuid" })).status, 400);

  const account = await call("GET", "/api/users/me", token);
  const own = await call("GET", "/api/auth/me", token);
  assert.doesNotMatch(JSON.stringify([account.body, own.body]), /hugBatches|6f1c2b9e/);
});
