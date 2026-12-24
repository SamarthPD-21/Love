import { StudyFocus } from "../src/models/StudyFocus";
import { after, before, mock, test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { call, makeCouple, start, stop, tokenFor } from "./helper";
import { runImport } from "../scripts/import-duo/run";
import { addDays, studyToday } from "../src/services/studyDay";
import { syncDeps, syncIdle } from "../src/services/judges/sync";
import { StudyTrack } from "../src/models/StudyTrack";
import { StudyTask } from "../src/models/StudyTask";
import { PracticeHandle, PLATFORMS } from "../src/models/PracticeHandle";
import { PracticeSolve } from "../src/models/PracticeSolve";
import { PracticeContest, PracticeFeed } from "../src/models/PracticeContest";
import { PracticePlan } from "../src/models/PracticePlan";
import { PracticeTarget } from "../src/models/PracticeTarget";
import { Countdown } from "../src/models/Countdown";
import { Dream } from "../src/models/Dream";
import { Message } from "../src/models/Message";
import { Notification } from "../src/models/Notification";
import { StudyNote } from "../src/models/StudyNote";
import { StudyBlock, StudyCheckin, StudyClass } from "../src/models/StudyWeek";

const MODELS = [StudyTrack, StudyTask, PracticeHandle, PracticeSolve, PracticeContest, PracticePlan, PracticeTarget, Message];

const root = mkdtempSync(path.join(tmpdir(), "duo-import-"));
const schema = readFileSync(path.join(__dirname, "fixtures/duo-schema-v7.sql"), "utf8");
let files = 0;
let tags = 0;

syncDeps.fetcher = async (url) => {
  throw new Error("Unexpected request " + url);
};

before(async () => {
  await start();
  await Promise.all(MODELS.map((model) => (model as any).init()));
});
after(async () => {
  await syncIdle();
  await stop();
  rmSync(root, { recursive: true, force: true });
});

const DAY = studyToday();
const NOW = Date.now();
const HANDLED_AT = NOW - 10 * 86_400_000;
const DONE_AT = NOW - 3_600_000;

type Seed = (db: DatabaseSync) => void;

/** A made-up planner database. Ids of contests carry `n` so tests do not share them. */
function duoFile(extra?: Seed, { version = 7, wal = false } = {}) {
  const n = ++files;
  const folder = path.join(root, `copy${n}`);
  mkdirSync(folder);
  const file = path.join(folder, "copy.db");
  const db = new DatabaseSync(file);
  if (wal) db.exec("PRAGMA journal_mode=WAL");
  db.exec(schema);
  db.exec(`PRAGMA user_version=${version}`);
  const run = (sql: string, ...values: any[]) => db.prepare(sql).run(...values);
  for (const [id, target] of [["samu", 5], ["sansu", 2]] as const) {
    run("INSERT INTO people(id,salt,hash,target) VALUES(?,zeroblob(16),zeroblob(64),?)", id, target);
  }
  run("INSERT INTO meta VALUES('timezone','Asia/Kolkata')");
  run("INSERT INTO tracks(id,user_id,name,emoji,color,sort) VALUES(1,'samu','DSA','x','#111111',0)");
  run("INSERT INTO tracks(id,user_id,name,sort) VALUES(2,'sansu','College',1)");
  const task = (
    id: number,
    user: string,
    title: string,
    { track = null as number | null, date = DAY, pinned = 0, sort = 0, done = 0 } = {},
  ) =>
    run(
      `INSERT INTO tasks(id,user_id,date,title,track_id,est_minutes,priority,pinned,sort,done,done_at,created_at)
       VALUES(?,?,?,?,?,40,1,?,?,?,?,?)`,
      id, user, date, title, track, pinned, sort, done, done ? DONE_AT : null, NOW - 86_400_000,
    );
  task(1, "samu", "pin second", { track: 1, pinned: 1, sort: 2 });
  task(2, "samu", "pin first", { pinned: 1, sort: 1 });
  task(3, "samu", "finished", { track: 1, pinned: 1, done: 1 });
  task(4, "sansu", "her reading", { track: 2 });

  for (const user of ["samu", "sansu"]) {
    run("INSERT INTO judge_handles VALUES(?,'leetcode',?,?)", user, `${user}_lc`, HANDLED_AT);
    run(
      `INSERT INTO judge_stats(user_id,platform,fetched_at,ok,solved,easy,medium,hard,last_good_at)
       VALUES(?,'leetcode',?,1,120,60,50,10,?)`,
      user, NOW - 1000, NOW - 1000,
    );
    run(
      "INSERT INTO judge_solves VALUES(?,'leetcode',?,?,?,'Easy',?,?)",
      user, `${user}-sum`, `${user} sum`, "https://leetcode.com/problems/two-sum/", NOW, DAY,
    );
  }
  run("INSERT INTO contests VALUES(?,'codeforces','Round','https://codeforces.com/contests/1',?,7200,?)",
    `cf:${n}`, NOW + 86_400_000, NOW);
  run("INSERT INTO contest_plans VALUES('sansu',?)", `cf:${n}`);
  run("INSERT INTO notes(title,body,pinned,version,created_by,updated_by,created_at,updated_at) VALUES('secretnote','secretbody',0,1,'samu','samu',1,1)");
  run("INSERT INTO intentions VALUES('sansu',?,'secretmission')", DAY);
  const focus = (id: number, user: string, taskId: number | null, minutes: number) =>
    run(
      "INSERT INTO focus(id,user_id,track_id,task_id,date,minutes,note,created_at,request_id) VALUES(?,?,?,?,?,?,?,?,?)",
      id, user, user === "samu" ? 1 : null, taskId, DAY, minutes, `secretfocus${id}`, NOW - 5000 + id,
      `00000000-0000-4000-8000-00000000000${id}`,
    );
  focus(1, "samu", 1, 25);
  focus(2, "sansu", null, 40);
  extra?.(db);
  db.close();
  return file;
}

async function couple() {
  const { a, b } = await makeCouple(`duo${++tags}`);
  return { a, b, samu: a.email, sansu: b.email };
}

async function importInto(dbPath: string, people: { samu: string; sansu: string }, apply = true) {
  const lines: string[] = [];
  const result = await runImport({ dbPath, samu: people.samu, sansu: people.sansu, apply, log: (l) => lines.push(l) });
  return { ...result, out: lines.join("\n") };
}

const owned = async (userId: unknown) => {
  const counts = await Promise.all(
    [StudyTrack, StudyTask, PracticeHandle, PracticeSolve, PracticePlan, PracticeTarget].map((model: any) =>
      model.countDocuments({ userId }),
    ),
  );
  return counts.join(",");
};

test("a dry run reports what it would add and writes nothing", async () => {
  const p = await couple();
  const file = duoFile();
  const result = await importInto(file, p, false);
  assert.equal(result.ok, true);
  assert.equal(await owned(p.a._id), "0,0,0,0,0,0");
  assert.equal(await owned(p.b._id), "0,0,0,0,0,0");
  assert.equal(await PracticeContest.countDocuments({ _id: `cf:${files}` }), 0);
  assert.deepEqual(result.counts.samu.tasks, { found: 3, added: 3, present: 0, skipped: 0 });
  assert.deepEqual(result.counts.sansu.tasks, { found: 1, added: 1, present: 0, skipped: 0 });
  assert.match(result.out, /would add/);
  assert.match(result.out, /ana/);
  assert.match(result.out, /notes: found 1, would add 1/);
  assert.match(result.out, /intentions: 1/);
  assert.doesNotMatch(result.out, /@|secret|pin first|her reading/);
  assert.deepEqual(readdirSync(path.dirname(file)), ["copy.db"]);
});

test("apply puts each person's records on their own account", async () => {
  const p = await couple();
  const result = await importInto(duoFile(), p);
  assert.equal(result.ok, true, result.out);
  assert.deepEqual(result.mismatches, []);
  assert.equal(await owned(p.a._id), "1,3,1,1,0,1");
  assert.equal(await owned(p.b._id), "1,1,1,1,1,1");
  assert.match(result.out, /Reconciliation: .*0 mismatches/);

  const samuTrack = await StudyTrack.findOne({ userId: p.a._id }).lean();
  assert.deepEqual([samuTrack!.name, samuTrack!.legacyId, samuTrack!.color], ["DSA", "duo:1", "#111111"]);
  const finished = await StudyTask.findOne({ userId: p.a._id, legacyId: "duo:3" }).lean();
  assert.equal(finished!.done, true);
  assert.equal(finished!.doneAt!.getTime(), DONE_AT);
  assert.equal(finished!.pinned, false);
  assert.equal(finished!.pinSlot, undefined);
  assert.equal(String(finished!.trackId), String(samuTrack!._id));
  const hers = await StudyTask.findOne({ userId: p.b._id }).lean();
  assert.equal(hers!.title, "her reading");
  assert.equal(String(hers!.trackId), String((await StudyTrack.findOne({ userId: p.b._id }))!._id));
  assert.equal((await PracticeTarget.findOne({ userId: p.a._id }))!.target, 5);
  assert.equal((await PracticeTarget.findOne({ userId: p.b._id }))!.target, 2);
  const handle = await PracticeHandle.findOne({ userId: p.a._id }).lean();
  assert.equal(handle!.handle, "samu_lc");
  assert.equal(handle!.since.getTime(), HANDLED_AT);
  assert.equal(handle!.solved, 120);
  assert.equal(handle!.ok, true);
  const contest = await PracticeContest.findById(`cf:${files}`).lean();
  assert.equal(contest!.startsAt.getTime(), NOW + 86_400_000);
  assert.equal(contest!.durationS, 7200);
});

test("imported tasks and solves show on the study screens", async () => {
  const p = await couple();
  await importInto(duoFile(), p);
  await PracticeHandle.updateMany({ userId: { $in: [p.a._id, p.b._id] } }, { $set: { attemptAt: new Date() } });
  for (const platform of PLATFORMS) {
    await PracticeFeed.updateOne({ _id: platform }, { $set: { attemptedAt: new Date() } }, { upsert: true });
  }
  const token = tokenFor(p.a._id);
  const today = (await call("GET", "/api/study/today", token)).body.data;
  assert.deepEqual(today.me.tasks.map((t: any) => t.title), ["pin first", "pin second", "finished"]);
  assert.deepEqual(today.partner.tasks.map((t: any) => t.title), ["her reading"]);
  assert.equal(today.me.tracks[0].name, "DSA");
  const practice = (await call("GET", "/api/study/practice", token)).body.data;
  assert.equal(practice.syncing, false);
  assert.equal(practice.me.target, 5);
  assert.deepEqual(practice.me.todaySolves.map((s: any) => s.title), ["samu sum"]);
  assert.deepEqual(practice.partner.todaySolves.map((s: any) => s.title), ["sansu sum"]);
  assert.equal(practice.me.handles[0].solved, 120);
});

test("running again adds nothing and keeps changes made since", async () => {
  const p = await couple();
  const file = duoFile();
  await importInto(file, p);
  await StudyTask.updateOne({ userId: p.a._id, legacyId: "duo:2" }, { $set: { title: "renamed here" } });
  await StudyTrack.updateOne({ userId: p.a._id }, { $set: { name: "Algorithms" } });
  await PracticeTarget.updateOne({ userId: p.a._id }, { $set: { target: 9 } });
  await PracticeHandle.updateOne({ userId: p.a._id }, { $set: { solved: 500 } });
  const before = await owned(p.a._id);
  const again = await importInto(file, p);
  assert.equal(again.ok, true, again.out);
  assert.equal(await owned(p.a._id), before);
  assert.deepEqual(again.counts.samu.tasks, { found: 3, added: 0, present: 3, skipped: 0 });
  assert.deepEqual(again.counts.samu.solves, { found: 1, added: 0, present: 1, skipped: 0 });
  assert.equal((await StudyTask.findOne({ userId: p.a._id, legacyId: "duo:2" }))!.title, "renamed here");
  assert.equal((await StudyTrack.findOne({ userId: p.a._id }))!.name, "Algorithms");
  assert.equal((await PracticeTarget.findOne({ userId: p.a._id }))!.target, 9);
  assert.equal((await PracticeHandle.findOne({ userId: p.a._id }))!.solved, 500);
  assert.match(again.out, /deleted in Love/);
});

test("a run after a partial one fills in the rest", async () => {
  const p = await couple();
  const file = duoFile();
  await importInto(file, p);
  await StudyTask.deleteOne({ userId: p.a._id, legacyId: "duo:1" });
  await PracticeSolve.deleteMany({ userId: p.a._id });
  const again = await importInto(file, p);
  assert.equal(again.ok, true, again.out);
  assert.equal(await owned(p.a._id), "1,3,1,1,0,1");
  const restored = await StudyTask.findOne({ userId: p.a._id, legacyId: "duo:1" }).lean();
  const other = await StudyTask.findOne({ userId: p.a._id, legacyId: "duo:2" }).lean();
  assert.notEqual(restored!.pinSlot, other!.pinSlot);
  assert.equal(restored!.pinned, true);
});

test("pins that do not fit are imported unpinned and reported", async () => {
  const p = await couple();
  for (const slot of [0, 1]) {
    await StudyTask.create({ userId: p.a._id, date: DAY, title: "love pin", pinned: true, pinSlot: slot, pinnedAt: new Date(NOW - 1000) });
  }
  const result = await importInto(duoFile(), p);
  assert.equal(result.ok, true, result.out);
  const first = await StudyTask.findOne({ userId: p.a._id, legacyId: "duo:2" }).lean();
  const second = await StudyTask.findOne({ userId: p.a._id, legacyId: "duo:1" }).lean();
  assert.deepEqual([first!.pinned, first!.pinSlot], [true, 2]);
  assert.deepEqual([second!.pinned, second!.pinSlot, second!.pinnedAt], [false, undefined, null]);
  assert.match(result.out, /task duo:1: .*unpinned/);
});

test("a different handle in Love is kept and that platform is left alone", async () => {
  const p = await couple();
  await PracticeHandle.create({ userId: p.a._id, platform: "leetcode", handle: "new_name", since: new Date(NOW) });
  const result = await importInto(duoFile(), p);
  assert.equal(result.ok, true, result.out);
  const handle = await PracticeHandle.findOne({ userId: p.a._id }).lean();
  assert.deepEqual([handle!.handle, handle!.solved, handle!.since.getTime()], ["new_name", null, NOW]);
  assert.equal(await PracticeSolve.countDocuments({ userId: p.a._id }), 0);
  assert.equal(await PracticeSolve.countDocuments({ userId: p.b._id }), 1);
  assert.deepEqual(result.counts.samu.handles, { found: 1, added: 0, present: 0, skipped: 1 });
  assert.deepEqual(result.counts.samu.stats, { found: 1, added: 0, present: 0, skipped: 1 });
  assert.deepEqual(result.counts.samu.solves, { found: 1, added: 0, present: 0, skipped: 1 });
});

test("the same handle set later in Love still shows the earlier history", async () => {
  const p = await couple();
  await PracticeHandle.create({ userId: p.a._id, platform: "leetcode", handle: "Samu_LC", since: new Date(NOW + 1000) });
  const result = await importInto(duoFile(), p);
  assert.equal(result.ok, true, result.out);
  const handle = await PracticeHandle.findOne({ userId: p.a._id }).lean();
  assert.deepEqual([handle!.handle, handle!.since.getTime(), handle!.solved], ["Samu_LC", HANDLED_AT, null]);
  assert.equal(await PracticeSolve.countDocuments({ userId: p.a._id }), 1);
  assert.match(result.out, /history start/);
});

test("CodeChef estimates that Love already counts itself are not added twice", async () => {
  const p = await couple();
  await PracticeHandle.create({ userId: p.a._id, platform: "codechef", handle: "chef", since: new Date(NOW - 5000), lastGoodAt: new Date(NOW), highWater: 10 });
  const file = duoFile((db) => {
    db.prepare("INSERT INTO judge_handles VALUES('samu','codechef','chef',?)").run(HANDLED_AT);
    const add = db.prepare("INSERT INTO judge_solves VALUES('samu','codechef',?,'CodeChef problem',NULL,NULL,?,?)");
    add.run("delta:1:1", NOW - 6000, DAY);
    add.run("delta:2:1", NOW - 4000, DAY);
    // The planner's two estimates reached totals 10 and 11.
    db.prepare("INSERT INTO judge_stats(user_id,platform,fetched_at,ok,solved,last_good_at,high_water) VALUES('samu','codechef',?,1,11,?,11)").run(NOW - 3000, NOW - 3000);
  });
  const result = await importInto(file, p);
  assert.equal(result.ok, true, result.out);
  const keys = (await PracticeSolve.find({ userId: p.a._id, platform: "codechef" }).lean()).map((s) => s.problemKey);
  assert.deepEqual(keys, ["delta:1:1"]);
});

test("accounts that are not two partners are refused before any write", async () => {
  const p = await couple();
  const other = await couple();
  const file = duoFile();
  for (const people of [
    { samu: p.samu, sansu: other.sansu },
    { samu: p.samu, sansu: p.samu },
    { samu: p.samu, sansu: "nobody@example.test" },
  ]) {
    await assert.rejects(importInto(file, people), (error: Error) => !error.message.includes("@"));
  }
  assert.equal(await owned(p.a._id), "0,0,0,0,0,0");
  assert.equal(await owned(other.b._id), "0,0,0,0,0,0");
});

test("swapping the two people after an import is refused", async () => {
  const p = await couple();
  const file = duoFile();
  await importInto(file, p);
  const before = [await owned(p.a._id), await owned(p.b._id)];
  await assert.rejects(importInto(file, { samu: p.sansu, sansu: p.samu }), /other way round/);
  assert.deepEqual([await owned(p.a._id), await owned(p.b._id)], before);
});

test("only a safe copy of a version 7 database is read", async () => {
  const p = await couple();
  await assert.rejects(importInto(duoFile(undefined, { version: 6 }), p), /version 6.*version 7/s);
  await assert.rejects(importInto(path.join(root, "missing.db"), p), /No database file/);

  const busy = duoFile();
  writeFileSync(path.join(path.dirname(busy), "planner.db-wal"), "");
  await assert.rejects(importInto(busy, p), /copy/i);
  const link = path.join(root, "link.db");
  symlinkSync(busy, link);
  await assert.rejects(importInto(link, p), /copy/i);

  const unmerged = duoFile();
  writeFileSync(`${unmerged}-wal`, "x");
  await assert.rejects(importInto(unmerged, p), /copy/i);

  const app = path.join(root, "app");
  mkdirSync(path.join(app, "server", "db"), { recursive: true });
  mkdirSync(path.join(app, "data", "backups"), { recursive: true });
  writeFileSync(path.join(app, "server", "db", "schema.ts"), "");
  writeFileSync(path.join(app, "data", "planner.db"), "");
  await assert.rejects(importInto(path.join(app, "data", "planner.db"), p), /copy/i);
  assert.equal(await owned(p.a._id), "0,0,0,0,0,0");

  const wal = duoFile(undefined, { wal: true });
  assert.equal((await importInto(wal, p, false)).ok, true);
  assert.deepEqual(readdirSync(path.dirname(wal)), ["copy.db"]);
});

test("a record that did not land is reported as a mismatch", async () => {
  const p = await couple();
  const lost = mock.method(PracticeSolve, "create", async () => undefined);
  try {
    const result = await importInto(duoFile(), p);
    assert.equal(result.ok, false);
    assert.equal(result.mismatches.length, 2);
    assert.match(result.out, /2 mismatches/);
  } finally {
    lost.mock.restore();
  }
});

test("cheers become chat messages once, with their times and whether they were read", async () => {
  const p = await couple();
  const file = duoFile((db) => {
    const add = db.prepare("INSERT INTO cheers(from_user,to_user,message,created_at,seen) VALUES(?,?,?,?,?)");
    add.run("samu", "sansu", "made-up cheer one", DONE_AT, 1);
    add.run("sansu", "samu", "made-up cheer two", DONE_AT + 1000, 0);
  });

  const dry = await importInto(file, p, false);
  assert.deepEqual(dry.counts.samu.cheers, { found: 1, added: 1, present: 0, skipped: 0 });
  assert.equal(await Message.countDocuments({ relationshipId: p.a.relationshipId }), 0);
  assert.doesNotMatch(dry.out, /made-up cheer/);

  const first = await importInto(file, p);
  assert.equal(first.ok, true, first.out);
  const stored = await Message.find({ relationshipId: p.a.relationshipId }).sort({ createdAt: 1 }).lean();
  assert.deepEqual(
    stored.map((m) => [String(m.senderId), m.text, m.createdAt.getTime(), m.seenAt?.getTime() ?? null, m.importKey]),
    [
      [String(p.a._id), "made-up cheer one", DONE_AT, DONE_AT, "duo:1"],
      [String(p.b._id), "made-up cheer two", DONE_AT + 1000, null, "duo:2"],
    ],
  );
  assert.equal(await Notification.countDocuments({ relationshipId: p.a.relationshipId }), 0);

  const again = await importInto(file, p);
  assert.equal(again.ok, true, again.out);
  assert.deepEqual(again.counts.samu.cheers, { found: 1, added: 0, present: 1, skipped: 0 });
  assert.equal(await Message.countDocuments({ relationshipId: p.a.relationshipId }), 2);
});

test("the command leaves the database untouched unless told to apply", async () => {
  const name = "clitest";
  const db = mongoose.connection.useDb(name).db!;
  const [a, b, rel] = [0, 1, 2].map(() => new mongoose.Types.ObjectId());
  await db.collection("users").insertMany(
    [[a, b, "ana"], [b, a, "ben"]].map(([_id, partnerId, who]) => ({
      _id: _id as mongoose.Types.ObjectId, partnerId, relationshipId: rel, name: who, email: `${who}@cli.test`,
    })),
  );
  await db.collection("relationships").insertOne({ _id: rel, user1: a, user2: b, inviteCode: "cli", status: "active" });
  const { host, port } = mongoose.connection;
  const shape = async () => {
    const collections = (await db.listCollections().toArray()).map((c) => c.name).sort();
    return Promise.all(collections.map(async (c) => [c, (await db.collection(c).indexes()).length]));
  };
  const file = duoFile();
  const cli = (...extra: string[]) =>
    new Promise<{ code: number; out: string }>((done) => {
      execFile(
        process.execPath,
        [
          "--import", pathToFileURL(require.resolve("tsx")).href,
          path.resolve(__dirname, "../scripts/import-duo.ts"),
          "--db", file, "--samu", "ana@cli.test", "--sansu", "ben@cli.test", ...extra,
        ],
        // Run away from the server folder so no settings file is picked up.
        { cwd: root, env: { PATH: process.env.PATH, MONGODB_URI: `mongodb://${host}:${port}/${name}` } },
        (error, stdout, stderr) => done({ code: error ? Number(error.code) : 0, out: stdout + stderr }),
      );
    });

  const before = await shape();
  const dry = await cli();
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.out, /Dry run/);
  assert.deepEqual(await shape(), before);

  const applied = await cli("--apply");
  assert.equal(applied.code, 0, applied.out);
  assert.equal(await db.collection("studytasks").countDocuments(), 4);
  assert.ok((await db.collection("studytasks").indexes()).length > 4);

  const bad = await cli("--unknown");
  assert.notEqual(bad.code, 0);
});

