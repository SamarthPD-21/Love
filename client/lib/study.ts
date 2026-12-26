import { useEffect } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient, queryOptions } from "@tanstack/react-query";
import axios from "axios";
import api from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useToastStore } from "@/stores/useToastStore";

export type Track = { _id: string; userId: string; name: string; emoji: string; color: string; sort: number };
export type Priority = 1 | 2 | 3;
export type Task = {
  _id: string; userId: string; date: string; title: string; trackId: string | null;
  estMinutes: number; priority: Priority; pinned: boolean; done: boolean;
  doneAt: string | null; createdAt: string;
};
export type Checkin = {
  date: string; energy: number | null; mood: number | null; hours: number | null;
  wins: string; blockers: string; tomorrow: string;
};
export type ClassSlot = {
  _id: string; title: string; weekday: number; start: string; end: string; place: string;
  who: string | null; note: string; canEdit: boolean;
};
export type BlockKind = "focus" | "dsa" | "class" | "other";
export type Block = {
  _id: string; userId: string; date: string; start: string; end: string; title: string;
  trackId: string | null; kind: BlockKind; done: boolean; canEdit: boolean;
};
export type FocusEntry = {
  _id: string; date: string; minutes: number; trackId: string | null; taskId: string | null;
  note: string; createdAt: string;
};
export type TaskTotals = { total: number; done: number; doneMinutes: number };
export type WeekDay = {
  date: string;
  tasks: { me: TaskTotals; partner: TaskTotals | null };
  focus: { me: number; partner: number | null };
  classes: ClassSlot[]; blocks: Block[]; deadlines: Deadline[]; goals: Goal[];
  contests: { _id: string; name: string; start: string; end: string; going: string[] }[];
  /** Mine only; of the partner's there is nothing but whether there is one. */
  checkin: Checkin | null;
  partnerCheckedIn: boolean;
};
export type StudyWeek = {
  today: string; evening: boolean; from: string; joined: boolean;
  me: { _id: string; name: string }; partner: { _id: string; name: string } | null;
  tracks: Track[]; days: WeekDay[];
};
export type StudyPartner = {
  _id: string; name: string; avatar?: string; tracks: Track[]; tasks: Task[]; checkedIn: boolean;
  /** All there is of their focus time: the day's total. */
  focusMinutes: number;
};
export type StudyToday = {
  today: string;
  date: string;
  evening: boolean;
  me: {
    tracks: Track[]; tasks: Task[]; carry: Task[]; checkin: Checkin | null;
    focus: FocusEntry[]; focusMinutes: number;
  };
  partner: StudyPartner | null;
};

export type Platform = "leetcode" | "codeforces" | "codechef";
export type PracticeHandle = {
  platform: Platform; handle: string; ok: boolean | null; error: string | null;
  solved: number | null; rating: number | null; fetchedAt: string | null; lastGoodAt: string | null;
};
export type Solve = {
  platform: Platform; title: string; url: string | null; difficulty: string | null; solvedAt: string;
};
export type PracticePerson = {
  _id: string; name: string; avatar?: string; target: number; todayCount: number;
  handles: PracticeHandle[]; todaySolves: Solve[]; history: { date: string; count: number }[];
};
export type Contest = {
  _id: string; platform: Platform; name: string; url: string;
  startsAt: string; durationS: number; going: string[];
};
export type StudyPractice = {
  today: string; me: PracticePerson; partner: PracticePerson | null;
  contests: Contest[]; syncing: boolean;
};

export type TaskInput = {
  title: string; date?: string; trackId?: string | null;
  estMinutes?: number; priority?: Priority; pinned?: boolean;
};
export type TrackInput = { name: string; emoji?: string; color?: string };

export type Milestone = { _id: string; title: string; done: boolean; sort: number };
export type Goal = {
  _id: string; userId: string; title: string; description: string; trackId: string | null;
  targetDay: string | null; done: boolean; milestones: Milestone[];
};
export type Deadline = {
  _id: string; title: string; day: string; who: string | null; note: string;
  isEstimate: boolean; canEdit: boolean;
};
export type StudyGoals = {
  today: string; joined: boolean;
  me: { _id: string; name: string }; partner: { _id: string; name: string } | null;
  tracks: Track[]; goals: Goal[]; deadlines: Deadline[];
};

