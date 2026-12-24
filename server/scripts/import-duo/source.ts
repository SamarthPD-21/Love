/** Reads a copy of the planner database. Nothing here writes to it. */
import { existsSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

export const PEOPLE = ["samu", "sansu"] as const;
export type Who = (typeof PEOPLE)[number];

const VERSION = 7;

/** Tables that are only counted. Their contents are never read. */
const KEPT = [
  "intentions", "problem_log", "marks",
] as const;

const HOW_TO_COPY =
  "Make a copy first: run `npm run backup` in the planner folder and pass the file it prints.";

function safePath(dbPath: string): string {
  const resolved = path.resolve(dbPath);
  if (!existsSync(resolved) || !statSync(resolved).isFile()) throw new Error(`No database file at ${resolved}`);
  const file = realpathSync(resolved);
  const folder = path.dirname(file);
  const configured = process.env.DUO_DATA_DIR;
  const live =
    existsSync(path.join(folder, "planner.db-wal")) ||
    (!!configured && existsSync(configured) && realpathSync(configured) === folder) ||
    (path.basename(folder) === "data" && existsSync(path.join(folder, "..", "server", "db", "schema.ts")));
  if (live) throw new Error(`That is the planner's live data folder, not a copy. ${HOW_TO_COPY}`);
  for (const suffix of ["-wal", "-journal"]) {
    if (existsSync(file + suffix) && statSync(file + suffix).size > 0) {
      throw new Error(`That file has changes that are not merged into it yet. ${HOW_TO_COPY}`);
    }
  }
  return file;
}

export interface Source {
  timezone: string | null;
  targets: { user_id: Who; target: number }[];
  tracks: { id: number; user_id: Who; name: string; emoji: string; color: string; sort: number }[];
  tasks: {
    id: number; user_id: Who; date: string; title: string; track_id: number | null; est_minutes: number;
    priority: number; pinned: number; sort: number; done: number; done_at: number | null; created_at: number;
  }[];
  handles: { user_id: Who; platform: string; handle: string; updated_at: number }[];
  stats: {
    user_id: Who; platform: string; fetched_at: number; ok: number; error: string | null; solved: number;
    easy: number | null; medium: number | null; hard: number | null; rating: number | null;
    max_rating: number | null; rank_label: string | null; contests: number | null;
    last_good_at: number | null; high_water: number | null;
  }[];
  solves: {
    user_id: Who; platform: string; problem_key: string; title: string; url: string | null;
    difficulty: string | null; solved_at: number; date: string;
  }[];
  contests: { id: string; platform: string; name: string; url: string; starts_at: number; duration_s: number }[];
  plans: { user_id: Who; contest_id: string }[];
  cheers: { id: number; from_user: Who; message: string; created_at: number; seen: number }[];
  goals: {
    id: number; user_id: Who; track_id: number | null; title: string; description: string;
    target_date: string | null; status: "active" | "done"; created_at: number;
  }[];
  milestones: { id: number; goal_id: number; title: string; done: number; sort: number }[];
  deadlines: { id: number; title: string; date: string; who: Who | "both"; note: string; is_estimate: number }[];
  checkins: {
    user_id: Who; date: string; energy: number; mood: number; hours: number;
    wins: string; blockers: string; tomorrow: string;
  }[];
  classes: {
    id: number; title: string; weekday: number; start_time: string; end_time: string; location: string;
    who: Who | "both"; note: string; created_by: Who; created_at: number;
  }[];
  blocks: {
    id: number; user_id: Who; date: string; start_time: string; end_time: string; title: string;
    track_id: number | null; kind: string; done: number; created_at: number;
  }[];
  focus: {
    id: number; user_id: Who; track_id: number | null; task_id: number | null; date: string;
    minutes: number; note: string; created_at: number; request_id: string | null;
  }[];
  notes: {
    id: number; title: string; body: string; pinned: number; version: number;
    created_by: Who; updated_by: Who; created_at: number; updated_at: number;
  }[];
  kept: [table: string, rows: number][];
}

export function readSource(dbPath: string): Source {
  const file = safePath(dbPath);
  // immutable: SQLite must not create journal files next to the copy.
  const db = new DatabaseSync(`${pathToFileURL(file).href}?immutable=1`, { readOnly: true });
  try {
    const version = Number(db.prepare("PRAGMA user_version").get()?.user_version);
    if (version !== VERSION) {
      throw new Error(`This database is version ${version}; only version ${VERSION} can be imported.`);
    }
    if (db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") throw new Error("The database file is damaged.");
    const all = <T>(sql: string) => db.prepare(sql).all() as unknown as T[];
    const zone = db.prepare("SELECT value FROM meta WHERE key='timezone'").get()?.value;
    return {
      timezone: typeof zone === "string" ? zone : null,
      // Only these columns: sign-in secrets in this table are never read.
      targets: all("SELECT id AS user_id,target FROM people ORDER BY id"),
      tracks: all("SELECT id,user_id,name,emoji,color,sort FROM tracks ORDER BY user_id,sort,id"),
      tasks: all(
        `SELECT id,user_id,date,title,track_id,est_minutes,priority,pinned,sort,done,done_at,created_at
         FROM tasks ORDER BY user_id,date,sort,id`,
      ),
      handles: all("SELECT user_id,platform,handle,updated_at FROM judge_handles ORDER BY user_id,platform"),
      stats: all("SELECT * FROM judge_stats ORDER BY user_id,platform"),
      solves: all("SELECT * FROM judge_solves ORDER BY user_id,platform,solved_at,problem_key"),
      contests: all("SELECT id,platform,name,url,starts_at,duration_s FROM contests ORDER BY starts_at,id"),
      plans: all("SELECT user_id,contest_id FROM contest_plans ORDER BY user_id,contest_id"),
      cheers: all("SELECT id,from_user,message,created_at,seen FROM cheers ORDER BY created_at,id"),
      goals: all(
        "SELECT id,user_id,track_id,title,description,target_date,status,created_at FROM goals ORDER BY user_id,id",
      ),
      milestones: all("SELECT id,goal_id,title,done,sort FROM milestones ORDER BY goal_id,sort,id"),
      deadlines: all("SELECT id,title,date,who,note,is_estimate FROM deadlines ORDER BY date,id"),
      checkins: all("SELECT user_id,date,energy,mood,hours,wins,blockers,tomorrow FROM checkins ORDER BY user_id,date"),
      classes: all(
        "SELECT id,title,weekday,start_time,end_time,location,who,note,created_by,created_at FROM classes ORDER BY id",
      ),
      blocks: all(
        `SELECT id,user_id,date,start_time,end_time,title,track_id,kind,done,created_at
         FROM blocks ORDER BY user_id,date,start_time,id`,
      ),
      focus: all(
        "SELECT id,user_id,track_id,task_id,date,minutes,note,created_at,request_id FROM focus ORDER BY created_at,id",
      ),
      notes: all("SELECT id,title,body,pinned,version,created_by,updated_by,created_at,updated_at FROM notes ORDER BY id"),
      kept: KEPT.map((table) => [table, Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n)]),
    };
  } finally {
    db.close();
  }
}