for (const [what, change] of [
  ["renamed", { handle: "someone_else" }],
  ["connected afresh", { since: new Date(NOW + 60_000) }],
] as const) {
  test(`a handle ${what} during the import gets none of the old solves`, async (t) => {
    const p = await couple();
    await PracticeHandle.create({ userId: p.a._id, platform: "leetcode", handle: "samu_lc", since: new Date(NOW) });
    const prepare = PracticeSolve.createIndexes.bind(PracticeSolve);
    t.mock.method(PracticeSolve, "createIndexes", async () => {
      await prepare();
      await PracticeHandle.updateOne({ userId: p.a._id, platform: "leetcode" }, { $set: change });
    });
    const result = await importInto(duoFile(), p);

    assert.equal(result.ok, false);
    assert.equal(result.mismatches.length, 1, result.out);
    assert.match(result.mismatches[0], /samu leetcode: the handle changed/);
    assert.equal(await PracticeSolve.countDocuments({ userId: p.a._id }), 0);
    assert.equal(await PracticeSolve.countDocuments({ userId: p.b._id }), 1);
    assert.deepEqual(result.counts.samu.solves, { found: 1, added: 0, present: 0, skipped: 1 });
    // Its history start is not moved either.
    const handle = (await PracticeHandle.findOne({ userId: p.a._id }).lean())!;
    assert.equal(handle.since.getTime(), "since" in change ? change.since.getTime() : NOW);
  });
}