type Area = "today" | "practice" | "goals" | "week" | "notes";
type Envelope<T> = { success: true; data: T };

const todayKey = ["study", "today"] as const;
const practiceKey = ["study", "practice"] as const;
export const goalsKey = ["study", "goals"] as const;
const progressKey = ["study", "progress"] as const;
const weekKey = ["study", "week"] as const;

export function errorText(error: unknown, fallback = "Something went wrong. Try again."): string {
  if (axios.isAxiosError<{ error?: string }>(error)) return error.response?.data?.error || fallback;
  return fallback;
}

// The server decides what day it is, so ask again every minute and on coming back to the page.
const DAY_CHECK_MS = 60_000;
const freshness = { staleTime: 30_000, refetchOnWindowFocus: "always" } as const;

export const todayQuery = (date?: string) =>
  queryOptions({
    queryKey: date ? [...todayKey, date] : todayKey,
    queryFn: async () => {
      const res = await api.get<Envelope<StudyToday>>("/study/today", { params: date ? { date } : undefined });
      return res.data.data;
    },
    staleTime: 30_000,
  });

export function useStudyToday(date?: string) {
  return useQuery({ ...todayQuery(date), ...freshness, refetchInterval: DAY_CHECK_MS });
}

export function useStudyPractice() {
  return useQuery({
    queryKey: practiceKey,
    queryFn: async () => (await api.get<Envelope<StudyPractice>>("/study/practice")).data.data,
    ...freshness,
    refetchInterval: (query) => (query.state.data?.syncing ? 5_000 : DAY_CHECK_MS),
  });
}

export function useStudyGoals() {
  return useQuery({
    queryKey: goalsKey,
    queryFn: async () => (await api.get<Envelope<StudyGoals>>("/study/goals")).data.data,
    ...freshness,
    refetchInterval: DAY_CHECK_MS,
  });
}

/** No `from` asks for the week the server is in. The week on screen stays while the next one loads. */
export function useStudyWeek(from: string | null) {
  return useQuery({
    queryKey: [...weekKey, from ?? "now"],
    queryFn: async () =>
      (await api.get<Envelope<StudyWeek>>("/study/week", { params: from ? { from } : undefined })).data.data,
    placeholderData: keepPreviousData,
    ...freshness,
    refetchInterval: DAY_CHECK_MS,
  });
}

export type ProgressDay = { date: string; minutes: number; tasks: number };
export type ProgressPerson = {
  _id: string; name: string; recent: ProgressDay[]; days: ProgressDay[];
  stats: { minutes: number; daysStudied: number; longestRun: number; currentRun: number };
};
type StudyProgress = {
  today: string; year: number; firstYear: number; me: ProgressPerson; partner: ProgressPerson | null;
};

export function useStudyProgress(year: number | null) {
  return useQuery({
    queryKey: [...progressKey, year ?? "now"],
    queryFn: async () =>
      (await api.get<Envelope<StudyProgress>>("/study/progress", { params: year ? { year } : undefined })).data.data,
    placeholderData: keepPreviousData,
    ...freshness,
    refetchInterval: DAY_CHECK_MS,
  });
}

// When a live change last arrived, so only those are pointed out; refetches and reconnects stay quiet.
let liveAt = 0;
export const liveJustNow = () => Date.now() - liveAt < 5_000;

export function useStudyLive() {
  const client = useQueryClient();
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onChange = (payload: { area?: Area }) => {
      // The week draws on tasks, goals, contest plans and its own records alike.
      void client.invalidateQueries({ queryKey: weekKey });
      if (payload?.area === "today") {
        liveAt = Date.now();
        void client.invalidateQueries({ queryKey: todayKey });
        void client.invalidateQueries({ queryKey: progressKey });
      }
      if (payload?.area === "notes") void client.invalidateQueries({ queryKey: ["study", "notes"] });
      if (payload?.area === "practice") void client.invalidateQueries({ queryKey: practiceKey });
      if (payload?.area === "goals") {
        liveAt = Date.now();
        void client.invalidateQueries({ queryKey: goalsKey });
        // Home counts down to deadlines too, and the bucket list shows study goals.
        void client.invalidateQueries({ queryKey: ["countdowns"] });
        void client.invalidateQueries({ queryKey: ["dreams"] });
      }
    };
    // Changes made while the connection was down were never announced.
    let dropped = false;
    const onDisconnect = () => {
      dropped = true;
    };
    const onConnect = () => {
      if (dropped) void client.invalidateQueries({ queryKey: ["study"] });
      dropped = false;
    };
    socket.on("study_changed", onChange);
    socket.on("disconnect", onDisconnect);
    socket.on("connect", onConnect);
    // Calling connect() while a handshake is in flight makes the server drop the connection.
    if (!socket.active) socket.connect();
    return () => {
      socket.off("study_changed", onChange);
      socket.off("disconnect", onDisconnect);
      socket.off("connect", onConnect);
    };
  }, [client]);
}

