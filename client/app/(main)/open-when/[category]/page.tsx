"use client";

import { useState } from "react";
import { Media } from "@/components/ui/Media";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowLeft, Calendar, User, Music, Trash2, MailOpen, X, Mic } from "lucide-react";
import { format } from "date-fns";
import { BusySpinner, LoadError, Loading, StaleNote } from "@/components/ui/States";
import api from "@/lib/api";
import { openWhenCategories as categories } from "@/lib/openWhen";
import { useToastStore } from "@/stores/useToastStore";
import { AudioPlayer } from "@/components/voice/AudioPlayer";
import { cn, sized } from "@/lib/utils";
import type { OpenWhenLetter } from "@/types";

const paperStyles: Record<string, string> = {
  peach: "bg-amber-50/90 dark:bg-amber-950/20 text-amber-900 dark:text-amber-100 border-amber-200/50 dark:border-amber-900/30",
  pink: "bg-rose-50/90 dark:bg-rose-950/20 text-rose-900 dark:text-rose-100 border-rose-200/50 dark:border-rose-900/30",
  lavender: "bg-purple-50/90 dark:bg-purple-950/20 text-purple-900 dark:text-purple-100 border-purple-200/50 dark:border-purple-900/30",
  sage: "bg-emerald-50/90 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-100 border-emerald-200/50 dark:border-emerald-900/30",
};

interface PopulatedOpenWhenLetter extends Omit<OpenWhenLetter, "userId"> {
  userId: {
    _id: string;
    name: string;
    avatar?: string;
  };
}

