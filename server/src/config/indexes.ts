import { User } from "../models/User";
import { Relationship } from "../models/Relationship";
import { StudyTask } from "../models/StudyTask";
import { StudyTrack } from "../models/StudyTrack";
import { PracticeHandle } from "../models/PracticeHandle";
import { PracticeSolve } from "../models/PracticeSolve";
import { PracticeContest, PracticeFeed } from "../models/PracticeContest";
import { PracticePlan } from "../models/PracticePlan";
import { PracticeTarget } from "../models/PracticeTarget";
import { PracticeSync } from "../models/PracticeSync";
import { StudyBlock, StudyCheckin, StudyClass } from "../models/StudyWeek";
import { Message } from "../models/Message";
import { StudyFocus } from "../models/StudyFocus";
import { StudyNote } from "../models/StudyNote";

const MODELS = [
  User, Relationship, StudyTask, StudyTrack, PracticeHandle, PracticeSolve,
  PracticeContest, PracticeFeed, PracticePlan, PracticeTarget, PracticeSync, Message,
  StudyCheckin, StudyClass, StudyBlock, StudyFocus, StudyNote,
];

/**
 * Waits for the indexes that keep records unique, so none are written before them.
 * One that cannot be built (old duplicates, say) is reported and does not stop the server.
 */
export async function ensureIndexes(): Promise<void> {
  await Promise.all(
    MODELS.map(async (model) => {
      try {
        await (model as { init(): Promise<unknown> }).init();
      } catch (error) {
        console.error(`Indexes for ${model.modelName} could not be built:`, error);
      }
    }),
  );
}
