/** Compares the copy with what is stored and lists what an import would do. Only reads. */
import mongoose, { Types } from "mongoose";
import { User, IUser } from "../../src/models/User";
import { Relationship } from "../../src/models/Relationship";
import { StudyTrack } from "../../src/models/StudyTrack";
import { StudyTask, MAX_PINNED } from "../../src/models/StudyTask";
import { PracticeHandle } from "../../src/models/PracticeHandle";
import { PracticeSolve } from "../../src/models/PracticeSolve";
import { PracticeContest } from "../../src/models/PracticeContest";
import { PracticePlan } from "../../src/models/PracticePlan";
import { PracticeTarget } from "../../src/models/PracticeTarget";
import { Countdown } from "../../src/models/Countdown";
import { Dream } from "../../src/models/Dream";
import { Message } from "../../src/models/Message";
import { StudyBlock, StudyCheckin, StudyClass } from "../../src/models/StudyWeek";
import { StudyFocus } from "../../src/models/StudyFocus";
import { StudyNote } from "../../src/models/StudyNote";
import { z } from "zod";
import {
  about, blockFields, checkinChange, classFields, deadlineFields, goalFields, handleSchema, MAX_MILESTONES,
  newFocus, stepTitle, taskFields, trackFields,
} from "../../src/services/studyFields";
import { dayEnd, isDay, studyToday } from "../../src/services/studyDay";
import { PEOPLE, Source, Who } from "./source";

export const TABLES = ["tracks", "tasks", "focus", "handles", "stats", "solves", "plans", "target", "contests", "cheers", "goals", "milestones", "deadlines", "checkins", "classes", "blocks", "notes"] as const;
export type Table = (typeof TABLES)[number];
export type Owner = Who | "shared";

export interface Item {
  who: Owner;
  table: Table;
  label: string;
  status: "add" | "present" | "skip";
  reason?: string;
  model: any;
  key: Record<string, unknown>;
  /** What to store. Stats have `fields` only: they are part of the handle's record. */
  doc?: Record<string, unknown>;
  fields?: Record<string, unknown>;
  /** Fields compared when the record is already there. */
  compare?: string[];
  differs?: boolean;
  /** Left out only because it does not fit what Love can hold. */
  unfit?: boolean;
  /** Set on a solve Love has with a later acceptance than the planner's. */
  earlier?: { solvedAt: Date; date: string };
  /** The handle a solve was made under. */
  handle?: HandleRef;
}

/** The handle that solves are to be added under, as it stood when planned. */
export interface HandleRef {
  who: Who;
  platform: string;
  userId: Types.ObjectId;
  handle: string;
  since: Date;
  /** An earlier start to set, so that older solves are counted. */
  moveTo: Date | null;
  changed?: boolean;
}

export interface Plan {
  names: Record<Who, string>;
  users: Record<Who, Types.ObjectId>;
  items: Item[];
  handles: HandleRef[];
  notes: string[];
  /** Reasons an apply must not start yet. */
  blockers: string[];
}

async function couple(emails: Record<Who, string>): Promise<Record<Who, IUser>> {
  const find = async (who: Who) => {
    const user = await User.findOne({ email: emails[who].trim().toLowerCase() });
    if (!user) throw new Error(`No account matches the --${who} email.`);
    return user;
  };
  const [samu, sansu] = [await find("samu"), await find("sansu")];
  const same = (a: unknown, b: unknown) => !!a && !!b && String(a) === String(b);
  const relationship = samu.relationshipId ? await Relationship.findById(samu.relationshipId) : null;
  const members = relationship ? [String(relationship.user1), String(relationship.user2)] : [];
  const linked =
    !same(samu._id, sansu._id) &&
    same(samu.partnerId, sansu._id) &&
    same(sansu.partnerId, samu._id) &&
    same(samu.relationshipId, sansu.relationshipId) &&
    relationship?.status === "active" &&
    members.includes(String(samu._id)) &&
    members.includes(String(sansu._id));
  if (!linked) {
    throw new Error("The two emails must be two different accounts that are partners of each other.");
  }
  return { samu, sansu };
}

