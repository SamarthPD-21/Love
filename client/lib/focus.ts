/**
 * The one focus timer, kept per account on this device. Time is always worked out from
 * timestamps, so sleep, a hidden tab or a reload cannot change it.
 */
import { useMemo, useSyncExternalStore } from "react";
import axios from "axios";
import api from "@/lib/api";
import { getStoredToken } from "@/lib/auth";
import { queryClient } from "@/lib/queryClient";
import { accountOf } from "@/lib/session";

type Links = { trackId: string | null; taskId: string | null };
export type FocusInput = Links & { date: string; minutes: number; note: string };
export type Unsaved = FocusInput & { requestId: string };
export type FocusTimer = Links & {
  requestId: string;
  /** The study day it started on. */
  date: string;
  /** Seconds to count down from; null counts up. */
  goal: number | null;
  /** Milliseconds from earlier runs, and when the current run began (null while paused). */
  banked: number;
  since: number | null;
  /** Which 25/5 round this is, or the rounds finished when resting. */
  round: number | null;
  rest: boolean;
};
export type Offer = Links & { rounds: number; next: "break" | "focus" };
export type Slot = "pending" | "manual";
export type FocusStore = {
  timer: FocusTimer | null;
  /** A save of the timer or of hand-added time that has not been confirmed. Never changed once made. */
  pending: Unsaved | null;
  manual: Unsaved | null;
  offer: Offer | null;
};
export type Problem = "failed" | "conflict" | "task" | "track" | "rejected" | "short";
export type SaveState = { busy?: boolean; problem?: Problem };

export const ROUND = { focus: 25, short: 5, long: 15, set: 4 };
export const breakMinutes = (rounds: number) => (rounds % ROUND.set === 0 ? ROUND.long : ROUND.short);

const EMPTY: FocusStore = { timer: null, pending: null, manual: null, offer: null };
const key = (uid: string) => `love.focus.${uid}`;

/** Used only when the browser refuses to store; it then lasts until reload. */
const memory = new Map<string, string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function raw(uid: string): string | null {
  try {
    return memory.get(key(uid)) ?? localStorage.getItem(key(uid));
  } catch {
    return memory.get(key(uid)) ?? null;
  }
}

