"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Plus, Loader2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { ImageUpload } from "@/components/ui/ImageUpload";
import { Fields, pendingIn } from "@/components/ui/Fields";
import { useToastStore } from "@/stores/useToastStore";
import { LoadError, Loading, StaleNote } from "@/components/ui/States";
import api from "@/lib/api";
import { openWhenCategories as categories } from "@/lib/openWhen";
import type { OpenWhenLetter } from "@/types";

const bgOptions = [
  { label: "Creamy Peach 🍑", value: "peach" },
  { label: "Soft Pink 🌸", value: "pink" },
  { label: "Soft Lavender 🪻", value: "lavender" },
  { label: "Sage Green 🌿", value: "sage" },
];

export default function OpenWhenPage() {
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Shown in the sheet: a toast would sit behind it.
  const [wait, setWait] = useState("");
  function closeComposer() {
    setWait("");
    setShowModal(false);
  }
  const showToast = useToastStore((s) => s.showToast);

  // Form states
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("Miss Me");
  const [songLink, setSongLink] = useState("");
  const [customBg, setCustomBg] = useState("peach");

  // Fetch letters to aggregate counts
  const { data: letters = [], isLoading, isLoadingError, isRefetchError, refetch } = useQuery<OpenWhenLetter[]>({
    queryKey: ["open-when"],
    queryFn: async () => {
      const res = await api.get("/open-when");
      return res.data.data;
    },
  });

  const getLetterCountForCategory = (catName: string) => {
    return letters.filter((l: OpenWhenLetter) => l.category === catName).length;
  };

  const handleComposeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    const reason = pendingIn(e.currentTarget) ?? "";
    setWait(reason);
    if (reason) return;

    setIsSubmitting(true);
    try {
      await api.post("/open-when", {
        title,
        content,
        category,
        songLink: songLink || undefined,
        customBackground: customBg,
        photos,
      });

      setTitle("");
      setContent("");
      setSongLink("");
      setPhotos([]);
      closeComposer();
      queryClient.invalidateQueries({ queryKey: ["open-when"] });
      showToast("Letter sealed and saved successfully! 💌", "success");
    } catch (error) {
      console.error("Compose open when letter error:", error);
      showToast("Failed to write letter. Please check inputs.", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex justify-end gap-2">

          <button
            onClick={() => setShowModal(true)}
            className="btn-primary w-full sm:w-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Compose Letter</span>
          </button>
        </div>

        {/* Categories Grid */}
        {isRefetchError && <StaleNote onRetry={() => refetch()} />}
        {isLoading ? (
          <Loading label="Loading categories" shape="card" count={6} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4" itemClassName="h-44" />
        ) : isLoadingError ? (
          <LoadError message="Couldn't load your Open When letters." onRetry={() => refetch()} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            {categories.map((cat) => {
              const count = getLetterCountForCategory(cat.name);
              return (
                <Link
                  key={cat.name}
                  href={`/open-when/${encodeURIComponent(cat.name)}`}
                  className={`border rounded-2xl p-5 hover:scale-[1.02] active:scale-[0.98] transition-all flex flex-col justify-between h-44 shadow-xs hover:shadow-sm ${cat.color}`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-3xl">{cat.emoji}</span>
                      {count > 0 && (
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-card shadow-xs border border-border/20">
                          {count} {count === 1 ? "Letter" : "Letters"}
                        </span>
                      )}
                    </div>
                    <div>
                      <h3 className="font-bold text-foreground text-base">Open When: {cat.name}</h3>
                      <p className="text-sm mt-1">{cat.desc}</p>
                    </div>
                  </div>
                  <div className="text-xs font-semibold flex items-center gap-1 mt-2">
                    <span>Read notes</span>
                    <span>→</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* Compose Modal */}
        {showModal && (
          <Sheet title="Compose Open When..." onClose={closeComposer}>
              <form onSubmit={handleComposeSubmit}>
                <Fields saving={isSubmitting} className="space-y-4">
                {/* Select Category */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="openwhenview-1" className="text-sm font-semibold text-muted-foreground">Category (trigger)</label>
                    <select id="openwhenview-1"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-4 py-2.5 bg-background rounded-xl border border-border appearance-none"
                    >
                      {categories.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.emoji} {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Custom Background Color */}
                  <div className="space-y-1.5">
                    <label htmlFor="openwhenview-2" className="text-sm font-semibold text-muted-foreground">Paper styling</label>
                    <select id="openwhenview-2"
                      value={customBg}
                      onChange={(e) => setCustomBg(e.target.value)}
                      className="w-full px-4 py-2.5 bg-background rounded-xl border border-border appearance-none"
                    >
                      {bgOptions.map((b) => (
                        <option key={b.value} value={b.value}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Letter Title */}
                <div className="space-y-1.5">
                  <label htmlFor="openwhenview-3" className="text-sm font-semibold text-muted-foreground">Letter title</label>
                  <input id="openwhenview-3"
                    type="text"
                    placeholder="e.g. Read when you're having a long day"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    className="w-full px-4 py-2.5 bg-background rounded-xl border border-border "
                  />
                </div>

                {/* Letter Body */}
                <div className="space-y-1.5">
                  <label htmlFor="openwhenview-4" className="text-sm font-semibold text-muted-foreground">The content</label>
                  <textarea id="openwhenview-4"
                    placeholder="Write down words of comfort, reassurances, or funny stories... 🤍"
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    required
                    rows={6}
                    className="w-full px-4 py-2.5 bg-background rounded-xl border border-border resize-none handwritten text-lg"
                  />
                </div>

                {/* Image Upload */}
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-muted-foreground">Attach photos</label>
                  <ImageUpload value={photos} onChange={setPhotos} onUploadSettled={() => setWait("")} maxFiles={4} />
                </div>

                {/* Song Link */}
                <div className="space-y-1.5">
                  <label htmlFor="openwhenview-5" className="text-sm font-semibold text-muted-foreground">Song link (optional)</label>
                  <input id="openwhenview-5"
                    type="text"
                    placeholder="Spotify track url or YouTube video"
                    value={songLink}
                    onChange={(e) => setSongLink(e.target.value)}
                    className="w-full px-4 py-2.5 bg-background rounded-xl border border-border "
                  />
                </div>

                {wait && <p role="alert" className="text-sm text-destructive">{wait}</p>}
                {/* Actions */}
                <div className="sheet-foot flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={closeComposer}
                    className="px-4 py-2 text-xs font-semibold border border-border rounded-xl hover:bg-muted min-h-[44px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || !title.trim() || !content.trim()}
                    className="btn-primary"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Sealing...
                      </>
                    ) : (
                      "Seal Letter 💌"
                    )}
                  </button>
                </div>
                </Fields>
              </form>
          </Sheet>
        )}
      </div>
    </>
  );
}
