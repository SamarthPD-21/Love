/**
 * The API can live on several servers that share one database. NEXT_PUBLIC_API_URL lists them, the
 * preferred one first, separated by commas. Live rooms are kept in each server's own memory, so everyone
 * uses the first one that works and goes back to the preferred one once it answers again.
 */
const SERVERS = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api")
  .split(",")
  .map((url) => url.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const QUICK_MS = 8_000;
/** A sleeping free server needs about a minute to wake up. */
const SEARCH_MS = 75_000;
const RETRY_MS = 3_000;
const RETURN_MS = 30_000;

let active = 0;
let search: Promise<boolean> | null = null;
let gaveUpAt = -Infinity;
const listeners = new Set<() => void>();

export const apiUrl = () => SERVERS[active];
export const socketUrl = () => apiUrl().replace(/\/api$/, "");

/** Runs the listener each time another server takes over. Returns an unsubscribe function. */
export function onServerChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function isUp(index: number, ms: number): Promise<boolean> {
  try {
    return (await fetch(`${SERVERS[index]}/health`, { cache: "no-store", signal: AbortSignal.timeout(ms) })).ok;
  } catch {
    return false;
  }
}

function switchTo(index: number) {
  if (index === active) return;
  const wasPreferred = active === 0;
  active = index;
  listeners.forEach((listener) => listener());
  if (wasPreferred) void returnWhenUp();
}

/** Checks on the clock's half minutes, so both partners move back at about the same moment. */
async function returnWhenUp() {
  let passed = 0;
  while (active !== 0) {
    await sleep(RETURN_MS - (Date.now() % RETURN_MS));
    passed = (await isUp(0, QUICK_MS)) ? passed + 1 : 0;
    // Twice in a row, as a server that is just starting can still drop out.
    if (passed >= 2) switchTo(0);
  }
}

async function look(): Promise<boolean> {
  if (await isUp(0, QUICK_MS)) {
    switchTo(0);
    return true;
  }
  const deadline = Date.now() + SEARCH_MS;
  let found = false;
  const waitFor = async (index: number) => {
    while (!found && Date.now() < deadline) {
      if (await isUp(index, deadline - Date.now())) return index;
      await sleep(RETRY_MS);
    }
    throw new Error("No answer");
  };
  try {
    const index = await Promise.any(SERVERS.map((_, i) => waitFor(i)));
    found = true;
    switchTo(index);
    return true;
  } catch {
    gaveUpAt = Date.now();
    return false;
  }
}

/** Call when a server did not answer. Resolves to whether one is working now. */
export function findServer(): Promise<boolean> {
  if (typeof window === "undefined" || SERVERS.length < 2 || !navigator.onLine) return Promise.resolve(false);
  if (!search && Date.now() - gaveUpAt < RETURN_MS) return Promise.resolve(false);
  return (search ??= look().finally(() => (search = null)));
}
