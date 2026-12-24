/** Imported first: on an older Node the planner reader would fail with a stack trace. */
try {
  require("node:sqlite");
} catch {
  console.error(`Import failed: reading the planner database needs Node 22.13 or newer; this is ${process.version}.`);
  process.exit(1);
}
