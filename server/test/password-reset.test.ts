import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { User } from "../src/models/User";

type Mail = { to: { email: string }[]; textContent: string };
let mails: Mail[] = [];
let mailStatus = 201;
const realFetch = globalThis.fetch;

before(async () => {
  await start();
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (!String(url).startsWith("https://api.brevo.com/")) return realFetch(url, init);
    mails.push(JSON.parse(String(init?.body)));
    return new Response("{}", { status: mailStatus });
  }) as typeof fetch;
});
after(async () => {
  globalThis.fetch = realFetch;
  await stop();
});
beforeEach(() => {
  mails = [];
  mailStatus = 201;
  process.env.APP_URL = "https://love.example.test";
  process.env.MAIL_FROM = "Home <home@example.test>";
  process.env.BREVO_API_KEY = "test";
});

const forgot = (email: string) => call("POST", "/api/auth/forgot-password", undefined, { email });
const reset = (email: string, code: string, newPassword = "brand-new") =>
  call("POST", "/api/auth/reset-password", undefined, { email, code, newPassword });

test("an emailed link resets the password once", async () => {
  const { a } = await makeCouple("mail");
  assert.equal((await forgot(a.email)).status, 200);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to[0].email, a.email);

  const link = new URL(mails[0].textContent.match(/https:\S+/)![0]);
  assert.equal(link.origin + link.pathname, "https://love.example.test/reset-password");
  assert.equal(link.searchParams.get("email"), a.email);
  const token = link.searchParams.get("token")!;

  assert.equal((await reset(a.email, token)).status, 200);
  assert.equal((await call("POST", "/api/auth/login", undefined, { email: a.email, password: "brand-new" })).status, 200);
  assert.equal((await reset(a.email, token, "another-one")).status, 400);
});

test("the answer never reveals whether an account exists, even when sending fails", async (t) => {
  t.mock.method(console, "error", () => {});
  const { a } = await makeCouple("hidden");
  mailStatus = 500;
  const known = await forgot(a.email);
  const unknown = await forgot("nobody@example.test");
  assert.deepEqual(known, unknown);
  assert.equal(mails.length, 1);
});

test("without email set up, people are pointed to their partner", async (t) => {
  t.mock.method(console, "error", () => {});
  delete process.env.BREVO_API_KEY;
  const res = await forgot("anyone@example.test");
  assert.equal(res.status, 503);
  assert.match(res.body.error, /partner/);
});

test("a partner's code works, and expires", async () => {
  const { a, b } = await makeCouple("code");
  const issue = async () => (await call("POST", "/api/auth/partner-reset-code", tokenFor(b._id))).body.code as string;
  const first = await issue();
  await User.updateOne({ _id: a._id }, { resetCodeExpires: new Date(Date.now() - 1) });
  assert.equal((await reset(a.email, first)).status, 400);
  assert.equal((await reset(a.email, (await issue()).toLowerCase())).status, 200);
});

test("five wrong guesses use up a code", async () => {
  const { a, b } = await makeCouple("guess");
  const { code } = (await call("POST", "/api/auth/partner-reset-code", tokenFor(b._id))).body;
  for (let i = 0; i < 5; i++) assert.equal((await reset(a.email, "WRONG234")).status, 400);
  assert.equal((await reset(a.email, code)).status, 400);
});
