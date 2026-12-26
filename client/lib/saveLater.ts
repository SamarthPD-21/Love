import type { AxiosRequestConfig } from "axios";
import { queryClient } from "@/lib/queryClient";
import { useToastStore } from "@/stores/useToastStore";

/*
 * Switches people tap back and forth (hearts, likes, ticks) change on screen at once and are saved a
 * moment after the last tap. Taps that end where they began save nothing.
 */

const WAIT_MS = 3000;

/** Lets the request finish when the page is closed right after it starts. */
const OUTLIVES_PAGE: AxiosRequestConfig = { adapter: "fetch", fetchOptions: { keepalive: true } };

type Switch = {
  value: boolean;
  /** Sends the final value. Goes with this request config. */
  send: (value: boolean, config: AxiosRequestConfig) => Promise<unknown>;
  /** Puts the switch back on screen when it could not be saved. */
  undo: (value: boolean) => void;
};
type Waiting = Switch & { stored: boolean; timer: ReturnType<typeof setTimeout> };

const waiting = new Map<string, Waiting>();
const sending = new Map<string, Waiting>();

async function save(key: string) {
  const entry = waiting.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  waiting.delete(key);
  if (entry.value === entry.stored) return;
  sending.set(key, entry);
  /** False when the account was signed out meanwhile, or a later save of this switch took over. */
  const done = () => sending.get(key) === entry && sending.delete(key);
  try {
    await entry.send(entry.value, OUTLIVES_PAGE);
    // A list asked for before the save may have arrived with the old value.
    if (done() && !waiting.has(key)) entry.undo(entry.value);
  } catch (error) {
    console.error("Failed to save a change:", error);
    // Tapped again meanwhile: that tap decides.
    if (!done() || waiting.has(key)) return;
    entry.undo(entry.stored);
    useToastStore.getState().showToast("Couldn't save that change. Try again.", "error");
  }
}

export function saveLater(key: string, change: Switch) {
  const before = waiting.get(key);
  if (before) clearTimeout(before.timer);
  waiting.set(key, {
    ...change,
    stored: before ? before.stored : !change.value,
    timer: setTimeout(() => void save(key), WAIT_MS),
  });
}

/** Saves everything that is waiting, for when its page is left. */
export function saveNow() {
  for (const key of [...waiting.keys()]) void save(key);
}

/** Forgets taps not yet saved: they belong to the account that is signing out. */
export function dropWaiting() {
  for (const entry of waiting.values()) clearTimeout(entry.timer);
  waiting.clear();
  sending.clear();
}

// A refresh does not know about taps still on their way, so they are put back on top of it.
queryClient.getQueryCache().subscribe((event) => {
  if (event.type !== "updated" || event.action.type !== "success" || event.action.manual) return;
  for (const [key, change] of sending) if (!waiting.has(key)) change.undo(change.value);
  for (const change of waiting.values()) change.undo(change.value);
});

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", saveNow);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && saveNow());
}
