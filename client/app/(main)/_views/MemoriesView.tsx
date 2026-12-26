"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Plus, Search, Heart, Loader2 } from "lucide-react";
import { AlbumTabs } from "@/components/memories/AlbumTabs";
import { MemoryCard } from "@/components/memories/MemoryCard";
import { LoadError, StaleNote } from "@/components/ui/States";
import api from "@/lib/api";
import { saveLater, saveNow } from "@/lib/saveLater";
import type { Memory } from "@/types";

// What was filtered when a memory was opened, so coming back shows the same grid.
let kept = { album: null as string | null, search: "", favorites: false };

export default function MemoriesPage() {
  const queryClient = useQueryClient();
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(kept.album);
  const [searchQuery, setSearchQuery] = useState(kept.search);
  const [showOnlyFavorites, setShowOnlyFavorites] = useState(kept.favorites);

  useEffect(() => {
    kept = { album: selectedAlbumId, search: searchQuery, favorites: showOnlyFavorites };
  }, [selectedAlbumId, searchQuery, showOnlyFavorites]);

  // Fetch Albums
  const { data: albumsResponse, refetch: refetchAlbums } = useQuery({
    queryKey: ["albums"],
    queryFn: async () => {
      const res = await api.get("/albums");
      return res.data.data;
    },
  });

  // Fetch Memories with query parameters
  const { data: memoriesResponse, isLoading, isLoadingError, isRefetchError, refetch } = useQuery({
    queryKey: ["memories", selectedAlbumId, searchQuery, showOnlyFavorites],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (selectedAlbumId) params.albumId = selectedAlbumId;
      if (searchQuery) params.query = searchQuery;
      if (showOnlyFavorites) params.favorite = "true";

      const res = await api.get("/memories", { params });
      return res.data.data;
    },
  });

  useEffect(() => saveNow, []);

  const handleFavoriteToggle = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const show = (favorite: boolean) =>
      queryClient.setQueriesData<Memory[]>({ queryKey: ["memories"] }, (old) =>
        old?.map((memory) => (memory._id === id ? { ...memory, favorite } : memory)),
      );
    const favorite = !memories.find((memory: Memory) => memory._id === id)?.favorite;
    show(favorite);
    saveLater(`favorite:${id}`, {
      value: favorite,
      send: async (value, config) => {
        await api.post(`/memories/${id}/favorite`, { favorite: value }, config);
        await queryClient.invalidateQueries({ queryKey: ["memories"] });
      },
      undo: show,
    });
  };

  const albums = albumsResponse || [];
  const memories = memoriesResponse || [];

  return (
    <>
      <div className="space-y-3">
        {/* One row: search, favourites, add */}
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              aria-label="Search memories by title, story or tags"
              placeholder="Search memories"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10! pr-3!"
            />
          </div>
          <button
            type="button"
            aria-label="Favourites only"
            aria-pressed={showOnlyFavorites}
            onClick={() => setShowOnlyFavorites(!showOnlyFavorites)}
            className={`btn-secondary w-[44px] shrink-0 px-0! ${showOnlyFavorites ? "text-primary! border-primary!" : ""}`}
          >
            <Heart aria-hidden="true" className={`w-5 h-5 ${showOnlyFavorites ? "fill-current" : ""}`} />
          </button>
          <Link href="/scrapbook/new-memory" className="btn-primary shrink-0">
            <Plus aria-hidden="true" className="w-4 h-4" />
            <span>Add<span className="sr-only sm:not-sr-only"> memory</span></span>
          </Link>
        </div>

        {/* Album horizontal tabs */}
        <AlbumTabs
          albums={albums}
          selectedId={selectedAlbumId}
          onSelect={setSelectedAlbumId}
          onAlbumCreated={refetchAlbums}
        />

        {/* Gallery grid */}
        {isRefetchError && <StaleNote onRetry={() => refetch()} />}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20 text-muted-foreground gap-3">
            <Loader2 className="w-6 h-6 text-primary animate-spin" />
            <p className="text-sm font-medium">Opening scrapbooks...</p>
          </div>
        ) : isLoadingError ? (
          <LoadError message="Couldn't load your memories." onRetry={() => refetch()} />
        ) : memories.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center glass rounded-2xl border border-border/40 p-8 space-y-3">
            <span className="text-5xl">📷</span>
            <h3 className="text-lg font-bold text-foreground">No memories found</h3>
            <p className="text-base text-muted-foreground max-w-sm">
              {searchQuery || selectedAlbumId || showOnlyFavorites
                ? "Try adjusting your filters or search terms."
                : "A scrapbook starts with a single snapshot. Capture a memory to begin."}
            </p>
            {!searchQuery && !selectedAlbumId && !showOnlyFavorites && (
              <Link
                href="/scrapbook/new-memory"
                className="btn-primary"
              >
                Add Your First Memory
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
            {memories.map((memory: Memory) => (
              <MemoryCard
                key={memory._id}
                memory={memory}
                onFavoriteToggle={handleFavoriteToggle}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