function useStudyMutation<V>(area: Area, run: (input: V) => Promise<unknown>, fallback: string) {
  const client = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: run,
    onError: (error) => showToast(errorText(error, fallback), "error"),
    onSettled: () => {
      if (area === "today") void client.invalidateQueries({ queryKey: progressKey });
      return client.invalidateQueries({ queryKey: ["study", area] });
    },
  });
}

export const useCreateTask = () =>
  useStudyMutation("today", (input: TaskInput) => api.post("/study/tasks", input), "Couldn't add the task.");
export const useUpdateTask = () =>
  useStudyMutation(
    "today",
    ({ id, patch }: { id: string; patch: Partial<TaskInput> }) => api.patch(`/study/tasks/${id}`, patch),
    "Couldn't save the task.",
  );
export const useDeleteTask = () =>
  useStudyMutation("today", (id: string) => api.delete(`/study/tasks/${id}`), "Couldn't delete the task.");
export function useDeleteFocus() {
  const client = useQueryClient();
  return useStudyMutation(
    "today",
    async (id: string) => {
      await api.delete(`/study/focus/${id}`);
      // The week shows the day's total too.
      await client.invalidateQueries({ queryKey: weekKey });
    },
    "Couldn't remove that time.",
  );
}
export const useSaveTrack = () =>
  useStudyMutation(
    "today",
    ({ id, ...input }: Partial<TrackInput> & { id?: string }) =>
      id ? api.patch(`/study/tracks/${id}`, input) : api.post("/study/tracks", input),
    "Couldn't save the track.",
  );
export const useDeleteTrack = () =>
  useStudyMutation("today", (id: string) => api.delete(`/study/tracks/${id}`), "Couldn't delete the track.");

function patchTask(client: QueryClient, id: string, patch: Pick<Task, "done" | "doneAt" | "pinned">) {
  const apply = (tasks: Task[]) => tasks.map((t) => (t._id === id ? { ...t, ...patch } : t));
  client.setQueriesData<StudyToday>({ queryKey: todayKey }, (old) =>
    old ? { ...old, me: { ...old.me, tasks: apply(old.me.tasks), carry: apply(old.me.carry) } } : old,
  );
}

export function useToggleDone() {
  const client = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  const mutationKey = ["study", "toggle"];
  return useMutation({
    mutationKey,
    // Requests go out one at a time so quick repeat taps land in order.
    scope: { id: "study-toggle" },
    mutationFn: (task: Task) => api.patch(`/study/tasks/${task._id}`, { done: !task.done }),
    onMutate: async (task) => {
      await client.cancelQueries({ queryKey: todayKey });
      // Finishing a task also unpins it; re-opening leaves it unpinned.
      patchTask(client, task._id, {
        done: !task.done,
        doneAt: task.done ? null : new Date().toISOString(),
        pinned: task.done ? task.pinned : false,
      });
    },
    onError: (error, task) => {
      patchTask(client, task._id, { done: task.done, doneAt: task.doneAt, pinned: task.pinned });
      showToast(errorText(error, "Couldn't update the task."), "error");
    },
    onSettled: () => {
      if (client.isMutating({ mutationKey }) === 1) {
        void client.invalidateQueries({ queryKey: progressKey });
        return client.invalidateQueries({ queryKey: todayKey });
      }
    },
  });
}

export const useSaveHandle = () =>
  useStudyMutation(
    "practice",
    (input: { platform: Platform; handle: string; expected: string }) => api.put("/study/practice/handles", input),
    "Couldn't save the handle.",
  );
export const useSaveTarget = () =>
  useStudyMutation(
    "practice",
    (target: number) => api.put("/study/practice/target", { target }),
    "Couldn't save the target.",
  );
