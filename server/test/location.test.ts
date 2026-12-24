import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { call, makeCouple, start, stop, tokenFor } from "./helper";

before(() => start());
after(() => stop());

const stored = async (id: unknown) => {
  const { User } = await import("../src/models/User");
  return (await User.findById(id).lean())?.lastLocation?.lat;
};

test("nothing is stored or returned unless sharing is on, and switching off erases it", async () => {
  const { a, b } = await makeCouple("where");
  const [ana, ben] = [tokenFor(a._id), tokenFor(b._id)];
  const send = () => call("PUT", "/api/location", ana, { lat: 12.5, lng: 77.5 });
  const seenByBen = async () => (await call("GET", "/api/location/partner", ben)).body;

  assert.equal((await send()).body.stored, false);
  assert.equal(await stored(a._id), undefined);
  assert.equal((await seenByBen()).partnerSharing, false);

  await call("PUT", "/api/location/sharing", ana, { enabled: true });
  assert.equal((await send()).body.stored, true);
  assert.equal((await seenByBen()).partnerLocation.lat, 12.5);

  // Stored, but the switch decides what the partner gets
  const { User } = await import("../src/models/User");
  await User.updateOne({ _id: a._id }, { locationSharing: false });
  assert.equal((await seenByBen()).partnerLocation, null);
  await User.updateOne({ _id: a._id }, { locationSharing: true });

  for (const [path, token] of [["/api/users/me", ana], ["/api/users/me", ben], ["/api/auth/me", ana]]) {
    const res = await call("GET", path, token);
    assert.equal(res.status, 200, path);
    assert.doesNotMatch(JSON.stringify(res.body), /lastLocation|77\.5/, path);
  }

  await call("PUT", "/api/location/sharing", ana, { enabled: false });
  assert.equal(await stored(a._id), undefined);
  assert.equal((await seenByBen()).partnerLocation, null);
  assert.equal((await send()).body.stored, false);
  assert.equal(await stored(a._id), undefined);
});

test("an existing account without the field counts as off; the switch needs a boolean", async () => {
  const { a } = await makeCouple("old");
  const { User } = await import("../src/models/User");
  await User.collection.updateOne({ _id: a._id }, { $unset: { locationSharing: 1 } });
  const token = tokenFor(a._id);
  assert.equal((await call("PUT", "/api/location", token, { lat: 1, lng: 2 })).body.stored, false);
  assert.equal((await call("GET", "/api/location/partner", token)).body.sharing, false);
  assert.equal((await call("PUT", "/api/location/sharing", token, { enabled: "yes" })).status, 400);
});
