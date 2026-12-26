/*
 * The lists behind the rooms. A list seen before shows at once and is asked for again when it is
 * older than half a minute; changes made here are written into the kept copy.
 */
import { useEffect } from "react";
import { queryOptions, useQuery, type FetchQueryOptions, type QueryKey } from "@tanstack/react-query";
import api from "@/lib/api";
import { onHugChange, type HugTotals } from "@/lib/hugs";
import { queryClient } from "@/lib/queryClient";
import { keptFilters } from "@/lib/session";
import { getSocket } from "@/lib/socket";
import { todayQuery } from "@/lib/study";

// "always": without a connection the request fails and says so, instead of waiting in silence.
const fresh = { staleTime: 30_000, networkMode: "always" } as const;

/** Writes a change into a kept list. A refresh already on its way is older than the change, so it is dropped. */
export function patch<T>(queryKey: QueryKey, change: (old: T) => T) {
  void queryClient.cancelQueries({ queryKey, exact: true });
  // Nothing kept yet, so there is nothing to change: ask again instead.
  if (queryClient.getQueryData(queryKey) === undefined) void queryClient.invalidateQueries({ queryKey, exact: true });
  else queryClient.setQueryData<T>(queryKey, (old) => (old === undefined ? old : change(old)));
}

type ListName = "countdowns" | "dreams" | "gratitude" | "journal" | "map" | "movies" | "songs" | "timeline";

const listQuery = <T>(name: ListName) =>
  queryOptions({
    queryKey: [name],
    queryFn: async () => (await api.get<{ data: T[] }>(`/${name}`)).data.data,
    ...fresh,
  });

const NONE: never[] = [];

export function useList<T>(name: ListName) {
  const query = useQuery(listQuery<T>(name));
  const items: T[] = query.data ?? NONE;
  const setItems = (change: (old: T[]) => T[]) => patch([name], change);
  return { ...query, items, setItems };
}

export const meQuery = queryOptions({
  queryKey: ["user-me"],
  queryFn: async () => (await api.get("/users/me")).data.user,
  ...fresh,
});

// Counts only go up, and an answer can be older than what is already shown.
const highest = <T extends HugTotals>(old: HugTotals | undefined, next: T): T => ({
  ...next,
  myHugs: Math.max(old?.myHugs ?? 0, next.myHugs),
  partnerHugs: Math.max(old?.partnerHugs ?? 0, next.partnerHugs),
});

export const hugsQuery = queryOptions({
  queryKey: ["hugs"],
  queryFn: async () => {
    const { data } = await api.get("/users/hugs");
    return highest(queryClient.getQueryData<HugTotals>(["hugs"]), data);
  },
  ...fresh,
});

// Kept up to date whichever page sends the waiting hugs.
onHugChange(({ totals, sentElsewhere }) => {
  if (totals) queryClient.setQueryData<HugTotals>(["hugs"], (old) => old && highest(old, totals));
  else if (sentElsewhere) void queryClient.invalidateQueries({ queryKey: ["hugs"] });
});

export const jarQuery = queryOptions({
  queryKey: ["memory-jar"],
  queryFn: async () => {
    const { data } = await api.get("/memory-jar");
    return { notes: data.data, undrawnCount: data.undrawnCount || 0 };
  },
  ...fresh,
});

export const lettersQuery = queryOptions({
  queryKey: ["letters"],
  queryFn: async () => (await api.get("/letters")).data.data,
});

export const memoriesQuery = (album: string | null, search: string, favorites: boolean) =>
  queryOptions({
    queryKey: ["memories", album, search, favorites],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (album) params.albumId = album;
      if (search) params.query = search;
      if (favorites) params.favorite = "true";
      return (await api.get("/memories", { params })).data.data;
    },
  });

/** Changes the partner makes that arrive over the socket, also while their page is closed. */
export function useRoomsLive() {
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onMovie = (movie: { _id: string }) => {
      if (queryClient.getQueryData(["movies"]) === undefined) return;
      patch<{ _id: string }[]>(["movies"], (old) => old.map((m) => (m._id === movie._id ? movie : m)));
    };
    socket.on("movie_updated", onMovie);
    return () => {
      socket.off("movie_updated", onMovie);
    };
  }, []);
}

// Each list has its own data type, which a prefetch never looks at.
function ifMissing(options: { queryKey: QueryKey }) {
  if (queryClient.getQueryData(options.queryKey) === undefined) {
    void queryClient.prefetchQuery(options as unknown as FetchQueryOptions);
  }
}

/** The main list behind an address, started as soon as someone reaches for the link. */
const BEHIND: Record<string, () => void> = {
  "/study": () => ifMissing(todayQuery()),
  "/scrapbook": () => ifMissing(memoriesQuery(keptFilters.album, keptFilters.search, keptFilters.favorites)),
  "/scrapbook?tab=jar": () => ifMissing(jarQuery),
  "/scrapbook?tab=milestones": () => ifMissing(listQuery("timeline")),
  "/letters": () => ifMissing(lettersQuery),
  "/comfort": () => ifMissing(hugsQuery),
  "/comfort?tab=gratitude": () => ifMissing(listQuery("gratitude")),
  "/comfort?tab=journal": () => ifMissing(listQuery("journal")),
  "/dreams": () => ifMissing(listQuery("dreams")),
  "/dreams?tab=countdowns": () => ifMissing(listQuery("countdowns")),
  "/dreams?tab=map": () => ifMissing(listQuery("map")),
  "/lounge": () => ifMissing(listQuery("songs")),
  "/lounge?tab=watchlist": () => ifMissing(listQuery("movies")),
  "/profile": () => ifMissing(meQuery),
  "/settings": () => ifMissing(meQuery),
};

export const warm = (address: string) => BEHIND[address]?.();

export const warmOn = (address: string) => ({
  onPointerDown: () => warm(address),
  onFocus: () => warm(address),
});