export const comparable = (value: unknown): string =>
  Array.isArray(value)
    ? JSON.stringify(value.map((step) => [step.title, step.done, step.sort]))
    : value instanceof Date ? value.toISOString() : value === undefined || value === null ? "" : String(value);

const legacy = (id: number) => `duo:${id}`;
const goalKey = (id: number) => `duo:goal:${id}`;
const blockKey = (id: number) => `duo:block:${id}`;
const focusKey = (id: number) => `duo:focus:${id}`;
const other = (who: Who): Who => (who === "samu" ? "sansu" : "samu");

/** What the live screens accept, where the stored models allow more. */
const LIMITS: Partial<Record<Table, z.ZodTypeAny>> = {
  tracks: trackFields,
  tasks: taskFields.pick({ title: true, estMinutes: true }),
  focus: newFocus.pick({ minutes: true, note: true }),
  handles: handleSchema.pick({ handle: true }),
  goals: goalFields.pick({ title: true, description: true }).extend({
    milestones: z.array(z.object({ title: stepTitle })).max(MAX_MILESTONES, `Up to ${MAX_MILESTONES} steps`),
  }),
  deadlines: deadlineFields.pick({ title: true }).extend({ description: about }),
  checkins: checkinChange,
  classes: classFields.pick({ title: true, start: true, end: true, place: true, note: true }),
  blocks: blockFields.pick({ title: true, start: true, end: true, kind: true }),
};

/** The importer's own records: who each account was imported as, and the lock of a running apply. */
export const importRecords = () =>
  mongoose.connection.collection<{ _id: Types.ObjectId | string; person?: Who; token?: string; at?: Date }>("duoimports");

/** Stops a second run with the emails exchanged from copying everything onto the other account. */
async function refuseSwap(source: Source, users: Record<Who, IUser>) {
  for (const who of PEOPLE) {
    const before = await importRecords().findOne({ _id: users[who]._id });
    if (before && before.person !== who) {
      throw new Error(`The --${who} account was imported into as ${before.person}. Were the emails given the other way round?`);
    }
    for (const [model, rows, noun, field, key] of [
      [StudyTrack, source.tracks, "tracks", "legacyId", legacy],
      [StudyTask, source.tasks, "tasks", "legacyId", legacy],
      [Dream, source.goals, "goals", "importKey", goalKey],
      [StudyBlock, source.blocks, "planned blocks", "importKey", blockKey],
      [StudyFocus, source.focus, "focus time", "importKey", focusKey],
    ] as const) {
      const theirs = rows.filter((row) => row.user_id === other(who));
      const found = await (model as any)
        .find({ userId: users[who]._id, [field]: { $in: theirs.map((row) => key(row.id)) } })
        .select(field)
        .lean();
      if (found.length) {
        throw new Error(
          `The --${who} account already holds ${noun} imported for ${other(who)}. ` +
            "Were the emails given the other way round?",
        );
      }
    }
  }
}

