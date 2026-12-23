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