function parse(text: string | null): FocusStore {
  try {
    return text ? { ...EMPTY, ...(JSON.parse(text) as Partial<FocusStore>) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export const readFocus = (uid: string) => parse(raw(uid));

function write(uid: string, change: Partial<FocusStore>) {
  const text = JSON.stringify({ ...readFocus(uid), ...change });
  try {
    localStorage.setItem(key(uid), text);
    memory.delete(key(uid));
  } catch {
    memory.set(key(uid), text);
  }
  emit();
}

export function elapsedMs(timer: FocusTimer, now = Date.now()): number {
  const run = timer.since === null ? 0 : Math.max(0, now - timer.since);
  return Math.min((timer.goal ?? 86_400) * 1000, timer.banked + run);
}
export const isUp = (timer: FocusTimer, now = Date.now()) =>
  timer.goal !== null && elapsedMs(timer, now) >= timer.goal * 1000;

export function startFocus(
  uid: string,
  input: Links & { date: string; goal: number | null; round?: number; rest?: boolean },
): boolean {
  const { timer, pending } = readFocus(uid);
  if (timer || pending) return false;
  const requestId = crypto.randomUUID();
  write(uid, { timer: { round: null, rest: false, ...input, requestId, banked: 0, since: Date.now() }, offer: null });
  void confirmDay(uid, requestId);
  return true;
}

/**
 * The day on screen can still be yesterday's just after midnight. The timer starts at once;
 * then the server is asked what day it is. If it can't be reached, the day on screen stays.
 */
async function confirmDay(uid: string, requestId: string) {
  try {
    const { today } = (await api.get<{ data: { today: string } }>("/study/today")).data.data;
    const { timer, pending } = readFocus(uid);
    if (timer?.requestId === requestId && !pending && today > timer.date) write(uid, { timer: { ...timer, date: today } });
  } catch {}
}

export function pauseFocus(uid: string) {
  const { timer } = readFocus(uid);
  if (timer && timer.since !== null) write(uid, { timer: { ...timer, banked: elapsedMs(timer), since: null } });
}

export function resumeFocus(uid: string) {
  const { timer, pending } = readFocus(uid);
  if (timer && !pending && timer.since === null && !isUp(timer)) write(uid, { timer: { ...timer, since: Date.now() } });
}

/** Stops a running timer whose time is up. True only for the call that stopped it. */
export function settleFocus(uid: string): boolean {
  const { timer } = readFocus(uid);
  if (!timer || timer.since === null || !isUp(timer)) return false;
  pauseFocus(uid);
  return true;
}

export function discardFocus(uid: string, slot: Slot = "pending") {
  setState(uid, slot, {});
  write(uid, slot === "manual" ? { manual: null } : { timer: null, pending: null, offer: null });
}

export const setOffer = (uid: string, offer: Offer | null) => write(uid, { offer });

let states: Record<string, SaveState> = {};
function setState(uid: string, slot: Slot, state: SaveState) {
  states = { ...states, [`${uid}.${slot}`]: state };
  emit();
}

const sameLink = (stored: string | null, sent: string | null) => stored === sent || stored === null || sent === null;

/** The stored record is this entry: only links may differ, as they are cleared when a task or track goes. */
function matches(stored: (FocusInput & object) | undefined, sent: Unsaved): boolean {
  return (
    !!stored &&
    stored.date === sent.date &&
    stored.minutes === sent.minutes &&
    stored.note === sent.note &&
    sameLink(stored.trackId, sent.trackId) &&
    sameLink(stored.taskId, sent.taskId)
  );
}

function saved(uid: string, slot: Slot, entry: Unsaved) {
  const store = readFocus(uid);
  if (store[slot]?.requestId !== entry.requestId) return;
  if (slot === "manual") return write(uid, { manual: null });
  const { timer } = store;
  const round = timer && timer.requestId === entry.requestId && isUp(timer) ? timer.round : null;
  write(uid, {
    pending: null,
    timer: null,
    offer: round ? { rounds: round, next: "break", trackId: entry.trackId, taskId: entry.taskId } : null,
  });
}

async function send(uid: string, slot: Slot): Promise<void> {
  const entry = readFocus(uid)[slot];
  // Another account may have signed in from a second tab: its token must never carry this entry.
  if (!entry || states[`${uid}.${slot}`]?.busy || accountOf(getStoredToken()) !== uid) return;
  setState(uid, slot, { busy: true });
  let problem: Problem | undefined;
  try {
    await api.post("/study/focus", entry);
  } catch (error) {
    problem = "failed";
    if (axios.isAxiosError(error)) {
      const { status, data } = error.response ?? {};
      if (status === 409) problem = matches(data?.focus, entry) ? undefined : "conflict";
      else if (status === 404 && data?.error === "Task not found") problem = "task";
      else if (status === 404 && data?.error === "Track not found") problem = "track";
      else if (status === 400) problem = "rejected";
    }
  }
  if (!problem) saved(uid, slot, entry);
  setState(uid, slot, { problem });
  if (!problem) {
    void queryClient.invalidateQueries({ queryKey: ["study", "today"] });
    void queryClient.invalidateQueries({ queryKey: ["study", "week"] });
    void queryClient.invalidateQueries({ queryKey: ["study", "progress"] });
  }
}

/** Freezes the timer on the first save; later calls resend the same entry. */
export function saveTimer(uid: string): Promise<void> {
  const { timer, pending } = readFocus(uid);
  if (!pending) {
    if (!timer || timer.rest) return Promise.resolve();
    const minutes = Math.min(1440, Math.floor(elapsedMs(timer) / 60_000));
    if (minutes < 1) {
      setState(uid, "pending", { problem: "short" });
      return Promise.resolve();
    }
    const { requestId, date, trackId, taskId } = timer;
    pauseFocus(uid);
    write(uid, { pending: { requestId, date, trackId, taskId, minutes, note: "" } });
  }
  return send(uid, "pending");
}

/** False when earlier hand-added time is still waiting to be saved, so this one was not taken. */
export function addByHand(uid: string, input: FocusInput): boolean {
  if (readFocus(uid).manual) return false;
  write(uid, { manual: { ...input, requestId: crypto.randomUUID() } });
  void send(uid, "manual");
  return true;
}

/** Sends an unsaved entry again, changed only as far as the last answer asked for. */
export function retrySave(uid: string, slot: Slot): Promise<void> {
  const entry = readFocus(uid)[slot];
  const problem = states[`${uid}.${slot}`]?.problem;
  if (!entry || states[`${uid}.${slot}`]?.busy) return Promise.resolve();
  const next = { ...entry };
  if (problem === "conflict") next.requestId = crypto.randomUUID();
  if (problem === "task") next.taskId = null;
  if (problem === "track") next.trackId = null;
  const { timer } = readFocus(uid);
  write(uid, {
    [slot]: next,
    ...(slot === "pending" && timer && { timer: { ...timer, requestId: next.requestId } }),
  });
  return send(uid, slot);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useFocusStore(uid: string): FocusStore {
  const text = useSyncExternalStore(subscribe, () => raw(uid), () => null);
  return useMemo(() => parse(text), [text]);
}

const IDLE: SaveState = {};
export const useSaveState = (uid: string, slot: Slot) =>
  useSyncExternalStore(subscribe, () => states[`${uid}.${slot}`] ?? IDLE, () => IDLE);

/** Whole seconds gone. Only the component that shows them re-renders. */
export function useElapsed(timer: FocusTimer): number {
  return useSyncExternalStore(
    (listener) => {
      const tick = setInterval(listener, 250);
      document.addEventListener("visibilitychange", listener);
      return () => {
        clearInterval(tick);
        document.removeEventListener("visibilitychange", listener);
      };
    },
    () => Math.floor(elapsedMs(timer) / 1000),
    () => 0,
  );
}

/** What the clock reads: time left when counting down, time gone otherwise. */
export function clockText(timer: FocusTimer, elapsed: number): string {
  const total = timer.goal === null ? elapsed : timer.goal - elapsed;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(total % 60)}` : `${m}:${two(total % 60)}`;
}

export function focusText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : "", m || !h ? `${m} min` : ""].filter(Boolean).join(" ");
}