export async function makePlan(source: Source, emails: Record<Who, string>): Promise<Plan> {
  const users = await couple(emails);
  await refuseSwap(source, users);

  const items: Item[] = [];
  const handles: HandleRef[] = [];
  const notes: string[] = [];
  const blockers: string[] = [];
  const zone = process.env.STUDY_TZ || "Asia/Kolkata";
  if (source.timezone && source.timezone !== zone) {
    notes.push(`The planner kept days in ${source.timezone} but Love uses ${zone}; task days are copied as they are and solve days follow Love's zone.`);
  }

  /** Records `item` as present, unusable or to be added. */
  const consider = async (item: Omit<Item, "status">): Promise<Item> => {
    let status: Item["status"] = "add";
    let reason = item.reason;
    let differs = false;
    let unfit = false;
    const stored = await item.model.findOne(item.key).lean();
    if (stored) {
      status = "present";
      differs = (item.compare ?? []).some((field) => comparable(stored[field]) !== comparable(item.doc![field]));
      if (differs) reason = "differs, Love's version kept";
    } else {
      const invalid = new item.model(item.doc).validateSync();
      const limited = LIMITS[item.table]?.safeParse(item.doc);
      const fields = new Set([
        ...Object.keys(invalid?.errors ?? {}),
        ...(limited?.success === false ? limited.error.errors.map((issue) => issue.path.join(".")) : []),
      ]);
      if (fields.size) {
        status = "skip";
        unfit = true;
        reason = `not a valid record (${[...fields].join(", ")})`;
      }
    }
    const done = { ...item, status, reason, differs, unfit };
    items.push(done);
    return done;
  };
  const skip = (who: Owner, table: Table, label: string, model: any, reason: string, unfit = false) =>
    void items.push({ who, table, label, model, key: {}, status: "skip", reason, unfit });

  for (const who of PEOPLE) {
    const userId = users[who]._id;

    const trackIds = new Map<number, Types.ObjectId>();
    const mine = await StudyTrack.find({ userId }).lean();
    for (const row of source.tracks.filter((t) => t.user_id === who)) {
      const existing = mine.find((t) => t.legacyId === legacy(row.id));
      const _id = existing?._id ?? new Types.ObjectId();
      const twin = !existing && mine.some((t) => t.name.toLowerCase() === row.name.trim().toLowerCase());
      if (twin) notes.push(`${who}: track ${legacy(row.id)} has the same name as a track already in Love; both are kept.`);
      const item = await consider({
        who, table: "tracks", label: `track ${legacy(row.id)}`, model: StudyTrack,
        key: { userId, legacyId: legacy(row.id) },
        compare: ["name", "emoji", "color", "sort"],
        doc: { _id, userId, name: row.name.trim(), emoji: row.emoji, color: row.color, sort: row.sort, legacyId: legacy(row.id) },
      });
      if (item.status !== "skip") trackIds.set(row.id, _id);
    }

    const taskIds = new Map<number, Types.ObjectId>();
    const myTasks = await StudyTask.find({ userId }).select("legacyId").lean();

    /** Pin places already used, per day. */
    const taken = new Map<string, { count: number; slots: Set<number> }>();
    const pinsOn = async (date: string) => {
      let pins = taken.get(date);
      if (!pins) {
        const open = await StudyTask.find({ userId, date, pinned: true, done: false }).select("pinSlot").lean();
        pins = { count: open.length, slots: new Set(open.map((t) => t.pinSlot!)) };
        taken.set(date, pins);
      }
      return pins;
    };
    const pinnedFrom = Date.now();
    // Rows arrive in the planner's order within a day, which is the order pins keep.
    for (const [index, row] of source.tasks.filter((t) => t.user_id === who).entries()) {
      const label = `task ${legacy(row.id)}`;
      const key = { userId, legacyId: legacy(row.id) };
      if (!isDay(row.date)) {
        skip(who, "tasks", label, StudyTask, "its date is not a real day", true);
        continue;
      }
      const trackId = row.track_id === null ? null : (trackIds.get(row.track_id) ?? null);
      const item = await consider({
        who, table: "tasks", label, model: StudyTask, key,
        compare: ["title", "date", "estMinutes", "priority", "done", "trackId"],
        doc: {
          _id: myTasks.find((t) => t.legacyId === legacy(row.id))?._id ?? new Types.ObjectId(),
          userId, date: row.date, title: row.title.trim(), trackId, estMinutes: row.est_minutes,
          priority: row.priority, pinned: false, pinnedAt: null, done: row.done === 1,
          doneAt: row.done_at === null ? null : new Date(row.done_at),
          legacyId: legacy(row.id), createdAt: new Date(row.created_at),
        },
      });
      if (item.status !== "skip") taskIds.set(row.id, (item.doc as { _id: Types.ObjectId })._id);
      if (item.status !== "add") continue;
      if (row.track_id !== null && trackId === null) item.reason = "imported without its track";
      if (!row.pinned || row.done) continue;
      const pins = await pinsOn(row.date);
      const slot = Array.from({ length: MAX_PINNED }, (_, i) => i).find((i) => !pins.slots.has(i));
      if (pins.count >= MAX_PINNED || slot === undefined) {
        item.reason = `imported unpinned: ${row.date} already has ${MAX_PINNED} pinned tasks`;
        continue;
      }
      pins.count++;
      pins.slots.add(slot);
      Object.assign(item.doc!, { pinned: true, pinSlot: slot, pinnedAt: new Date(pinnedFrom + index) });
    }

    for (const row of source.focus.filter((f) => f.user_id === who)) {
      const importKey = focusKey(row.id);
      if (!isDay(row.date)) {
        skip(who, "focus", `focus ${importKey}`, StudyFocus, "its date is not a real day", true);
        continue;
      }
      const trackId = row.track_id === null ? null : (trackIds.get(row.track_id) ?? null);
      const taskId = row.task_id === null ? null : (taskIds.get(row.task_id) ?? null);
      const item = await consider({
        who, table: "focus", label: `focus ${importKey}`, model: StudyFocus,
        key: { userId, importKey },
        compare: ["date", "minutes", "note", "trackId", "taskId"],
        doc: {
          userId, importKey, requestId: row.request_id ?? importKey, date: row.date, minutes: row.minutes,
          note: row.note, trackId, taskId, createdAt: new Date(row.created_at),
        },
      });
      const lost = (row.track_id !== null && !trackId) || (row.task_id !== null && !taskId);
      if (item.status === "add" && lost) item.reason = "imported without its task or track";
    }

    for (const row of source.goals.filter((g) => g.user_id === who)) {
      const importKey = goalKey(row.id);
      const relationshipId = users[who].relationshipId;
      const trackId = row.track_id === null ? null : (trackIds.get(row.track_id) ?? null);
      const day = row.target_date && isDay(row.target_date) ? row.target_date : null;
      const steps = source.milestones.filter((m) => m.goal_id === row.id);
      const item = await consider({
        who, table: "goals", label: `goal ${importKey}`, model: Dream,
        key: { relationshipId, importKey },
        compare: ["title", "description", "isCompleted", "targetDate", "trackId", "milestones"],
        doc: {
          relationshipId, userId, importKey, study: true, title: row.title.trim(), description: row.description,
          trackId, isCompleted: row.status === "done", createdAt: new Date(row.created_at),
          ...(day && { targetDate: new Date(day) }),
          milestones: steps.map((m) => ({
            _id: new Types.ObjectId(), title: m.title.trim(), done: m.done === 1, sort: m.sort,
          })),
        },
      });
      if (item.status === "add") {
        if (row.track_id !== null && trackId === null) item.reason = "imported without its track";
        if (row.target_date && !day) item.reason = "imported without its target date, which is not a real day";
      }
      // Steps are stored inside their goal, so they share its fate.
      for (const step of steps) {
        items.push({
          who, table: "milestones", label: `milestone duo:${step.id}`, model: Dream,
          key: { relationshipId, importKey }, status: item.status, fields: {}, unfit: item.unfit,
          reason: item.status === "skip" ? "its goal is not imported" : undefined,
        });
      }
    }

    // Check-ins and blocks keep the words and days exactly as the planner had them.
    for (const row of source.checkins.filter((c) => c.user_id === who)) {
      const label = `check-in ${row.date}`;
      const key = { userId, date: row.date };
      if (!isDay(row.date)) {
        skip(who, "checkins", label, StudyCheckin, "its date is not a real day", true);
        continue;
      }
      const { energy, mood, hours, wins, blockers, tomorrow } = row;
      await consider({
        who, table: "checkins", label, model: StudyCheckin, key,
        compare: ["energy", "mood", "hours", "wins", "blockers", "tomorrow"],
        doc: { ...key, energy, mood, hours, wins, blockers, tomorrow },
      });
    }

    for (const row of source.blocks.filter((b) => b.user_id === who)) {
      const importKey = blockKey(row.id);
      const relationshipId = users[who].relationshipId;
      if (!isDay(row.date)) {
        skip(who, "blocks", `block ${importKey}`, StudyBlock, "its date is not a real day", true);
        continue;
      }
      const trackId = row.track_id === null ? null : (trackIds.get(row.track_id) ?? null);
      const item = await consider({
        who, table: "blocks", label: `block ${importKey}`, model: StudyBlock,
        key: { relationshipId, importKey },
        compare: ["title", "date", "start", "end", "kind", "done", "trackId"],
        doc: {
          relationshipId, userId, importKey, date: row.date, start: row.start_time, end: row.end_time,
          title: row.title.trim(), trackId, kind: row.kind, done: row.done === 1, createdAt: new Date(row.created_at),
        },
      });
      if (item.status === "add" && row.track_id !== null && trackId === null) item.reason = "imported without its track";
    }

    const offDay = (await PracticeSolve.find({ userId }).select("platform problemKey date solvedAt").lean()).filter(
      (solve) => solve.date !== studyToday(solve.solvedAt),
    );
    if (offDay.length) {
      const listed = offDay.map((s) => `${s.platform} ${s.problemKey} (${s.date}, ${studyToday(s.solvedAt)} in ${zone})`);
      notes.push(`${who}: ${offDay.length} stored solve(s) have another day than ${zone} gives; left as they are: ${listed.join(", ")}`);
    }

    const current = await PracticeHandle.find({ userId }).lean();
    const platforms = new Set(
      [...source.handles, ...source.stats, ...source.solves].filter((r) => r.user_id === who).map((r) => r.platform),
    );
    for (const platform of platforms) {
      const of = (r: { user_id: Who; platform: string }) => r.user_id === who && r.platform === platform;
      const handle = source.handles.find(of);
      const stats = source.stats.find(of);
      const solves = source.solves.filter(of);
      const love = current.find((h) => h.platform === platform);
      const blocked = !handle
        ? "no handle is connected for it in the planner"
        : love && love.handle.toLowerCase() !== handle.handle.toLowerCase()
          ? "Love has a different handle, which is kept"
          : love?.clearing
            ? "Love is still clearing an earlier handle; open Practice there, then run again"
            : !love && (await PracticeSolve.exists({ userId, platform }))
              ? "Love holds solves of an earlier handle; connect this platform in Practice there, which clears them, then run again"
              : null;
      if (blocked) {
        // Passing, unlike the others: importing around it would leave this history behind.
        if (handle && (!love || (love.clearing && love.handle.toLowerCase() === handle.handle.toLowerCase()))) {
          blockers.push(`${who} ${platform}: ${blocked}`);
        }
        if (handle) skip(who, "handles", `${platform} handle`, PracticeHandle, blocked);
        if (stats) skip(who, "stats", `${platform} numbers`, PracticeHandle, blocked);
        for (const solve of solves) skip(who, "solves", `${platform} ${solve.problem_key}`, PracticeSolve, blocked);
        continue;
      }

      const since = new Date(handle!.updated_at);
      const key = { userId, platform };
      const loaded = !!stats && stats.last_good_at !== null;
      const numbers = stats && {
        fetchedAt: new Date(stats.fetched_at),
        lastGoodAt: stats.last_good_at === null ? null : new Date(stats.last_good_at),
        ok: stats.ok === 1,
        error: stats.error,
        solved: loaded ? stats.solved : null,
        easy: stats.easy,
        medium: stats.medium,
        hard: stats.hard,
        rating: stats.rating,
        maxRating: stats.max_rating,
        rankLabel: stats.rank_label,
        contests: stats.contests,
        highWater: stats.high_water,
      };
      const added = await consider({
        who, table: "handles", label: `${platform} handle`, model: PracticeHandle, key,
        doc: { userId, platform, handle: handle!.handle, since, ...numbers },
      });
      if (numbers) {
        items.push({
          who, table: "stats", label: `${platform} numbers`, model: PracticeHandle, key,
          status: added.status,
          unfit: added.unfit,
          reason: added.status === "present" ? "Love keeps its own numbers" : added.reason,
          fields: numbers,
        });
      }
      if (added.status === "skip") {
        for (const solve of solves) skip(who, "solves", `${platform} ${solve.problem_key}`, PracticeSolve, added.reason!, true);
        continue;
      }
      const ref: HandleRef = {
        who, platform, userId,
        handle: love?.handle ?? handle!.handle,
        since: love?.since ?? since,
        moveTo: love && love.since > since ? since : null,
      };
      handles.push(ref);
      if (ref.moveTo) {
        notes.push(`${who}: the ${platform} history start in Love moves back to when the handle was set in the planner.`);
      }
      // CodeChef solves are estimates, one for each rise of the total. Love makes its own from the
      // total it first read, so only the planner's below that are missing from Love.
      const estimates = solves.filter((solve) => platform === "codechef" && solve.problem_key.startsWith("delta:"));
      estimates.sort((a, b) => a.solved_at - b.solved_at);
      /** The total the planner's estimate at `index` reached. */
      const reached = (index: number) => (stats?.high_water ?? Infinity) - (estimates.length - 1 - index);
      let baseline = Infinity;
      if (estimates.length && love && love.highWater !== null) {
        const planners = new Set(estimates.map((solve) => solve.problem_key));
        const stored = await PracticeSolve.find({ userId, platform, problemKey: /^delta:/ }).select("problemKey").lean();
        // Love's own estimates are named by their totals.
        const own = stored.filter((s) => !planners.has(s.problemKey)).map((s) => Number(s.problemKey.split(":").pop()));
        baseline = own.length ? Math.min(...own) - 1 : love.highWater;
      }
      for (const solve of solves) {
        const label = `${platform} ${solve.problem_key}`;
        const solveKey = { userId, platform, problemKey: solve.problem_key };
        const index = estimates.indexOf(solve);
        if (index >= 0 && reached(index) > baseline && !(await PracticeSolve.exists(solveKey))) {
          skip(who, "solves", label, PracticeSolve, "Love counts CodeChef itself from that total");
          continue;
        }
        const item = await consider({
          who, table: "solves", label, model: PracticeSolve, key: solveKey, handle: ref,
          doc: {
            ...solveKey, title: solve.title, url: solve.url, difficulty: solve.difficulty,
            solvedAt: new Date(solve.solved_at), date: studyToday(new Date(solve.solved_at)),
          },
        });
        // The first acceptance of a problem is the one that counts. Estimates are not acceptances.
        if (item.status !== "present" || solve.problem_key.startsWith("delta:")) continue;
        const solvedAt = new Date(solve.solved_at);
        if (await PracticeSolve.exists({ ...solveKey, solvedAt: { $gt: solvedAt } })) {
          item.earlier = { solvedAt, date: studyToday(solvedAt) };
          item.reason = `already in Love with a later acceptance; moves to the planner's earlier one of ${item.earlier.date}`;
        }
      }
    }

    const target = source.targets.find((t) => t.user_id === who);
    if (target) {
      const kept = await PracticeTarget.findOne({ userId }).lean();
      await consider({
        who, table: "target", label: "daily target", model: PracticeTarget, key: { userId },
        reason: kept && kept.target !== target.target ? "Love has a different target, which is kept" : undefined,
        doc: { userId, target: target.target },
      });
    }
  }

  const contestIds = new Set<string>();
  for (const row of source.contests) {
    const item = await consider({
      who: "shared", table: "contests", label: `contest ${row.id}`, model: PracticeContest, key: { _id: row.id },
      doc: {
        _id: row.id, platform: row.platform, name: row.name, url: row.url,
        startsAt: new Date(row.starts_at), durationS: row.duration_s,
      },
    });
    if (item.status !== "skip") contestIds.add(row.id);
  }
  for (const row of source.plans) {
    const userId = users[row.user_id]._id;
    const label = `plan ${row.contest_id}`;
    if (!contestIds.has(row.contest_id)) skip(row.user_id, "plans", label, PracticePlan, "its contest is not imported", true);
    else {
      const key = { userId, contestId: row.contest_id };
      await consider({ who: row.user_id, table: "plans", label, model: PracticePlan, key, doc: { ...key } });
    }
  }

  for (const row of source.deadlines) {
    const importKey = `duo:deadline:${row.id}`;
    const relationshipId = users.samu.relationshipId;
    const owner: Owner = row.who === "both" ? "shared" : row.who;
    if (!isDay(row.date)) {
      skip(owner, "deadlines", `deadline ${importKey}`, Countdown, "its date is not a real day", true);
      continue;
    }
    await consider({
      who: owner, table: "deadlines", label: `deadline ${importKey}`, model: Countdown,
      key: { relationshipId, importKey },
      compare: ["title", "description", "day", "who", "isEstimate"],
      doc: {
        relationshipId, importKey, study: true, userId: users[row.who === "both" ? "samu" : row.who]._id,
        who: row.who === "both" ? null : users[row.who]._id, title: row.title.trim(), description: row.note,
        day: row.date, targetDate: dayEnd(row.date), isEstimate: row.is_estimate === 1,
      },
    });
  }

  for (const row of source.classes) {
    const importKey = `duo:class:${row.id}`;
    const relationshipId = users.samu.relationshipId;
    const who = row.who === "both" ? null : users[row.who]._id;
    await consider({
      who: row.who === "both" ? "shared" : row.who, table: "classes", label: `class ${importKey}`,
      model: StudyClass, key: { relationshipId, importKey },
      compare: ["title", "weekday", "start", "end", "place", "who", "note"],
      doc: {
        relationshipId, importKey, userId: users[row.created_by]._id, who, title: row.title.trim(),
        weekday: row.weekday, start: row.start_time, end: row.end_time, place: row.location, note: row.note,
        createdAt: new Date(row.created_at),
      },
    });
  }

  // Notes belong to both; their words, authors and times come over as they are.
  for (const row of source.notes) {
    const importKey = `duo:note:${row.id}`;
    const relationshipId = users.samu.relationshipId;
    const untitled = !row.title.trim();
    await consider({
      who: "shared", table: "notes", label: `note ${importKey}`, model: StudyNote,
      key: { relationshipId, importKey },
      compare: ["title", "body", "pinned", "version"],
      reason: untitled ? "imported as Untitled note: it has no title" : undefined,
      doc: {
        relationshipId, importKey, title: untitled ? "Untitled note" : row.title, body: row.body,
        pinned: row.pinned === 1, version: row.version,
        createdBy: users[row.created_by]._id, updatedBy: users[row.updated_by]._id,
        createdAt: new Date(row.created_at), updatedAt: new Date(row.updated_at),
      },
    });
  }

  // Old cheers join the chat with their own times; nobody is notified about them.
  const relationshipId = users.samu.relationshipId;
  for (const row of source.cheers) {
    const importKey = legacy(row.id);
    const createdAt = new Date(row.created_at);
    const senderId = users[row.from_user]._id;
    await consider({
      who: row.from_user, table: "cheers", label: `cheer ${importKey}`, model: Message,
      key: { relationshipId, importKey },
      compare: ["senderId", "text"],
      // The planner kept no time of reading, so a read cheer counts as read when it was sent.
      doc: {
        relationshipId, senderId, importKey, text: row.message.trim(), createdAt,
        seenAt: row.seen ? createdAt : null,
      },
    });
  }

  const ids = { samu: users.samu._id, sansu: users.sansu._id };
  return { names: { samu: users.samu.name, sansu: users.sansu.name }, users: ids, items, handles, notes, blockers };
}
