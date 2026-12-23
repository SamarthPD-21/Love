import type { Platform, Track } from "@/lib/study";

// Sizes are in pixels: the root font shrinks on phones and these must not.
const calm = "motion-reduce:transition-none! motion-reduce:active:transform-none!";

export const card = "rounded-2xl border border-border bg-card p-4";
export const heading = "text-[18px] font-semibold text-foreground";
export const meta = "text-[13px] leading-5 text-muted-foreground tabular-nums";
export const button = `inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-[14px] font-semibold text-foreground hover:bg-muted disabled:opacity-50 ${calm}`;
export const primaryButton = `inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50 ${calm}`;
export const linkButton = `inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 text-[14px] font-semibold text-primary disabled:opacity-50 ${calm}`;
export const field =
  "w-full min-w-0 min-h-[44px] rounded-xl border border-border bg-card px-3 text-[16px] text-foreground motion-reduce:transition-none motion-reduce:focus:transform-none";
export const label = "mb-1 block text-[13px] font-semibold text-muted-foreground";
export const checkbox = "h-[22px] w-[22px] shrink-0 cursor-pointer accent-[var(--primary)] disabled:cursor-default";

/** Pine marks the signed-in person, clay the partner. */
export const person = {
  me: { text: "text-[#206149] dark:text-[#91D6B5]", fill: "bg-[#206149] dark:bg-[#91D6B5]" },
  partner: { text: "text-[#963F30] dark:text-[#FFAC98]", fill: "bg-[#963F30] dark:bg-[#FFAC98]" },
} as const;
export type Who = keyof typeof person;

export const platformName: Record<Platform, string> = {
  leetcode: "LeetCode",
  codeforces: "Codeforces",
  codechef: "CodeChef",
};

export const trackLabel = (track: Track) => `${track.emoji || "📘"} ${track.name}`;

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export const formatDay = (day: string) => dayFormat.format(new Date(`${day}T12:00:00Z`));

const momentFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
export const formatMoment = (iso: string) => momentFormat.format(new Date(iso));
