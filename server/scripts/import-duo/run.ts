/** Imports a copy of the planner database into Love. Expects an open database connection. */
import mongoose from "mongoose";
import { PracticeHandle } from "../../src/models/PracticeHandle";
import { IMPORT_LOCK_STALE_MS } from "../../src/services/importLock";
import { comparable, importRecords, Item, makePlan, Owner, Plan, Table, TABLES } from "./plan";
import { PEOPLE, readSource, Source } from "./source";

export interface Options {
  dbPath: string;
  samu: string;
  sansu: string;
  apply: boolean;
  log?: (line: string) => void;
}

export interface Counts {
  found: number;
  added: number;
  present: number;
  skipped: number;
}

const OWNERS: Owner[] = [...PEOPLE, "shared"];

function count(items: Item[]) {
  const counts = {} as Record<Owner, Record<Table, Counts>>;
  for (const who of OWNERS) {
    counts[who] = {} as Record<Table, Counts>;
    for (const table of TABLES) {
      const rows = items.filter((i) => i.who === who && i.table === table);
      const of = (status: Item["status"]) => rows.filter((i) => i.status === status).length;
      counts[who][table] = { found: rows.length, added: of("add"), present: of("present"), skipped: of("skip") };
    }
  }
  return counts;
}

function report(plan: Plan, source: Source, apply: boolean, log: (line: string) => void, blocked = false) {
  const counts = count(plan.items);
  if (!blocked) log(apply ? "Importing." : "Dry run: nothing is written. Add --apply to import.");
  log(`Database: ${mongoose.connection.name}`);
  for (const who of PEOPLE) log(`  --${who} is ${plan.names[who]}`);
  for (const who of OWNERS) {
    log("");
    log(who === "shared" ? "Shared" : `${plan.names[who]} (${who})`);
    for (const table of TABLES) {
      const c = counts[who][table];
      if (!c.found) continue;
      log(`  ${table}: found ${c.found}, ${apply ? "adding" : "would add"} ${c.added}, already present ${c.present}, skipped ${c.skipped}`);
      const reasons = new Map<string, string[]>();
      for (const item of plan.items) {
        if (item.who !== who || item.table !== table || !item.reason) continue;
        reasons.set(item.reason, [...(reasons.get(item.reason) ?? []), item.label]);
      }
      for (const [reason, labels] of reasons) {
        const shown = labels.slice(0, 10).join(", ") + (labels.length > 10 ? ` and ${labels.length - 10} more` : "");
        log(`    ${shown}: ${reason}`);
      }
    }
  }
  log("");
  log("Kept in DUO for later (row counts only):");
  for (const [table, rows] of source.kept) log(`  ${table}: ${rows}`);
  log("");
  const differing = plan.items.filter((item) => item.differs).length;
  if (differing) log(`Differs from the planner, Love's version kept: ${differing}`);
  for (const note of plan.notes) log(`Note: ${note}`);
  log("Note: anything deleted in Love after an earlier import comes back if it is still in the copy.");
  return counts;
}

async function write(plan: Plan) {
  // Remembered before anything is copied, so a later run cannot exchange the two.
  for (const person of PEOPLE) {
    await importRecords().updateOne({ _id: plan.users[person] }, { $setOnInsert: { person } }, { upsert: true });
  }
  // The duplicate protection below relies on the unique indexes being in place.
  for (const model of new Set(plan.items.map((item) => item.model))) await model.createIndexes();
  const checked = new Set<object>();
  for (const item of plan.items) {
    const ref = item.handle;
    // Looked at again just before this platform's solves go in: they belong to one handle.
    if (ref && !checked.has(ref)) {
      checked.add(ref);
      const { userId, platform, handle, since } = ref;
      ref.changed = !(await PracticeHandle.exists({ userId, platform, handle, since }));
    }
    if (ref?.changed) {
      item.status = "skip";
      item.reason = "the handle changed while importing";
    }
    if (item.status === "present" && item.earlier) {
      await item.model.updateOne({ ...item.key, solvedAt: { $gt: item.earlier.solvedAt } }, { $set: item.earlier });
    }
    if (item.status !== "add" || !item.doc) continue;
    try {
      await item.model.create(item.doc);
    } catch (error) {
      const { code, keyPattern } = error as { code?: number; keyPattern?: Record<string, unknown> };
      if (code !== 11000) throw error;
      // A pin was taken in the meantime. Anything else means the record now exists.
      if (keyPattern?.pinSlot) {
        Object.assign(item.doc, { pinned: false, pinSlot: undefined, pinnedAt: null });
        await item.model.create(item.doc);
      }
    }
  }
  for (const { userId, platform, handle, since, moveTo, changed } of plan.handles) {
    if (changed || !moveTo) continue;
    await PracticeHandle.updateOne({ userId, platform, handle, since }, { $set: { since: moveTo } });
  }
}

