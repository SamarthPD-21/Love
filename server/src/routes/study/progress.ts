import type { Account } from "../../middleware/auth";
import { Router } from "express";
import { Types } from "mongoose";
import { z } from "zod";
import { StudyFocus } from "../../models/StudyFocus";
import { StudyTask } from "../../models/StudyTask";
import { addDays, studyToday } from "../../services/studyDay";
import { handle, parse, people, Refusal } from "./today";

const router = Router();
type Day = { date: string; minutes: number; tasks: number };
type Total = { _id: { userId: Types.ObjectId; date: string }; total: number };

export function progressStats(history: Day[], today: string, year: number) {
  let minutes = 0, daysStudied = 0, longestRun = 0, run = 0, annualRun = 0;
  let last = "";
  for (const day of history) {
    if (!day.minutes) continue;
    const consecutive = last && addDays(last, 1) === day.date;
    run = consecutive ? run + 1 : 1;
    if (day.date.startsWith(`${year}-`)) {
      minutes += day.minutes;
      daysStudied++;
      annualRun = consecutive ? annualRun + 1 : 1;
      longestRun = Math.max(longestRun, annualRun);
    }
    last = day.date;
  }
  return { minutes, daysStudied, longestRun, currentRun: last >= addDays(today, -1) ? run : 0 };
}

router.get(
  "/progress",
  handle(async (req, res) => {
    const today = studyToday();
    const current = Number(today.slice(0, 4));
    const year = Number(parse(z.string().regex(/^\d{4}$/), req.query.year ?? String(current)));
    if (year < 2000 || year > current) throw new Refusal(400, "Choose a year from 2000 through this year");

    const { me, partner } = await people(req);
    const match = { userId: { $in: partner ? [me._id, partner._id] : [me._id] }, date: { $lte: today } };
    const group = { userId: "$userId", date: "$date" };
    const [focus, tasks] = await Promise.all([
      StudyFocus.aggregate<Total>([
        { $match: match },
        { $group: { _id: group, total: { $sum: "$minutes" } } },
      ]),
      StudyTask.aggregate<Total>([
        { $match: { ...match, done: true } },
        { $group: { _id: group, total: { $sum: 1 } } },
      ]),
    ]);

    let firstYear = current;
    function view(user: Account) {
      const totals = new Map<string, Day>();
      const day = (date: string) => totals.get(date) ?? { date, minutes: 0, tasks: 0 };
      for (const [field, rows] of [["minutes", focus], ["tasks", tasks]] as const) {
        for (const { _id, total } of rows) {
          if (!_id.userId.equals(user._id)) continue;
          totals.set(_id.date, { ...day(_id.date), [field]: total });
        }
      }
      const history = [...totals.keys()].sort().map(day);
      if (history.length) firstYear = Math.min(firstYear, Number(history[0].date.slice(0, 4)));
      return {
        _id: user._id,
        name: user.name,
        recent: Array.from({ length: 14 }, (_, i) => day(addDays(today, i - 13))),
        days: history.filter((d) => d.date.startsWith(`${year}-`)),
        stats: progressStats(history, today, year),
      };
    }

    const mine = view(me);
    const theirs = partner ? view(partner) : null;
    res.json({ success: true, data: { today, year, firstYear, me: mine, partner: theirs } });
  })
);

export default router;
