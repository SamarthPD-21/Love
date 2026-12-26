"use client";

import { Loading } from "@/components/ui/States";
import { useState } from "react";
import { Folder, Plus, Loader2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { Fields } from "@/components/ui/Fields";
import { cn } from "@/lib/utils";
import { useToastStore } from "@/stores/useToastStore";
import api from "@/lib/api";

interface Album {
  _id: string;
  name: string;
  memoryCount?: number;
}

interface AlbumTabsProps {
  loading?: boolean;
  albums: Album[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onAlbumCreated?: () => void;
}

export function AlbumTabs({
  loading,
  albums = [],
  selectedId,
  onSelect,
  onAlbumCreated,
}: AlbumTabsProps) {
  const [showModal, setShowModal] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState("");
  const [newAlbumDesc, setNewAlbumDesc] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const showToast = useToastStore((s) => s.showToast);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAlbumName.trim()) return;

    setIsSubmitting(true);
    try {
      await api.post("/albums", {
        name: newAlbumName,
        description: newAlbumDesc,
      });
      setNewAlbumName("");
      setNewAlbumDesc("");
      setShowModal(false);
      if (onAlbumCreated) onAlbumCreated();
      showToast("Album created successfully! 📁", "success");
    } catch (error) {
      console.error("Create album error:", error);
      showToast("Failed to create album. Please try again.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full space-y-4">
      {/* Scrollable Tabs Wrapper */}
      <div className="flex flex-wrap items-center gap-2 py-1">
        {/* All Tab */}
        <button
          onClick={() => onSelect(null)}
          className={cn(
            "relative flex min-h-[44px] items-center gap-1.5 px-4 rounded-full text-sm font-semibold whitespace-nowrap transition-all",
            selectedId === null
              ? "bg-primary text-primary-foreground shadow-sm"
              : "bg-card text-muted-foreground hover:text-foreground border border-border"
          )}
        >
          <span>All Memories</span>
        </button>

        {loading && <Loading label="Loading albums" shape="block" itemClassName="h-11 w-24 rounded-full" />}

        {/* Individual Album Tabs */}
        {albums.map((album) => {
          const isActive = selectedId === album._id;
          return (
            <button
              key={album._id}
              onClick={() => onSelect(album._id)}
              className={cn(
                "relative flex min-h-[44px] items-center gap-1.5 px-4 rounded-full text-sm font-semibold whitespace-nowrap transition-all",
                isActive
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-card text-muted-foreground hover:text-foreground border border-border"
              )}
            >
              <Folder className="w-4 h-4" />
              <span>{album.name}</span>
              {album.memoryCount !== undefined && (
                <span
                  className={cn(
                    "text-xs px-1.5 py-0.5 rounded-full",
                    isActive ? "bg-black/15 text-primary-foreground" : "bg-muted text-muted-foreground"
                  )}
                >
                  {album.memoryCount}
                </span>
              )}
            </button>
          );
        })}

        {/* Add Album Trigger */}
        <button
          onClick={() => setShowModal(true)}
          className="flex min-h-[44px] shrink-0 items-center gap-1 px-3 rounded-full text-sm font-semibold whitespace-nowrap bg-muted hover:bg-primary/10 hover:text-primary transition-all border border-dashed border-border"
        >
          <Plus className="w-4 h-4" />
          <span>New Album</span>
        </button>
      </div>

      {/* Create Album Dialog (Modal) */}
      {showModal && (
        <Sheet title="Create New Album" onClose={() => setShowModal(false)}>
            <form onSubmit={handleSubmit}>
              <Fields saving={isSubmitting} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="memories-albumtabs-1" className="text-sm font-semibold text-muted-foreground">Album name</label>
                <input id="memories-albumtabs-1"
                  type="text"
                  placeholder="e.g. Summer Trip, Food, Anniversaries"
                  value={newAlbumName}
                  onChange={(e) => setNewAlbumName(e.target.value)}
                  required
                  className="w-full px-4 py-2.5 bg-background rounded-xl border border-border focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="memories-albumtabs-2" className="text-sm font-semibold text-muted-foreground">Description</label>
                <textarea id="memories-albumtabs-2"
                  placeholder="Tell the story of this album..."
                  value={newAlbumDesc}
                  onChange={(e) => setNewAlbumDesc(e.target.value)}
                  rows={3}
                  className="w-full px-4 py-2.5 bg-background rounded-xl border border-border focus:outline-none focus:ring-2 focus:ring-ring resize-none"
                />
              </div>

              <div className="sheet-foot flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-xs font-semibold border border-border rounded-xl hover:bg-muted min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !newAlbumName.trim()}
                  className="btn-primary"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    "Create Album"
                  )}
                </button>
              </div>
              </Fields>
            </form>
        </Sheet>
      )}
    </div>
  );
}