test("records that now differ from the planner are reported and left alone", async () => {
  const p = await couple();
  const file = duoFile();
  assert.equal((await importInto(file, p)).differs, 0);
  await StudyTask.updateOne({ userId: p.a._id, legacyId: "duo:2" }, { $set: { title: "renamed here" } });
  await StudyTask.updateOne({ userId: p.a._id, legacyId: "duo:3" }, { $set: { done: false, doneAt: null } });
  await StudyTrack.updateOne({ userId: p.a._id }, { $set: { name: "Algorithms" } });
  const again = await importInto(file, p);
  assert.equal(again.ok, true, again.out);
  assert.equal(again.differs, 3);
  assert.match(again.out, /task duo:2, task duo:3: differs, Love's version kept|task duo:3, task duo:2: differs, Love's version kept/);
  assert.match(again.out, /track duo:1: differs, Love's version kept/);
  assert.doesNotMatch(again.out, /renamed here|Algorithms|pin first/);
  assert.equal((await StudyTask.findOne({ userId: p.a._id, legacyId: "duo:2" }))!.title, "renamed here");
});

test("a solve's day follows the study zone, not the planner's", async () => {
  const p = await couple();
  const file = duoFile((db) => {
    db.prepare("UPDATE judge_solves SET date='2000-01-01', solved_at=? WHERE user_id='samu'").run(
      Date.parse("2026-03-10T18:45:00Z"),
    );
    db.prepare("UPDATE tasks SET date='2026-03-10' WHERE id=2").run();
  });
  assert.equal((await importInto(file, p)).ok, true);
  assert.equal((await PracticeSolve.findOne({ userId: p.a._id }))!.date, "2026-03-11");
  assert.equal((await StudyTask.findOne({ userId: p.a._id, legacyId: "duo:2" }))!.date, "2026-03-10");
});

test("a Node without SQLite is told so before anything else happens", async () => {
  const out = await new Promise<{ code: number; text: string }>((done) => {
    execFile(
      process.execPath,
      [
        "--no-experimental-sqlite",
        "--import", pathToFileURL(require.resolve("tsx")).href,
        path.resolve(__dirname, "../scripts/import-duo.ts"),
      ],
      { cwd: root, env: { PATH: process.env.PATH } },
      (error, stdout, stderr) => done({ code: error ? Number(error.code) : 0, text: stdout + stderr }),
    );
  });
  assert.equal(out.code, 1);
  assert.match(out.text, /^Import failed: .*Node 22\.13 or newer/);
  assert.doesNotMatch(out.text, /\n\s+at /);
});

test("goals, milestones and deadlines come over once, with their dates and state", async () => {
  const p = await couple();
  const created = Date.parse("2025-02-03T04:05:00Z");
  const file = duoFile((db) => {
    const run = (sql: string, ...values: any[]) => db.prepare(sql).run(...values);
    run("INSERT INTO goals VALUES(1,'samu',1,'Crack DSA','plan','2030-05-01','active',?)", created);
    run("INSERT INTO goals VALUES(2,'sansu',NULL,'Old goal','',NULL,'done',?)", created);
    run("INSERT INTO milestones VALUES(1,1,'Graphs',0,1)");
    run("INSERT INTO milestones VALUES(2,1,'Arrays',1,0)");
    run("INSERT INTO deadlines VALUES(1,'Exam','2030-03-04','both','hall 2',1)");
    run("INSERT INTO deadlines VALUES(2,'Form','2025-01-01','sansu','',0)");
  });
  const before = await Notification.countDocuments();

  const dry = await importInto(file, p, false);
  assert.deepEqual(dry.counts.samu.goals, { found: 1, added: 1, present: 0, skipped: 0 });
  assert.deepEqual(dry.counts.samu.milestones, { found: 2, added: 2, present: 0, skipped: 0 });
  assert.deepEqual(dry.counts.shared.deadlines, { found: 1, added: 1, present: 0, skipped: 0 });
  assert.equal(await Dream.countDocuments({ userId: p.a._id }), 0);

  const real = await importInto(file, p);
  assert.equal(real.ok, true, real.out);
  const goal = (await Dream.findOne({ userId: p.a._id }))!;
  assert.equal(goal.createdAt.getTime(), created);
  assert.equal(goal.targetDate!.toISOString().slice(0, 10), "2030-05-01");
  assert.ok(goal.trackId);
  assert.deepEqual(goal.milestones!.map((m) => [m.title, m.done, m.sort]), [["Arrays", true, 0], ["Graphs", false, 1]]);
  assert.equal((await Dream.findOne({ userId: p.b._id }))!.isCompleted, true);
  const exam = (await Countdown.findOne({ relationshipId: goal.relationshipId, title: "Exam" }))!;
  assert.deepEqual([exam.day, exam.who, exam.isEstimate, exam.description], ["2030-03-04", null, true, "hall 2"]);
  const form = (await Countdown.findOne({ relationshipId: goal.relationshipId, title: "Form" }))!;
  assert.equal(String(form.who), String(p.b._id));
  assert.equal(await Notification.countDocuments(), before);

  const again = await importInto(file, p);
  assert.equal(again.ok, true, again.out);
  assert.equal(Object.values(again.counts).flatMap((t) => Object.values(t)).reduce((n, c) => n + c.added, 0), 0);
  assert.equal(await Dream.countDocuments({ relationshipId: goal.relationshipId }), 2);
  assert.equal(await Countdown.countDocuments({ relationshipId: goal.relationshipId }), 2);
});

const weekSeed: Seed = (db) => {
  const run = (sql: string, ...values: any[]) => db.prepare(sql).run(...values);
  run("INSERT INTO checkins VALUES('samu',?,4,2,3.5,'  secretwin\n','secretblock','')", DAY);
  run("INSERT INTO checkins VALUES('sansu',?,1,5,0,'','','secretnext')", DAY);
  run("INSERT INTO classes VALUES(1,'OS',3,'09:00','10:30','Room 2','both','',?,?)", "samu", NOW);
  run("INSERT INTO classes VALUES(2,'Lab',5,'14:00','16:00','','sansu','bring notes','sansu',?)", NOW);
  run("INSERT INTO blocks VALUES(1,'samu',?,'18:00','19:00','Trees',1,'dsa',1,?)", DAY, NOW);
};

test("check-ins, classes and planned blocks arrive as they were, once, with nothing announced", async () => {
  const p = await couple();
  const file = duoFile(weekSeed);
  const dry = await importInto(file, p, false);
  assert.deepEqual(dry.counts.samu.checkins, { found: 1, added: 1, present: 0, skipped: 0 });
  assert.deepEqual(dry.counts.samu.blocks, { found: 1, added: 1, present: 0, skipped: 0 });
  assert.deepEqual([dry.counts.shared.classes.added, dry.counts.sansu.classes.added], [1, 1]);
  assert.equal(await StudyCheckin.countDocuments({ userId: p.a._id }), 0);
  assert.doesNotMatch(dry.out, /secret/);

  const before = await Notification.countDocuments();
  const done = await importInto(file, p);
  assert.equal(done.ok, true, done.out);
  assert.doesNotMatch(done.out, /secret/);
  const mine = await StudyCheckin.findOne({ userId: p.a._id }).lean();
  assert.deepEqual(
    [mine!.date, mine!.energy, mine!.mood, mine!.hours, mine!.wins, mine!.blockers],
    [DAY, 4, 2, 3.5, "  secretwin\n", "secretblock"],
  );
  const lab = await StudyClass.findOne({ userId: p.b._id }).lean();
  assert.deepEqual([lab!.who!.toString(), lab!.note, lab!.weekday], [String(p.b._id), "bring notes", 5]);
  const block = await StudyBlock.findOne({ userId: p.a._id }).lean();
  assert.deepEqual([block!.date, block!.start, block!.done, block!.kind], [DAY, "18:00", true, "dsa"]);
  assert.equal(String(block!.trackId), String((await StudyTrack.findOne({ userId: p.a._id }))!._id));
  assert.equal(await Notification.countDocuments(), before);

  const again = await importInto(file, p);
  for (const who of ["samu", "sansu", "shared"] as const) {
    for (const table of ["checkins", "classes", "blocks"] as const) assert.equal(again.counts[who][table].added, 0);
  }
});

test("focus time comes across once, with its links and times", async () => {
  const p = await couple();
  const file = duoFile();
  const dry = await importInto(file, p, false);
  assert.deepEqual(dry.counts.samu.focus, { found: 1, added: 1, present: 0, skipped: 0 });
  assert.equal(await StudyFocus.countDocuments({ userId: p.a._id }), 0);
  assert.doesNotMatch(dry.out, /secret/);
  const before = await Notification.countDocuments();
  const first = await importInto(file, p);
  assert.equal(first.ok, true, first.out);
  const mine = await StudyFocus.findOne({ userId: p.a._id }).lean();
  const task = await StudyTask.findOne({ userId: p.a._id, legacyId: "duo:1" }).lean();
  assert.deepEqual([mine!.date, mine!.minutes, mine!.note], [DAY, 25, "secretfocus1"]);
  assert.equal(String(mine!.taskId), String(task!._id));
  assert.ok(mine!.trackId);
  assert.equal(mine!.createdAt.getTime(), NOW - 4999);
  const again = await importInto(file, p);
  assert.equal(again.ok, true, again.out);
  assert.deepEqual(again.counts.samu.focus, { found: 1, added: 0, present: 1, skipped: 0 });
  assert.equal(again.differs, 0);
  assert.equal(await StudyFocus.countDocuments({ userId: { $in: [p.a._id, p.b._id] } }), 2);
  assert.equal(await Notification.countDocuments(), before);
});

test("shared notes come over once, word for word, with their authors and times", async () => {
  const p = await couple();
  const body = "  first line\r\n\tsecret list 🌿\n\n";
  const file = duoFile((db) => {
    db.prepare(
      `INSERT INTO notes(id,title,body,pinned,version,created_by,updated_by,created_at,updated_at)
       VALUES(7,'secret plan',?,1,4,'sansu','samu',1000,2000)`,
    ).run(body);
  });
  const mine = () => StudyNote.findOne({ relationshipId: p.a.relationshipId, importKey: "duo:note:7" }).lean();

  const dry = await importInto(file, p, false);
  assert.deepEqual(dry.counts.shared.notes, { found: 2, added: 2, present: 0, skipped: 0 });
  assert.equal(await StudyNote.countDocuments({ relationshipId: p.a.relationshipId }), 0);
  assert.doesNotMatch(dry.out, /secret/);

  const before = await Notification.countDocuments();
  const done = await importInto(file, p);
  assert.equal(done.ok, true, done.out);
  assert.doesNotMatch(done.out, /secret/);
  const note = (await mine())!;
  assert.deepEqual([note.title, note.body, note.pinned, note.version], ["secret plan", body, true, 4]);
  assert.deepEqual([String(note.createdBy), String(note.updatedBy)], [String(p.b._id), String(p.a._id)]);
  assert.deepEqual([note.createdAt.getTime(), note.updatedAt.getTime()], [1000, 2000]);
  assert.equal(await Notification.countDocuments(), before);

  await StudyNote.updateOne({ _id: note._id }, { $set: { body: "edited here", version: 5 } });
  const again = await importInto(file, p);
  assert.equal(again.ok, true, again.out);
  assert.deepEqual(again.counts.shared.notes, { found: 2, added: 0, present: 2, skipped: 0 });
  assert.equal((await mine())!.body, "edited here");
});

const emptied = (db: DatabaseSync, ...tables: string[]) => tables.forEach((table) => db.exec(`DELETE FROM ${table}`));

for (const [what, seed] of [
  ["check-ins", "INSERT INTO checkins VALUES('samu','2026-01-05',3,3,1,'mine','','')"],
  ["solves and handles", ""],
  ["notes", "INSERT INTO notes(title,body,pinned,version,created_by,updated_by,created_at,updated_at) VALUES('n','',0,1,'sansu','sansu',1,1)"],
] as const) {
  test(`a swap is refused when only ${what} were imported before`, async () => {
    const p = await couple();
    const file = duoFile((db) => {
      emptied(db, "focus", "tasks", "tracks", "notes");
      if (!seed) return;
      emptied(db, "judge_solves", "judge_stats", "judge_handles");
      db.exec(seed);
    });
    assert.equal((await importInto(file, p)).ok, true);
    const swapped = { samu: p.sansu, sansu: p.samu };
    await assert.rejects(importInto(file, swapped, false), /other way round/);
    await assert.rejects(importInto(file, swapped), /other way round/);
    assert.equal(await StudyCheckin.countDocuments({ userId: p.b._id }), 0);
  });
}

test("only one apply runs at a time, and an abandoned lock is taken over", async () => {
  const p = await couple();
  const file = duoFile();
  const locks = mongoose.connection.collection<{ _id: string; at: Date; token: string }>("duoimports");
  const both = await Promise.allSettled([importInto(file, p), importInto(file, p)]);
  assert.deepEqual(both.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.match(String((both.find((r) => r.status === "rejected") as PromiseRejectedResult).reason), /Another import/);
  assert.equal(await locks.countDocuments({ _id: "lock" }), 0);

  await locks.insertOne({ _id: "lock", token: "other", at: new Date() });
  await assert.rejects(importInto(file, p), /Another import/);
  assert.equal((await importInto(file, p, false)).ok, true);
  await locks.updateOne({ _id: "lock" }, { $set: { at: new Date(Date.now() - 3_600_000) } });
  assert.equal((await importInto(file, p)).ok, true);
  assert.equal(await locks.countDocuments({ _id: "lock" }), 0);
});

test("CodeChef solves from before Love's baseline come over even though Love read the handle later", async () => {
  const p = await couple();
  await PracticeHandle.create({ userId: p.a._id, platform: "codechef", handle: "chef", since: new Date(NOW - 9000), lastGoodAt: new Date(NOW), highWater: 14 });
  // Love's first reading found 13 and it has counted one solve since.
  await PracticeSolve.create({ userId: p.a._id, platform: "codechef", problemKey: `delta:${NOW - 9000}:14`, title: "c", solvedAt: new Date(NOW), date: DAY });
  const file = duoFile((db) => {
    db.prepare("INSERT INTO judge_handles VALUES('samu','codechef','chef',?)").run(HANDLED_AT);
    const add = db.prepare("INSERT INTO judge_solves VALUES('samu','codechef',?,'CodeChef problem',NULL,NULL,?,?)");
    for (const total of [11, 12, 13, 14, 15]) add.run(`delta:1:${total}`, NOW - 8000 + total, DAY);
    db.prepare("INSERT INTO judge_stats(user_id,platform,fetched_at,ok,solved,last_good_at,high_water) VALUES('samu','codechef',?,1,15,?,15)").run(NOW - 3000, NOW - 3000);
  });
  const imported = async () =>
    (await PracticeSolve.find({ userId: p.a._id, platform: "codechef", problemKey: /^delta:1:/ }).lean()).map((s) => s.problemKey).sort();
  for (let run = 0; run < 2; run++) {
    const result = await importInto(file, p);
    assert.equal(result.ok, true, result.out);
    assert.deepEqual(await imported(), ["delta:1:11", "delta:1:12", "delta:1:13"]);
  }
});

test("an apply that would drop records for Love's limits writes nothing", async () => {
  const p = await couple();
  const file = duoFile((db) => {
    db.exec("UPDATE focus SET minutes=2000 WHERE id=1; UPDATE tasks SET date='2026-02-30' WHERE id=4");
  });
  const dry = await importInto(file, p, false);
  assert.equal(dry.ok, false, dry.out);
  assert.match(dry.out, /Applying this copy would be refused/);
  assert.doesNotMatch(dry.out, /Add --apply/);
  assert.match(dry.out, /focus duo:focus:1: .*minutes/);
  assert.match(dry.out, /task duo:4: .*real day/);
  const result = await importInto(file, p);
  assert.equal(result.ok, false);
  assert.match(result.out, /Nothing was written/);
  assert.match(result.out, /focus duo:focus:1: .*minutes/);
  assert.match(result.out, /task duo:4: .*real day/);
  assert.equal(await owned(p.a._id), "0,0,0,0,0,0");
  assert.equal(await owned(p.b._id), "0,0,0,0,0,0");
  assert.equal(await mongoose.connection.collection<any>("duoimports").countDocuments({ _id: p.a._id }), 0);
});

test("stored solves whose day differs from the study zone are reported and left alone", async () => {
  const p = await couple();
  const file = duoFile();
  await importInto(file, p);
  await PracticeSolve.updateOne({ userId: p.a._id }, { $set: { date: "2000-01-01" } });
  const again = await importInto(file, p);
  assert.equal(again.ok, true, again.out);
  assert.match(again.out, /samu: 1 stored solve.*leetcode samu-sum \(2000-01-01, /);
  assert.equal((await PracticeSolve.findOne({ userId: p.a._id }))!.date, "2000-01-01");
});

test("an apply waits for Love to finish clearing an earlier handle, and writes nothing until then", async () => {
  const p = await couple();
  await PracticeHandle.create({ userId: p.a._id, platform: "leetcode", handle: "samu_lc", since: new Date(NOW), clearing: true });
  const file = duoFile();
  const dry = await importInto(file, p, false);
  assert.equal(dry.ok, false, dry.out);
  assert.match(dry.out, /Applying this copy would be refused[^]*samu leetcode: /);
  const result = await importInto(file, p);
  assert.equal(result.ok, false);
  assert.match(result.out, /Nothing was written/);
  assert.match(result.out, /samu leetcode: .*clearing/);
  assert.equal(await owned(p.a._id), "0,0,1,0,0,0");
  assert.equal(await owned(p.b._id), "0,0,0,0,0,0");
});

test("solves left without a handle block the apply that would connect one", async () => {
  const p = await couple();
  await PracticeSolve.create({ userId: p.a._id, platform: "leetcode", problemKey: "left-over", title: "t", solvedAt: new Date(NOW), date: DAY });
  const file = duoFile();
  const dry = await importInto(file, p, false);
  assert.equal(dry.ok, false, dry.out);
  assert.match(dry.out, /Applying this copy would be refused[^]*samu leetcode: /);
  const result = await importInto(file, p);
  assert.equal(result.ok, false);
  assert.match(result.out, /Nothing was written/);
  assert.match(result.out, /samu leetcode: .*earlier handle/);
  assert.equal(await PracticeHandle.countDocuments({ userId: p.a._id }), 0);
  assert.equal(await owned(p.b._id), "0,0,0,0,0,0");
});

test("the planner's earlier acceptance of a solve replaces Love's later one, once", async () => {
  const p = await couple();
  await PracticeHandle.create({ userId: p.a._id, platform: "leetcode", handle: "samu_lc", since: new Date(HANDLED_AT) });
  const later = new Date(NOW + 3 * 86_400_000);
  const stored = async () => (await PracticeSolve.findOne({ userId: p.a._id, problemKey: "samu-sum" }))!;
  await PracticeSolve.create({ userId: p.a._id, platform: "leetcode", problemKey: "samu-sum", title: "t", solvedAt: later, date: studyToday(later) });
  const file = duoFile();

  const dry = await importInto(file, p, false);
  assert.match(dry.out, /leetcode samu-sum: .*later acceptance/);
  assert.equal((await stored()).solvedAt.getTime(), later.getTime());

  const result = await importInto(file, p);
  assert.equal(result.ok, true, result.out);
  assert.deepEqual([(await stored()).solvedAt.getTime(), (await stored()).date], [NOW, DAY]);

  const again = await importInto(file, p);
  assert.equal(again.ok, true, again.out);
  assert.doesNotMatch(again.out, /later acceptance/);
});

test("records beyond what the live screens accept stop the apply", async () => {
  const p = await couple();
  const file = duoFile((db) => {
    db.prepare("INSERT INTO goals VALUES(1,'samu',NULL,'Big','',NULL,'active',1)").run();
    const step = db.prepare("INSERT INTO milestones VALUES(?,1,'s',0,?)");
    for (let i = 1; i <= 101; i++) step.run(i, i);
    db.prepare("UPDATE tracks SET name=? WHERE id=1").run("n".repeat(81));
  });
  const result = await importInto(file, p);
  assert.equal(result.ok, false);
  assert.match(result.out, /goal duo:goal:1: .*milestones/);
  assert.match(result.out, /track duo:1: .*name/);
  assert.equal(await owned(p.a._id), "0,0,0,0,0,0");
});
