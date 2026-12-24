import type { Platform } from "../../models/PracticeHandle";

interface JudgeSolve {
  key: string;
  title: string;
  url: string | null;
  difficulty: string | null;
  solvedAt: number;
}

export interface JudgeSnapshot {
  platform: Platform;
  solved: number;
  easy: number | null;
  medium: number | null;
  hard: number | null;
  rating: number | null;
  maxRating: number | null;
  rankLabel: string | null;
  contests: number | null;
  solves: JudgeSolve[];
  /** The solves go all the way back to the first submission. */
  fullHistory?: boolean;
}

export interface JudgeContest {
  id: string;
  platform: Platform;
  name: string;
  url: string;
  startsAt: number;
  durationS: number;
}

export type JudgeFetcher = (url: string, init?: RequestInit) => Promise<Response>;
export type Wait = (milliseconds: number) => Promise<void>;

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

export function record(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function finite(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function string(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function requireRecord(value: unknown, label: string): Record<string, unknown> {
  const parsed = record(value);
  if (!parsed) throw new Error(`Invalid ${label} response`);
  return parsed;
}

export function requireOk(response: Response, label: string): void {
  if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}`);
}

export async function responseText(response: Response, label: string): Promise<string> {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new Error(`${label} response exceeded 4 MB`);
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error(`${label} response exceeded 4 MB`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function responseJson(response: Response, label: string): Promise<unknown> {
  return JSON.parse(await responseText(response, label)) as unknown;
}

export function fetchOptions(): RequestInit {
  return {
    headers: { "User-Agent": "study-planner", Accept: "application/json, text/html" },
    signal: AbortSignal.timeout(8_000),
    redirect: "error",
  };
}
