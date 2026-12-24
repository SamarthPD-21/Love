import { Types } from "mongoose";
import { StudyFocus, IStudyFocus } from "../models/StudyFocus";

/** Only ever for the person who saved it. */
export const focusView = ({ _id, date, minutes, trackId, taskId, note, createdAt }: IStudyFocus) => ({
  _id,
  date,
  minutes,
  trackId,
  taskId,
  note,
  createdAt,
});

/** One person's minutes by day. All that is ever read of a partner's focus. */
export async function focusMinutes(userId: Types.ObjectId, from: string, to = from) {
  const rows = await StudyFocus.find({ userId, date: { $gte: from, $lte: to } })
    .select("-_id date minutes")
    .lean();
  return (date: string) => rows.reduce((sum, row) => (row.date === date ? sum + row.minutes : sum), 0);
}
