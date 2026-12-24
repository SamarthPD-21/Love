import { z } from "zod";

/** A study day is a YYYY-MM-DD string decided in one time zone for both people. */
export function studyToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: process.env.STUDY_TZ || "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function addDays(day: string, n: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return date.toISOString().slice(0, 10);
}

/** 23:59 on that day in the study time zone, as a moment. */
export function dayEnd(day: string): Date {
  const wall = Date.parse(`${day}T23:59:00Z`);
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone: process.env.STUDY_TZ || "Asia/Kolkata",
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  });
  const offset = (at: number) => {
    const p = Object.fromEntries(clock.formatToParts(at).map((part) => [part.type, Number(part.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - at;
  };
  // Asked twice so a clock change near midnight is allowed for.
  return new Date(wall - offset(wall - offset(wall)));
}

/** Real calendar dates only: 31 February is refused rather than rolled over. */
export function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export const daySchema = z.string().refine(isDay, "Date must be a real day written as YYYY-MM-DD");

/** The wall-clock time in the study time zone, "HH:MM". */
export function studyClock(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: process.env.STUDY_TZ || "Asia/Kolkata",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
}

/** When a check-in for today is offered. */
export const isEvening = (at: Date = new Date()) => studyClock(at) >= "17:00";

/** 1 is Monday, 7 is Sunday. */
export const weekdayOf = (day: string) => ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const mondayOf = (day: string) => addDays(day, 1 - weekdayOf(day));