/** Reads everything back. Records that were already there only have to still exist. */
async function reconcile(plan: Plan) {
  const mismatches: string[] = [];
  let checked = 0;
  for (const item of plan.items) {
    if (item.status === "skip") continue;
    checked++;
    const stored = await item.model.findOne(item.key).lean();
    const name = `${item.who} ${item.label}`;
    if (!stored) {
      mismatches.push(`${name}: missing`);
      continue;
    }
    if (item.earlier && (stored.solvedAt as Date) > item.earlier.solvedAt) {
      mismatches.push(`${name}: still has the later acceptance`);
    }
    if (item.status !== "add") continue;
    const expected = item.fields ?? item.doc!;
    const wrong = Object.keys(expected).filter(
      (field) => field !== "_id" && comparable(stored[field]) !== comparable(expected[field]),
    );
    if (wrong.length) mismatches.push(`${name}: differs in ${wrong.join(", ")}`);
  }
  for (const ref of plan.handles) {
    const { who, platform, userId, handle, since, moveTo } = ref;
    checked++;
    if (ref.changed) {
      mismatches.push(`${who} ${platform}: the handle changed while importing; its solves were skipped`);
    } else if (!(await PracticeHandle.exists({ userId, platform, handle, since: moveTo ?? since }))) {
      mismatches.push(`${who} ${platform}: the handle changed while importing`);
    }
  }
  return { checked, mismatches };
}

// shortcut: a fixed age with no heartbeat; an import takes seconds. Renew it if one ever nears this.

/** One apply at a time. Returns what releases the lock. */
async function lock() {
  const token = new mongoose.Types.ObjectId().toString();
  try {
    // Matches only a stale lock; with a fresh one the insert collides with it.
    await importRecords().updateOne(
      { _id: "lock", at: { $lt: new Date(Date.now() - IMPORT_LOCK_STALE_MS) } },
      { $set: { at: new Date(), token } },
      { upsert: true },
    );
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    throw new Error("Another import is running. If one was stopped part way, try again in 10 minutes.");
  }
  return () => importRecords().deleteOne({ _id: "lock", token });
}

export async function runImport(options: Options) {
  // Taken before planning, so the plan cannot go stale under another run.
  const release = options.apply ? await lock() : null;
  try {
    return await planAndApply(options);
  } finally {
    await release?.();
  }
}

async function planAndApply({ dbPath, samu, sansu, apply, log = console.log }: Options) {
  const source = readSource(dbPath);
  const plan = await makePlan(source, { samu, sansu });
  // Worked out for a dry run too, so it never promises what an apply would refuse.
  const unfit = plan.items.filter((item) => item.unfit);
  const refused = unfit.length + plan.blockers.length > 0;
  const writing = apply && !refused;
  let counts = report(plan, source, writing, log, apply && refused);
  let mismatches: string[] = [];
  if (refused) {
    log("");
    log(apply ? "Nothing was written." : "Applying this copy would be refused.");
    if (unfit.length) {
      log(`${unfit.length} records do not fit Love's limits. Correct them in the copy and run again:`);
      for (const item of unfit) log(`  ${item.who} ${item.label}: ${item.reason}`);
    }
    for (const blocker of plan.blockers) log(`  ${blocker}`);
  }
  if (writing) {
    await write(plan);
    counts = count(plan.items);
    const result = await reconcile(plan);
    mismatches = result.mismatches;
    log("");
    log(`Reconciliation: ${result.checked} records checked, ${mismatches.length} mismatches`);
    for (const mismatch of mismatches) log(`  ${mismatch}`);
  }
  const differs = plan.items.filter((item) => item.differs).length;
  return { ok: !refused && mismatches.length === 0, counts, mismatches, differs };
}