export default function CategoryCabinetPage() {
  const params = useParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);

  const rawCategory = params.category as string;
  const categoryName = decodeURIComponent(rawCategory);

  const matchedCategory = categories.find(
    (c) => c.name.toLowerCase() === categoryName.toLowerCase()
  ) || {
    name: categoryName,
    emoji: "💌",
    desc: `Letters to open when feeling ${categoryName}.`,
    color: "bg-muted border-border text-muted-foreground",
  };

  const [selectedLetter, setSelectedLetter] = useState<PopulatedOpenWhenLetter | null>(null);

  // Fetch letters for this specific category
  const { data: letters = [], isLoading, isLoadingError, isRefetchError, refetch } = useQuery<PopulatedOpenWhenLetter[]>({
    queryKey: ["open-when-category", categoryName],
    queryFn: async () => {
      const res = await api.get(`/open-when/category/${encodeURIComponent(categoryName)}`);
      return res.data.data;
    },
  });

  // Delete letter mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/open-when/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["open-when-category", categoryName] });
      queryClient.invalidateQueries({ queryKey: ["open-when"] }); // also refresh counts
      setSelectedLetter(null);
      showToast("Cabinet letter deleted successfully.", "success");
    },
  });

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm("Are you sure you want to delete this sentiment pill?")) {
      deleteMutation.mutate(id);
    }
  };

  return (
    <>
      <div className="max-w-5xl mx-auto space-y-6 pb-12 px-4 sm:px-6">
        
        {/* Back header */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/letters?tab=open-when")}
            aria-label="Back"
            className="rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground transition-all cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="type-section flex items-center gap-2">
              <span>{matchedCategory.emoji}</span>
              <span>Open When: {matchedCategory.name}</span>
            </h1>
            <p className="text-xs text-muted-foreground">{matchedCategory.desc}</p>
          </div>
        </div>

        {/* Letters list */}
        {isRefetchError && <StaleNote onRetry={() => refetch()} />}
        {isLoading ? (
          <Loading label="Loading letters" shape="card" count={3} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6" itemClassName="h-56" />
        ) : isLoadingError ? (
          <LoadError message="Couldn't open this drawer." onRetry={() => refetch()} />
        ) : letters.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center glass rounded-2xl border border-border/40 p-8 space-y-2">
            <span className="text-5xl">📭</span>
            <h3 className="text-lg font-bold text-foreground">Cabinet is empty</h3>
            <p className="text-base text-muted-foreground max-w-sm">
              No letters written in this category yet. Compose one to leave sweet words for when your partner feels this way!
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6">
            {letters.map((letter: PopulatedOpenWhenLetter) => {
              const paperColor = paperStyles[letter.customBackground || "peach"];
              return (
                <motion.div
                  key={letter._id}
                  layoutId={letter._id}
                  onClick={() => setSelectedLetter(letter)}
                  whileHover={{ y: -4 }}
                  className={cn(
                    "border p-6 rounded-2xl flex flex-col justify-between h-56 cursor-pointer shadow-sm hover:shadow-md transition-all relative overflow-hidden group",
                    paperColor
                  )}
                >
                  <div className="absolute top-0 right-0 w-24 h-24 bg-card/20 rounded-bl-full pointer-events-none" />
                  
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase tracking-widest text-muted-foreground">
                        {format(new Date(letter.createdAt), "MMM d, yyyy")}
                      </span>
                      <button
                        disabled={deleteMutation.isPending && deleteMutation.variables === letter._id}
                        onClick={(e) => handleDelete(letter._id, e)}
                        className="disabled:opacity-50 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-all inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
                        aria-label="Delete letter"
                      >
                        {deleteMutation.isPending && deleteMutation.variables === letter._id ? <BusySpinner label="Deleting" /> : <Trash2 className="w-4 h-4" />}
                      </button>
                    </div>

                    <h3 className="text-lg font-extrabold tracking-tight leading-snug line-clamp-2">
                      {letter.title}
                    </h3>
                    
                    <p className="text-sm line-clamp-3 leading-relaxed">
                      {letter.content}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-foreground/10 text-xs font-bold text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <User className="w-4 h-4" />
                      <span>by {letter.userId?.name}</span>
                    </div>
                    <span className="flex items-center gap-1">
                      Open <MailOpen className="w-4 h-4" />
                    </span>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}

        {/* Selected Letter Lightbox (Modal) */}
        <AnimatePresence>
          {selectedLetter && (
            <div className="room-dialog fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
              <motion.div
                layoutId={selectedLetter._id}
                className={cn(
                  "w-full max-w-2xl rounded-2xl border p-6 sm:p-8 shadow-2xl relative max-h-[85svh] overflow-y-auto space-y-6 flex flex-col justify-between",
                  paperStyles[selectedLetter.customBackground || "peach"]
                )}
              >
                {/* Close Button */}
                <button
                  onClick={() => setSelectedLetter(null)}
                  className="absolute top-4 right-4 rounded-full bg-card/40 hover:bg-card hover:scale-105 active:scale-95 transition-all text-foreground cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
                  aria-label="Close Letter"
                >
                  <X className="w-4 h-4" />
                </button>

                {/* Content Container */}
                <div className="space-y-6">
                  {/* Header info */}
                  <div className="border-b border-foreground/10 pb-4">
                    <span className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                      Open When Category: {selectedLetter.category}
                    </span>
                    <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight mt-1 leading-snug">
                      {selectedLetter.title}
                    </h2>
                    
                    <div className="flex items-center gap-2 mt-3 text-xs text-muted-foreground font-semibold">
                      <div className="w-6 h-6 rounded-full overflow-hidden bg-primary/10 border border-border">
                        {selectedLetter.userId?.avatar ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img decoding="async" src={sized(selectedLetter.userId.avatar, 128)} alt={selectedLetter.userId.name} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center font-bold text-xs bg-primary/5">
                            {selectedLetter.userId?.name?.slice(0,1).toUpperCase()}
                          </div>
                        )}
                      </div>
                      <span>Written by {selectedLetter.userId?.name}</span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-4 h-4" />
                        {format(new Date(selectedLetter.createdAt), "MMMM d, yyyy")}
                      </span>
                    </div>
                  </div>

                  {/* Body text content */}
                  <p className="text-lg sm:text-xl leading-relaxed whitespace-pre-wrap handwritten font-normal italic">
                    {selectedLetter.content}
                  </p>

                  {/* Attachment — Photos */}
                  {selectedLetter.photos && selectedLetter.photos.length > 0 && (
                    <div className="space-y-2 pt-4 border-t border-foreground/10">
                      <span className="text-xs font-black uppercase tracking-wider text-muted-foreground block">Attached Photos</span>
                      <div className="grid grid-cols-2 gap-4">
                        {selectedLetter.photos.map((url: string, index: number) => (
                          <div key={index} className="relative rounded-xl overflow-hidden border border-border shadow-xs aspect-video group">
                            <Media url={url} alt="Letter attachment" className="w-full h-full object-cover" />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Attachment — Audio Voice Note */}
                  {selectedLetter.voiceNote && (
                    <div className="space-y-2 pt-4 border-t border-foreground/10">
                      <span className="text-xs font-black uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                        <Mic className="w-4 h-4" /> Voice Note Attachment
                      </span>
                      <AudioPlayer url={selectedLetter.voiceNote} className="bg-card/40 border-none" />
                    </div>
                  )}

                  {/* Attachment — Song Link */}
                  {selectedLetter.songLink && (
                    <div className="space-y-2 pt-4 border-t border-foreground/10">
                      <span className="text-xs font-black uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                        <Music className="w-4 h-4" /> Soundtrack for this mood
                      </span>
                      <a
                        href={selectedLetter.songLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-card/40 hover:bg-card transition-all text-xs font-extrabold"
                      >
                        <Music className="w-4 h-4 text-primary" />
                        <span>Listen on Streaming Platform</span>
                      </a>
                    </div>
                  )}
                </div>

                {/* Footer close option */}
                <div className="pt-6 border-t border-foreground/10 flex justify-end">
                  <button
                    onClick={() => setSelectedLetter(null)}
                    className="btn-secondary"
                  >
                    Close Letter
                  </button>
                </div>

              </motion.div>
            </div>
          )}
        </AnimatePresence>

      </div>
    </>
  );
}
