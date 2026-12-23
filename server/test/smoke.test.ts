import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { call, makeCouple, start, stop, tokenFor } from "./helper";

before(() => start());
after(stop);

test("health responds and a signed-in user is recognised", async () => {
  const { a } = await makeCouple("smoke");
  assert.equal((await call("GET", "/api/health")).status, 200);
  assert.equal((await call("GET", "/api/users/me")).status, 401);
  assert.equal((await call("GET", "/api/users/me", tokenFor(a._id))).status, 200);
});
