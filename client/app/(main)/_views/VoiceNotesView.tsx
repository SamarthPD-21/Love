"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Mic, Loader2, Trash2, Calendar } from "lucide-react";
import { format } from "date-fns";
import { AudioRecorder } from "@/components/voice/AudioRecorder";
import { AudioPlayer } from "@/components/voice/AudioPlayer";
import { Fields } from "@/components/ui/Fields";
import { useToastStore } from "@/stores/useToastStore";
import { BusySpinner, LoadError, Loading, StaleNote } from "@/components/ui/States";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import type { VoiceNote } from "@/types";

interface PopulatedVoiceNote extends Omit<VoiceNote, "userId" | "letterId" | "openWhenLetterId"> {
  userId: {
    _id: string;
    name: string;
    avatar?: string;
  };
  letterId?: {
    _id: string;
    title: string;
  };
  openWhenLetterId?: {
    _id: string;
    title: string;
  };
}

const voiceCategories = [
  { name: "Love 💖", value: "Love" },
  { name: "Morning ☀️", value: "Morning" },
  { name: "Night 🌙", value: "Night" },
  { name: "Comfort 🫂", value: "Comfort" },
  { name: "Funny 😂", value: "Funny" },
  { name: "Sleep 😴", value: "Sleep" },
];

export default function VoiceNotesPage() {
  const queryClient = useQueryClient();
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [showRecorder, setShowRecorder] = useState(false);
  const [noteCategory, setNoteCategory] = useState("Love");
  const [noteTitle, setNoteTitle] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const showToast = useToastStore((s) => s.showToast);

  // Fetch voice notes
  const { data: voiceNotes = [], isLoading, isLoadingError, isRefetchError, refetch } = useQuery<PopulatedVoiceNote[]>({
    queryKey: ["voice-notes", selectedCategory],
    queryFn: async () => {
      const params: Record<string, string> = {};
      if (selectedCategory) params.category = selectedCategory;
      const res = await api.get("/voice-notes", { params });
      return res.data.data;
    },
  });

  // Delete voice note mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/voice-notes/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["voice-notes"] });
      showToast("Voice note deleted successfully.", "success");
    },
  });

  const handleUploadComplete = async (url: string, duration: number) => {
    setIsSubmitting(true);
    try {
      await api.post("/voice-notes", {
        title: noteTitle.trim() || undefined,
        audioUrl: url,
        duration,
        category: noteCategory,
      });

      setNoteTitle("");
      setShowRecorder(false);
      queryClient.invalidateQueries({ queryKey: ["voice-notes"] });
      showToast("Voice note uploaded and saved successfully! 🎤", "success");
      return true;
    } catch (error) {
      console.error("Save voice note error:", error);
      showToast("Couldn't save your voice note. The recording is still here, try again.", "error");
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = (id: string) => {
    if (confirm("Are you sure you want to delete this voice note?")) {
      deleteMutation.mutate(id);
    }
  };

  return (
    <>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex justify-end gap-2">

          <button
            disabled={isSubmitting}
            onClick={() => {
              if (showRecorder && document.querySelector("[data-pending]") && !confirm("Discard this recording?")) return;
              setShowRecorder(!showRecorder);
            }}
            className="btn-primary w-full sm:w-auto"
          >
            <Mic className="w-4 h-4" />
            <span>{showRecorder ? "Hide Recorder" : "Record Note"}</span>
          </button>
        </div>

        {/* Collapsible Recorder Panel */}
        {showRecorder && (
          <div className="glass rounded-2xl p-6 border border-border/40 space-y-4">
            <h3 className="text-sm font-bold text-foreground">Record New Voice Note</h3>
            <Fields saving={isSubmitting} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="voicenotesview-1" className="text-sm font-semibold text-muted-foreground">Title (optional)</label>
                <input id="voicenotesview-1"
                  type="text"
                  placeholder="e.g. Good Morning Love, Listen before sleep"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  className="w-full px-4 py-2.5 bg-background rounded-xl border border-border focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="voicenotesview-2" className="text-sm font-semibold text-muted-foreground">Category</label>
                <select id="voicenotesview-2"
                  value={noteCategory}
                  onChange={(e) => setNoteCategory(e.target.value)}
                  className="w-full px-4 py-2.5 bg-background rounded-xl border border-border focus:outline-none focus:ring-2 focus:ring-ring appearance-none"
                >
                  {voiceCategories.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </Fields>

            <AudioRecorder onUploadComplete={handleUploadComplete} className="bg-background/40" />
            {isSubmitting && (
              <div role="status" className="text-center text-xs text-muted-foreground flex items-center justify-center gap-1.5">
                <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin text-primary" />
                <span className="sr-only">Saving voice note</span>
                <span aria-hidden="true">Saving voice note…</span>
              </div>
            )}
          </div>
        )}

        {/* Categories filters */}
        <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-none -mx-4 px-4 sm:mx-0 sm:px-0">
          <button
            onClick={() => setSelectedCategory(null)}
            className={cn(
              "px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all border min-h-[44px]",
              selectedCategory === null
                ? "bg-primary border-primary text-primary-foreground shadow-sm"
                : "bg-card border-border text-muted-foreground hover:text-foreground"
            )}
          >
            All Notes
          </button>
          {voiceCategories.map((cat) => (
            <button
              key={cat.value}
              onClick={() => setSelectedCategory(cat.value)}
              className={cn(
                "px-4 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all border min-h-[44px]",
                selectedCategory === cat.value
                  ? "bg-primary border-primary text-primary-foreground shadow-sm"
                  : "bg-card border-border text-muted-foreground hover:text-foreground"
              )}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {/* Audio list */}
        {isRefetchError && <StaleNote onRetry={() => refetch()} />}
        {isLoading ? (
          <Loading label="Loading voice notes" shape="row" count={3} className="block space-y-4" itemClassName="h-28" />
        ) : isLoadingError ? (
          <LoadError message="Couldn't load your voice notes." onRetry={() => refetch()} />
        ) : voiceNotes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center glass rounded-2xl border border-border/40 p-8 space-y-2">
            <span className="text-5xl">🎙️</span>
            <h3 className="text-lg font-bold text-foreground">No voice notes</h3>
            <p className="text-xs text-muted-foreground max-w-sm handwritten text-base">
              {selectedCategory
                ? "No notes found in this category."
                : "Your partner hasn't recorded a whisper yet. Tap 'Record Note' to send a sweet note."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {voiceNotes.map((note: PopulatedVoiceNote) => {
              const formattedDate = format(new Date(note.createdAt), "MMMM d, yyyy");
              return (
                <div key={note._id} className="flex flex-col gap-1.5 w-full group">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <AudioPlayer
                      url={note.audioUrl}
                      duration={note.duration}
                      title={note.title || `${note.category} Voice Note`}
                      sender={note.userId?.name}
                      className="flex-1"
                    />
                    <div className="flex items-center justify-between sm:justify-end gap-3 px-3 sm:px-0">
                      <span className="text-xs text-muted-foreground flex items-center gap-1">
                        <Calendar className="w-4 h-4" />
                        {formattedDate}
                      </span>
                      <button aria-label="Delete"
                        disabled={deleteMutation.isPending && deleteMutation.variables === note._id}
                        onClick={() => handleDelete(note._id)}
                        className="disabled:opacity-50 bg-muted hover:bg-destructive/10 hover:text-destructive text-muted-foreground rounded-xl transition-all sm:opacity-0 sm:group-hover:opacity-100 inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
                      >
                        {deleteMutation.isPending && deleteMutation.variables === note._id ? <BusySpinner label="Deleting" /> : <Trash2 className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  {(note.letterId || note.openWhenLetterId) && (
                    <div className="px-3 py-1 text-xs text-muted-foreground flex items-center gap-1.5 bg-muted/20 border border-dashed border-border/40 rounded-lg max-w-fit ml-1">
                      <span>📎</span>
                      {note.letterId ? (
                        <Link href={`/letters/${note.letterId._id}`} className="text-primary hover:underline font-bold">
                          Sent in letter: &ldquo;{note.letterId.title}&rdquo;
                        </Link>
                      ) : (
                        <span className="font-semibold">
                          Sent in Open When: &ldquo;{note.openWhenLetterId?.title}&rdquo;
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