export const useContestPlan = () =>
  useStudyMutation(
    "practice",
    ({ id, going }: { id: string; going: boolean }) => api.put(`/study/practice/contests/${id}/plan`, { going }),
    "Couldn't update the plan.",
  );
export const useSyncPractice = () =>
  useStudyMutation("practice", () => api.post("/study/practice/sync"), "Couldn't sync right now.");

export type GoalRequest = { method: "post" | "patch" | "put" | "delete"; url: string; body?: object };

/** Every change to goals and deadlines; a ticked step shows at once. */
export function useGoalChange() {
  const client = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  const mutationKey = ["study", "goal-change"];
  return useMutation({
    mutationKey,
    // One at a time so quick repeat taps land in order.
    scope: { id: "study-goals" },
    mutationFn: ({ method, url, body }: GoalRequest) => api.request({ method, url: `/study${url}`, data: body }),
    onError: (error) => showToast(errorText(error, "Couldn't save that."), "error"),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["countdowns"] });
      void client.invalidateQueries({ queryKey: ["dreams"] });
      if (client.isMutating({ mutationKey }) === 1) return client.invalidateQueries({ queryKey: goalsKey });
    },
  });
}

export function useTickStep() {
  const client = useQueryClient();
  const change = useGoalChange();
  return (goal: Goal, step: Milestone) => {
    const set = (done: boolean) =>
      client.setQueryData<StudyGoals>(goalsKey, (old) =>
        old && {
          ...old,
          goals: old.goals.map((g) =>
            g._id !== goal._id
              ? g
              : { ...g, milestones: g.milestones.map((m) => (m._id === step._id ? { ...m, done } : m)) },
          ),
        },
      );
    void client.cancelQueries({ queryKey: goalsKey });
    set(!step.done);
    change.mutate(
      { method: "patch", url: `/goals/${goal._id}/milestones/${step._id}`, body: { done: !step.done } },
      { onError: () => set(step.done) },
    );
  };
}

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
export const daysUntil = (day: string, today: string) => dayNumber(day) - dayNumber(today);

/** "Tomorrow", "In 5 days", "3 days ago"; an estimate says "about". */
export function daysInWords(day: string, today: string, estimate = false): string {
  const n = daysUntil(day, today);
  const about = estimate ? "about " : "";
  const words =
    n === 0 ? `${about}today`
    : n === 1 ? `${about}tomorrow`
    : n === -1 ? `${about}yesterday`
    : n > 0 ? `in ${about}${n} days`
    : `${about}${-n} days ago`;
  return words[0].toUpperCase() + words.slice(1);
}

export const whoseDeadline = (deadline: Deadline, data: StudyGoals) =>
  deadline.who === null ? "Both of you"
  : deadline.who === data.me._id ? data.me.name
  : (data.partner?.name ?? "Partner");

/** Open tasks in the order the server sends: pinned as they were pinned, then by priority. */
export function openTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => !t.done);
}

export function doneTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => t.done).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
}

/** Classes and planned time. The form stays open with its words if the request fails. */
export function useWeekChange() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ method, url, body }: GoalRequest) => api.request({ method, url: `/study${url}`, data: body }),
    onSettled: () => client.invalidateQueries({ queryKey: weekKey }),
  });
}

export function useSaveCheckin(date: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: Partial<Omit<Checkin, "date">>) => api.patch(`/study/checkins/${date}`, change),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: todayKey }),
        client.invalidateQueries({ queryKey: weekKey }),
      ]),
  });
}

const stamp = (day: string) => new Date(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) =>
  new Date(stamp(day).getTime() + n * 86_400_000).toISOString().slice(0, 10);
/** How soon a day is, in words; null when it is more than a week off. */
export function dueInWords(day: string, today: string): string | null {
  const n = Math.round((stamp(day).getTime() - stamp(today).getTime()) / 86_400_000);
  if (n < 0) return n === -1 ? "Overdue by 1 day" : `Overdue by ${-n} days`;
  if (n === 0) return "Due today";
  if (n === 1) return "Due tomorrow";
  return n <= 7 ? `Due in ${n} days` : null;
}
/** The Monday of the week a date from the address falls in; null when it is not a real date. */
export function mondayFrom(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = stamp(value);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return addDays(value, -((date.getUTCDay() + 6) % 7));
}
