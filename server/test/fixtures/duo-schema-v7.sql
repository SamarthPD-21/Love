-- The planner database layout, version 7, as the import expects it.
PRAGMA foreign_keys=ON;
CREATE TABLE people(
  id TEXT PRIMARY KEY CHECK(id IN ('samu','sansu')),
  salt BLOB NOT NULL CHECK(length(salt)=16), hash BLOB NOT NULL CHECK(length(hash)=64),
  revision INTEGER NOT NULL DEFAULT 1, target INTEGER NOT NULL DEFAULT 3 CHECK(target BETWEEN 1 AND 20)
) STRICT;
CREATE TABLE sessions(
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES people,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX expiry ON sessions(expires_at);
CREATE TABLE lockouts(ip TEXT PRIMARY KEY, failed INTEGER NOT NULL, locked_until INTEGER NOT NULL) STRICT;
CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE tracks(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES people, name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#206149', sort INTEGER NOT NULL,
  UNIQUE(user_id,id)
) STRICT;
CREATE TABLE intentions(
  user_id TEXT NOT NULL REFERENCES people, date TEXT NOT NULL, mission TEXT NOT NULL,
  PRIMARY KEY(user_id,date)
) STRICT;
CREATE TABLE marks(user_id TEXT NOT NULL REFERENCES people, date TEXT NOT NULL, PRIMARY KEY(user_id,date)) STRICT;
CREATE TABLE tasks(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES people, date TEXT NOT NULL,
  title TEXT NOT NULL, track_id INTEGER, est_minutes INTEGER NOT NULL DEFAULT 25 CHECK(est_minutes>0),
  priority INTEGER NOT NULL DEFAULT 2 CHECK(priority BETWEEN 1 AND 3),
  pinned INTEGER NOT NULL DEFAULT 0 CHECK(pinned IN (0,1)), sort INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0,1)), done_at INTEGER, created_at INTEGER NOT NULL,
  legacy_goal_id INTEGER UNIQUE, UNIQUE(user_id,id), CHECK(done=(done_at IS NOT NULL)),
  FOREIGN KEY(user_id,track_id) REFERENCES tracks(user_id,id)
) STRICT;
CREATE INDEX daily_list ON tasks(user_id,date,done);
CREATE TABLE focus(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES people, track_id INTEGER, task_id INTEGER,
  date TEXT NOT NULL, minutes INTEGER NOT NULL CHECK(minutes>0), note TEXT NOT NULL,
  created_at INTEGER NOT NULL, request_id TEXT, UNIQUE(user_id,request_id),
  FOREIGN KEY(user_id,track_id) REFERENCES tracks(user_id,id),
  FOREIGN KEY(user_id,task_id) REFERENCES tasks(user_id,id)
) STRICT;
CREATE INDEX focus_day ON focus(user_id,date);
CREATE INDEX focus_link ON focus(user_id,task_id);
CREATE TABLE checkins(
  user_id TEXT NOT NULL REFERENCES people, date TEXT NOT NULL, energy INTEGER NOT NULL CHECK(energy BETWEEN 1 AND 5),
  mood INTEGER NOT NULL CHECK(mood BETWEEN 1 AND 5), hours REAL NOT NULL CHECK(hours BETWEEN 0 AND 24),
  wins TEXT NOT NULL, blockers TEXT NOT NULL, tomorrow TEXT NOT NULL, PRIMARY KEY(user_id,date)
) STRICT;
CREATE TABLE goals(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES people, track_id INTEGER, title TEXT NOT NULL,
  description TEXT NOT NULL, target_date TEXT, status TEXT NOT NULL CHECK(status IN ('active','done')),
  created_at INTEGER NOT NULL, FOREIGN KEY(user_id,track_id) REFERENCES tracks(user_id,id)
) STRICT;
CREATE TABLE milestones(
  id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id INTEGER NOT NULL REFERENCES goals ON DELETE CASCADE,
  title TEXT NOT NULL, done INTEGER NOT NULL CHECK(done IN (0,1)), sort INTEGER NOT NULL
) STRICT;
CREATE INDEX steps ON milestones(goal_id,sort,id);
CREATE TABLE deadlines(
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, date TEXT NOT NULL,
  who TEXT NOT NULL CHECK(who IN ('samu','sansu','both')), note TEXT NOT NULL,
  is_estimate INTEGER NOT NULL CHECK(is_estimate IN (0,1))
) STRICT;
CREATE INDEX due ON deadlines(date);
CREATE TABLE classes(
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 7),
  start_time TEXT NOT NULL, end_time TEXT NOT NULL, location TEXT NOT NULL,
  who TEXT NOT NULL CHECK(who IN ('samu','sansu','both')), note TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES people, created_at INTEGER NOT NULL, CHECK(start_time<end_time)
) STRICT;
CREATE TABLE blocks(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES people, date TEXT NOT NULL,
  start_time TEXT NOT NULL, end_time TEXT NOT NULL, title TEXT NOT NULL, track_id INTEGER,
  kind TEXT NOT NULL CHECK(kind IN ('focus','dsa','class','other')), done INTEGER NOT NULL CHECK(done IN (0,1)),
  created_at INTEGER NOT NULL, CHECK(start_time<end_time),
  FOREIGN KEY(user_id,track_id) REFERENCES tracks(user_id,id)
) STRICT;
CREATE INDEX agenda ON blocks(date,start_time);
CREATE TABLE notes(
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL, pinned INTEGER NOT NULL
    CHECK(pinned IN (0,1)),
  version INTEGER NOT NULL CHECK(version>=1), created_by TEXT NOT NULL REFERENCES people,  updated_by TEXT
    NOT NULL REFERENCES people, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE cheers(
  id INTEGER PRIMARY KEY AUTOINCREMENT, from_user TEXT NOT NULL REFERENCES people, to_user TEXT NOT NULL
    REFERENCES people,
  message TEXT NOT NULL, created_at INTEGER NOT NULL, seen INTEGER NOT NULL CHECK(seen IN (0,1)),
  CHECK(from_user<>to_user)
) STRICT;
CREATE INDEX inbox ON cheers(to_user,seen,created_at);
CREATE TABLE judges(platform TEXT PRIMARY KEY CHECK(platform IN ('leetcode','codeforces','codechef'))) STRICT;
INSERT INTO judges VALUES ('leetcode'),('codeforces'),('codechef');
CREATE TABLE judge_handles(
  user_id TEXT NOT NULL REFERENCES people, platform TEXT NOT NULL REFERENCES judges,
  handle TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,platform)
) STRICT;
CREATE TABLE judge_attempts(
  user_id TEXT NOT NULL REFERENCES people, platform TEXT NOT NULL REFERENCES judges,
  last_attempt_at INTEGER NOT NULL, PRIMARY KEY(user_id,platform)
) STRICT;
CREATE TABLE judge_stats(
  user_id TEXT NOT NULL REFERENCES people, platform TEXT NOT NULL REFERENCES judges,
  fetched_at INTEGER NOT NULL, ok INTEGER NOT NULL CHECK(ok IN (0,1)), error TEXT,
  solved INTEGER NOT NULL, easy INTEGER, medium INTEGER, hard INTEGER, rating INTEGER,
  max_rating INTEGER, rank_label TEXT, contests INTEGER, last_good_at INTEGER, high_water INTEGER,
  PRIMARY KEY(user_id,platform)
) STRICT;
CREATE TABLE judge_solves(
  user_id TEXT NOT NULL REFERENCES people, platform TEXT NOT NULL REFERENCES judges,
  problem_key TEXT NOT NULL, title TEXT NOT NULL, url TEXT, difficulty TEXT,
  solved_at INTEGER NOT NULL, date TEXT NOT NULL, PRIMARY KEY(user_id,platform,problem_key)
) STRICT;
CREATE INDEX accepted ON judge_solves(date,user_id);
CREATE TABLE problem_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES people, title TEXT NOT NULL, url TEXT NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('leetcode','codeforces','codechef','other')),
  difficulty TEXT NOT NULL CHECK(difficulty IN ('easy','medium','hard','unknown')),
  topics TEXT NOT NULL, notes TEXT NOT NULL, solved_on TEXT NOT NULL,
  revisit_stage INTEGER NOT NULL CHECK(revisit_stage BETWEEN 0 AND 3), revisit_on TEXT, created_at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX logged ON problem_log(user_id,url,solved_on) WHERE url<>'';
CREATE INDEX reviews ON problem_log(user_id,revisit_on);
CREATE INDEX logged_day ON problem_log(user_id,solved_on);
CREATE TABLE contests(
  id TEXT PRIMARY KEY, platform TEXT NOT NULL REFERENCES judges, name TEXT NOT NULL,
  url TEXT NOT NULL, starts_at INTEGER NOT NULL, duration_s INTEGER NOT NULL CHECK(duration_s>=0),
  fetched_at INTEGER NOT NULL
) STRICT;
CREATE INDEX upcoming ON contests(starts_at);
CREATE TABLE contest_plans(
  user_id TEXT NOT NULL REFERENCES people, contest_id TEXT NOT NULL REFERENCES contests ON DELETE CASCADE,
  PRIMARY KEY(user_id,contest_id)
) STRICT;
CREATE TABLE feeds(
  platform TEXT PRIMARY KEY REFERENCES judges, attempted_at INTEGER NOT NULL, good_at INTEGER, error TEXT
) STRICT;
