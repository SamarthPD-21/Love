import api from "@/lib/api";
import { accountOf } from "@/lib/session";
import { useToastStore } from "@/stores/useToastStore";

/*
 * Hugs wait in localStorage until the server has them. Each batch has its own key, so tabs
 * never overwrite each other's, and keeps one id across retries so it is counted once.
 * A batch is "closed" before it is first sent and its count never changes after that.
 */

const MAX_PER_BATCH = 50;
const FLUSH_DELAY_MS = 3000;
/** A tap joins the open batch only this soon after the previous one. */
const JOIN_MS = 5000;
/** Another tab's open batch is taken over only after being quiet this long. Longer than JOIN_MS. */
const ADOPT_MS = 10_000;
const FIRST_RETRY_MS = 2000;
const MAX_RETRY_MS = 30_000;

type Batch = { count: number; closed: boolean; at: number };
export type HugTotals = { myHugs: number; partnerHugs: number };
/** `totals` follow a send from this tab; `sentElsewhere` means another tab got one through. */
export type HugChange = { totals?: HugTotals; sentElsewhere?: boolean };

const listeners = new Set<(change: HugChange) => void>();
const emit = (change: HugChange) => listeners.forEach((listener) => listener(change));

let account: string | null = null;
let openKey: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;
let backingOff = false;
let retryMs = FIRST_RETRY_MS;
let warned = false;

const prefix = (userId: string) => `hug-batch:${userId}:`;

function read(key: string): Batch | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return typeof value?.count === "number" ? (value as Batch) : null;
  } catch {
    return null;
  }
}

const write = (key: string, batch: Batch) => localStorage.setItem(key, JSON.stringify(batch));

function waiting(userId: string): [string, Batch][] {
  return Object.keys(localStorage)
    .filter((key) => key.startsWith(prefix(userId)))
    .flatMap((key): [string, Batch][] => {
      const batch = read(key);
      return batch ? [[key, batch]] : [];
    })
    .sort((a, b) => a[1].at - b[1].at);
}

export function pendingHugs(userId: string): number {
  return waiting(userId).reduce((sum, [, batch]) => sum + batch.count, 0);
}

export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // randomUUID is missing on pages served over plain http.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function schedule(delay: number): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    backingOff = false;
    void flush();
  }, delay);
}

function closeOpenBatch(): void {
  const batch = openKey ? read(openKey) : null;
  if (openKey && batch && !batch.closed) write(openKey, { ...batch, closed: true });
  openKey = null;
}

export function addHug(): void {
  if (!account) return;
  const now = Date.now();
  let batch = openKey ? read(openKey) : null;
  if (!batch || batch.closed || batch.count >= MAX_PER_BATCH || now - batch.at >= JOIN_MS) {
    closeOpenBatch();
    openKey = prefix(account) + newId();
    batch = { count: 0, closed: false, at: now };
  }
  write(openKey!, { count: batch.count + 1, closed: false, at: now });
  emit({});
  if (!backingOff) schedule(FLUSH_DELAY_MS);
}

/** Sends what is ready, oldest first, one request at a time. */
async function flush(): Promise<void> {
  const userId = account;
  if (!userId || sending) return;
  sending = true;
  try {
    for (;;) {
      const now = Date.now();
      let wait = Infinity;
      const next = waiting(userId).find(([key, batch]) => {
        if (batch.closed) return true;
        const left = batch.at + (key === openKey ? FLUSH_DELAY_MS : ADOPT_MS) - now;
        if (left > 0) wait = Math.min(wait, left);
        return left <= 0;
      });
      if (!next) {
        if (wait < Infinity) schedule(wait);
        return;
      }
      // Never send one account's hugs under another's session.
      if (account !== userId || accountOf(localStorage.getItem("home-token")) !== userId) return;

      const [key, batch] = next;
      if (!batch.closed) write(key, { ...batch, closed: true });
      if (key === openKey) openKey = null;
      const { data } = await api.post("/users/hugs", { count: batch.count, batchId: key.slice(prefix(userId).length) });
      if (!data.success) throw new Error("Hug request did not succeed");
      localStorage.removeItem(key);
      retryMs = FIRST_RETRY_MS;
      warned = false;
      if (account === userId) emit({ totals: data.noRelationship ? { myHugs: 0, partnerHugs: 0 } : data });
    }
  } catch {
    if (account !== userId) return;
    if (!warned) {
      warned = true;
      useToastStore.getState().showToast("Hugs will try again shortly.", "info");
    }
    backingOff = true;
    schedule(retryMs);
    retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
  } finally {
    sending = false;
    if (account && account !== userId) schedule(0);
  }
}

/** Sends an account's waiting hugs for as long as it is signed in. Returns the stop function. */
export function startHugSync(userId: string): () => void {
  account = userId;
  openKey = null;
  retryMs = FIRST_RETRY_MS;
  backingOff = false;
  warned = false;

  const onOnline = () => {
    retryMs = FIRST_RETRY_MS;
    backingOff = false;
    void flush();
  };
  const onStorage = (event: StorageEvent) => {
    if (!event.key?.startsWith(prefix(userId))) return;
    emit(event.newValue === null ? { sentElsewhere: true } : {});
  };
  const onPageHide = () => closeOpenBatch();

  window.addEventListener("online", onOnline);
  window.addEventListener("storage", onStorage);
  window.addEventListener("pagehide", onPageHide);
  void flush();

  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pagehide", onPageHide);
    closeOpenBatch();
    if (timer) clearTimeout(timer);
    timer = null;
    account = null;
  };
}

export function onHugChange(listener: (change: HugChange) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
