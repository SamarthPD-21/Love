"use client";

import { Loading } from "@/components/ui/States";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Save, Loader2, Heart, Calendar, MapPin, Tag } from "lucide-react";
import Link from "next/link";
import { useToastStore } from "@/stores/useToastStore";
import { ImageUpload } from "@/components/ui/ImageUpload";
import { Fields, pendingIn } from "@/components/ui/Fields";
import api from "@/lib/api";
import { isVideoUrl } from "@/lib/utils";
import type { Album } from "@/types";

export default function NewMemoryPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [story, setStory] = useState("");
  const [date, setDate] = useState(new Date().toISOString().split("T")[0]);
  const [location, setLocation] = useState("");
  const [mood, setMood] = useState("");
  const [tags, setTags] = useState("");
  const [albumId, setAlbumId] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const showToast = useToastStore((s) => s.showToast);

  // Fetch albums for dropdown
  const { data: albums, isPending: albumsPending } = useQuery<Album[]>({
    queryKey: ["albums"],
    queryFn: async () => {
      const res = await api.get("/albums");
      return res.data.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: {
      title: string;
      story?: string;
      date: string;
      location?: string;
      mood?: string;
      albumId?: string;
      tags: string[];
      photos: string[];
      videos: string[];
    }) => {
      const res = await api.post("/memories", data);
      return res.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["memories"] });
      queryClient.invalidateQueries({ queryKey: ["albums"] });
      router.push("/scrapbook");
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const wait = pendingIn(e.currentTarget);
    if (wait) return showToast(wait, "info");
    setIsSubmitting(true);

    const memoryData = {
      title,
      story,
      date,
      location,
      mood,
      albumId: albumId || undefined,
      tags: tags.split(",").map(t => t.trim()).filter(Boolean),
      photos: photos.filter((url) => !isVideoUrl(url)),
      videos: photos.filter(isVideoUrl),
    };

    createMutation.mutate(memoryData, {
      onSettled: () => setIsSubmitting(false),
    });
  };

  return (
    <div className="max-w-[640px] mx-auto space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link
            href="/scrapbook"
            aria-label="Back to Scrapbook"
            className="btn-secondary w-[44px] shrink-0 px-0!"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="type-section">
              New Memory
            </h1>
            <p className="text-sm text-muted-foreground">
              Capture a special moment for the scrapbook.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        <Fields saving={isSubmitting} className="space-y-4">
        {/* Photos Section */}
        <div className="space-y-4">
          <p className="text-sm font-semibold text-muted-foreground">Photos and videos</p>
          <ImageUpload
            value={photos}
            onChange={(urls) => setPhotos(urls)}
            maxFiles={10}
          />
        </div>

        {/* Basic Details */}
        <div className="card-room rounded-2xl p-4 space-y-4">
          <div className="space-y-2">
            <label htmlFor="memory-title" className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
              <Heart className="w-4 h-4 text-primary" /> Title (required)
            </label>
            <input id="memory-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="A beautiful day..."
              className="w-full"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="memory-date" className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
              <Calendar className="w-4 h-4 text-primary" /> Date (required)
            </label>
            <input id="memory-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="memory-story" className="text-sm font-semibold text-muted-foreground">Story
            </label>
            <textarea id="memory-story"
              value={story}
              onChange={(e) => setStory(e.target.value)}
              placeholder="Tell the story of this moment..."
              rows={4}
              className="w-full resize-none"
            />
          </div>
        </div>

        <details className="card-room rounded-2xl p-4">
          <summary className="flex min-h-[44px] cursor-pointer items-center text-base font-semibold text-foreground">More details (optional)</summary>
          <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label htmlFor="memory-location" className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
              <MapPin className="w-4 h-4 text-primary" /> Location
            </label>
            <input id="memory-location"
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Paris, France"
              className="w-full"
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="memory-mood" className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
              Mood
            </label>
            <select id="memory-mood"
              value={mood}
              onChange={(e) => setMood(e.target.value)}
              className="w-full"
            >
              <option value="">Select mood...</option>
              <option value="happy">Happy 😊</option>
              <option value="romantic">Romantic 🥰</option>
              <option value="nostalgic">Nostalgic 🥺</option>
              <option value="adventurous">Adventurous 🗺️</option>
              <option value="cozy">Cozy ☕</option>
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="memory-album" className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
              Album
            </label>
            {albumsPending ? (
              <Loading label="Loading albums" shape="block" itemClassName="h-11 rounded-xl" />
            ) : (
              <select id="memory-album"
                value={albumId}
                onChange={(e) => setAlbumId(e.target.value)}
                className="w-full"
              >
                <option value="">No Album (All Memories)</option>
                {albums?.map((album: Album) => (
                  <option key={album._id} value={album._id}>
                    {album.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-2 md:col-span-2">
            <label htmlFor="memory-tags" className="text-sm font-semibold text-muted-foreground flex items-center gap-2">
              <Tag className="w-4 h-4 text-primary" /> Tags
            </label>
            <input id="memory-tags"
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="vacation, summer, date (comma separated)"
              className="w-full"
            />
          </div>
          </div>
        </details>

        {/* Submit */}
        <div className="flex justify-end pt-4">
          <button
            type="submit"
            disabled={isSubmitting || !title || !date}
            className="btn-primary"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save className="w-5 h-5" />
                <span>Save Memory</span>
              </>
            )}
          </button>
        </div>
        </Fields>
      </form>
    </div>
  );
}
