/**
 * Copies study data from a copy of the DUO planner database into Love.
 *
 * Usage (from server/):
 *   npx tsx scripts/import-duo.ts --db <copy.db> --samu <love email> --sansu <love email> [--apply]
 *
 * Without --apply nothing is written. Connects to MONGODB_URI, as the server does.
 */
import "./import-duo/require-sqlite";
import dotenv from "dotenv";
dotenv.config();

import { parseArgs } from "node:util";
import mongoose from "mongoose";
import { runImport } from "./import-duo/run";

const USAGE = "Usage: npx tsx scripts/import-duo.ts --db <copy.db> --samu <email> --sansu <email> [--apply]";

async function main() {
  const { values } = parseArgs({
    options: {
      db: { type: "string" },
      samu: { type: "string" },
      sansu: { type: "string" },
      apply: { type: "boolean", default: false },
    },
  });
  const { db, samu, sansu, apply } = values;
  if (!db || !samu || !sansu) throw new Error(USAGE);
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");

  // Connecting must not create collections or indexes; an import creates the ones it needs.
  mongoose.set("autoIndex", false);
  mongoose.set("autoCreate", false);
  await mongoose.connect(uri);
  const { ok } = await runImport({ dbPath: db, samu, sansu, apply });
  if (!ok) process.exitCode = 1;
}

main()
  .catch((error: Error) => {
    console.error(`Import failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
