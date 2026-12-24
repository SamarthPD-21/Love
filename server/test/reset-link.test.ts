import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { call, makeCouple, start, stop } from "./helper";
import { User } from "../src/models/User";

// Apart from the other account tests: sign-in requests are limited per address.
const realFetch = globalThis.fetch;
let mail = "";

before(async () => {
  process.env.APP_URL = "https://love.example.test";
  process.env.MAIL_FROM = "Home <home@example.test>";
  process.env.BREVO_API_KEY = "test";
  await start();
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.brevo.com/")) return realFetch(url, init);
    mail = JSON.parse(String(init?.body)).textContent;
    return new Response("{}", { status: 201 });
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await stop();
});

test("wrong guesses use up the partner's code but not an emailed link", async () => {
  const { a } = await makeCouple("guesser");
  const reset = (code: string) =>
    call("POST", "/api/auth/reset-password", undefined, { email: a.email, code, newPassword: "brand-new" });
  await call("POST", "/api/auth/forgot-password", undefined, { email: a.email });
  await User.updateOne(
    { _id: a._id },
    { resetCodeHash: "0".repeat(64), resetCodeExpires: new Date(Date.now() + 60_000) },
  );
  for (let i = 0; i < 6; i++) assert.equal((await reset("WRONG234")).status, 400);
  assert.equal((await User.findById(a._id))!.resetCodeAttempts, 5);
  const token = new URL(mail.match(/https?:\S+/)![0]).searchParams.get("token")!;
  assert.equal((await reset(token)).status, 200);
});
