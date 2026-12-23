import type { JudgeSnapshot } from "./types";
import { fetchOptions, requireOk, responseText, type JudgeFetcher } from "./types";

function firstNumber(source: string, patterns: readonly RegExp[]): number | null {
  for (const pattern of patterns) {
    const match = pattern.exec(source);
    if (!match) continue;
    const value = Number(match[1].replace(/,/g, ""));
    if (Number.isFinite(value)) return value;
  }
  return null;
}

function parseCodeChef(html: string): JudgeSnapshot {
  const solved = firstNumber(html, [
    /Total\s+Problems\s+Solved\s*:\s*<\/?[^>]*>\s*([\d,]+)/i,
    /Total\s+Problems\s+Solved\s*:\s*([\d,]+)/i,
  ]);
  if (solved === null || !Number.isSafeInteger(solved))
    throw new Error("CodeChef profile did not contain solved-problem data");

  const rating = firstNumber(html, [
    /class=["'][^"']*rating-number[^"']*["'][^>]*>\s*([\d,]+)/i,
    /currentRating\s*=\s*["']?([\d,]+)/i,
  ]);
  const maxRating = firstNumber(html, [
    /highestRating\s*=\s*["']?([\d,]+)/i,
    /Highest\s+Rating\s*[:<][^0-9]*([\d,]+)/i,
  ]);
  const starMatch = /class=["'][^"']*rating-star[^"']*["'][^>]*>\s*([^<]+)/i.exec(html);
  const stars = starMatch?.[1]?.trim() ?? null;
  return {
    platform: "codechef",
    solved,
    easy: null,
    medium: null,
    hard: null,
    rating,
    maxRating,
    rankLabel: stars || null,
    contests: null,
    solves: [],
  };
}

export async function fetchCodeChef(handle: string, fetcher: JudgeFetcher = fetch): Promise<JudgeSnapshot> {
  const url = `https://www.codechef.com/users/${encodeURIComponent(handle)}`;
  const response = await fetcher(url, {
    ...fetchOptions(),
    headers: { "User-Agent": "study-planner", Accept: "text/html" },
  });
  requireOk(response, "CodeChef");
  return parseCodeChef(await responseText(response, "CodeChef"));
}
