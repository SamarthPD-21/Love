import { z } from "zod";
import { PLATFORMS } from "../models/PracticeHandle";
import { BLOCK_KINDS, CLOCK } from "../models/StudyWeek";
import { daySchema } from "./studyDay";

// What the study screens accept. No side effects, so the importer can hold the planner to the same.

export const text = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine((value) => [...value].length <= max, `${label} can be up to ${max} characters`);

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

export const taskFields = z.object({
  title: text("Title", 200),
  date: daySchema,
  trackId: objectId.nullable(),
  estMinutes: z.number().int().min(1).max(1440),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  pinned: z.boolean(),
});

export const trackFields = z.object({
  name: text("Name", 80),
  emoji: z.string().trim().max(16),
  color: z.string().trim().max(32),
});

export const MAX_MILESTONES = 100;

export const about = z
  .string()
  .trim()
  .refine((value) => [...value].length <= 2000, "Can be up to 2000 characters");

export const goalFields = z.object({
  title: text("Title", 200),
  description: about,
  trackId: objectId.nullable(),
  targetDay: daySchema.nullable(),
  done: z.boolean(),
});

export const stepTitle = text("Title", 200);

export const deadlineFields = z.object({
  title: text("Title", 200),
  day: daySchema,
  who: objectId.nullable(),
  note: about,
  isEstimate: z.boolean(),
});

/** Counted by characters, so an emoji is one, and stored as typed. */
export const prose = (max: number) =>
  z.string().refine((value) => [...value].length <= max, `Can be up to ${max} characters`);

export const line = prose(200).transform((value) => value.trim());

export const clock = z.string().regex(CLOCK, "Must be a time written as HH:MM");

export const checkinChange = z
  .object({
    energy: z.number().int().min(1).max(5),
    mood: z.number().int().min(1).max(5),
    hours: z.number().min(0).max(24).nullable(),
    wins: prose(2000),
    blockers: prose(2000),
    tomorrow: prose(2000),
  })
  .partial();

export const classFields = z.object({
  title: text("Title", 200),
  weekday: z.number().int().min(1).max(7),
  start: clock,
  end: clock,
  place: line,
  who: objectId.nullable(),
  note: prose(2000),
});

export const blockFields = z.object({
  title: text("Title", 200),
  date: daySchema,
  start: clock,
  end: clock,
  trackId: objectId.nullable(),
  kind: z.enum(BLOCK_KINDS),
  done: z.boolean(),
});

export const newFocus = z.object({
  requestId: z.string().uuid(),
  date: daySchema,
  minutes: z.number().int().min(1).max(1440),
  trackId: objectId.nullable().default(null),
  taskId: objectId.nullable().default(null),
  note: z
    .string()
    .trim()
    .refine((value) => [...value].length <= 1000, "Can be up to 1000 characters")
    .default(""),
});

export const handleSchema = z.object({
  platform: z.enum(PLATFORMS),
  handle: z.string().regex(/^(?:[A-Za-z0-9][A-Za-z0-9_.-]{0,39})?$/, "That does not look like a handle"),
  /** The handle the person saw, "" for none. */
  expected: z.string().max(40),
});
