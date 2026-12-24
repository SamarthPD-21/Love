import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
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
export type StudyPartner = { _id: string; name: string; avatar?: string; tracks: Track[]; tasks: Task[] };
export type StudyToday = {
  today: string;
  date: string;
  me: { tracks: Track[]; tasks: Task[]; carry: Task[] };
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

type Area = "today" | "practice";
type Envelope<T> = { success: true; data: T };

const todayKey = ["study", "today"] as const;
const practiceKey = ["study", "practice"] as const;

export function errorText(error: unknown, fallback = "Something went wrong. Try again."): string {
  if (axios.isAxiosError<{ error?: string }>(error)) return error.response?.data?.error || fallback;
  return fallback;
}

// The server decides what day it is, so ask again every minute and on coming back to the page.
const DAY_CHECK_MS = 60_000;
const freshness = { staleTime: 30_000, refetchOnMount: "always", refetchOnWindowFocus: "always" } as const;

export function useStudyToday(date?: string) {
  return useQuery({
    queryKey: date ? [...todayKey, date] : todayKey,
    queryFn: async () => {
      const res = await api.get<Envelope<StudyToday>>("/study/today", { params: date ? { date } : undefined });
      return res.data.data;
    },
    ...freshness,
    refetchInterval: DAY_CHECK_MS,
  });
}

export function useStudyPractice() {
  return useQuery({
    queryKey: practiceKey,
    queryFn: async () => (await api.get<Envelope<StudyPractice>>("/study/practice")).data.data,
    ...freshness,
    refetchInterval: (query) => (query.state.data?.syncing ? 5_000 : DAY_CHECK_MS),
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
      if (payload?.area === "today") {
        liveAt = Date.now();
        void client.invalidateQueries({ queryKey: todayKey });
      }
      if (payload?.area === "practice") void client.invalidateQueries({ queryKey: practiceKey });
    };
    socket.on("study_changed", onChange);
    // Calling connect() while a handshake is in flight makes the server drop the connection.
    if (!socket.active) socket.connect();
    return () => {
      socket.off("study_changed", onChange);
    };
  }, [client]);
}

function useStudyMutation<V>(area: Area, run: (input: V) => Promise<unknown>, fallback: string) {
  const client = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: run,
    onError: (error) => showToast(errorText(error, fallback), "error"),
    onSettled: () => client.invalidateQueries({ queryKey: ["study", area] }),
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
export const useSaveTrack = () =>
  useStudyMutation(
    "today",
    ({ id, ...input }: TrackInput & { id?: string }) =>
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
      if (client.isMutating({ mutationKey }) === 1) return client.invalidateQueries({ queryKey: todayKey });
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

/** Open tasks in the order the server sends: pinned as they were pinned, then by priority. */
export function openTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => !t.done);
}

export function doneTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => t.done).sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
}
