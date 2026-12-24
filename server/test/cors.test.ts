import { test } from "node:test";
import assert from "node:assert/strict";

test("in production the live site is allowed even when CLIENT_ORIGIN names another", async () => {
  process.env.NODE_ENV = "production";
  process.env.CLIENT_ORIGIN = "https://other.example.test/";
  const { isOriginAllowed } = await import("../src/config/env");
  assert.equal(isOriginAllowed("https://mylove-s5ea.onrender.com"), true);
  assert.equal(isOriginAllowed("https://love-weld-seven.vercel.app"), true);
  assert.equal(isOriginAllowed("https://other.example.test"), true);
  assert.equal(isOriginAllowed("https://stranger.example.test"), false);
});
