"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { BookOpen, Plus, Trash2, Loader2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { Fields } from "@/components/ui/Fields";
import { AsyncButton, LoadError, Loading, StaleNote, useLoadStatus } from "@/components/ui/States";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { format } from "date-fns";

interface JournalEntry {
  _id: string;
  title: string;
  content: string;
  mood: "loved" | "cozy" | "happy" | "excited" | "thoughtful";
  createdAt: string;
  userId: {
    _id: string;
    name: string;
    avatar?: string;
  };
}

const moodEmojis: Record<string, string> = {
  loved: "❤️",
  cozy: "☕",
  happy: "☀️",
  excited: "✨",
  thoughtful: "🌙",
};

export default function JournalPage() {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [error, setError] = useState("");

  // Form State
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [mood, setMood] = useState<"loved" | "cozy" | "happy" | "excited" | "thoughtful">("cozy");
  const [submitting, setSubmitting] = useState(false);

  const load = useLoadStatus();

  const fetchEntries = async () => {
    try {
      const response = await api.get("/journal");
      load.ok();
      if (response.data.success) {
        setEntries(response.data.data);
      }
    } catch (err) {
      load.fail();
      console.error("Failed to load journal entries:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(() => fetchEntries());
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !content) return;
    setError("");
    setSubmitting(true);

    try {
      const response = await api.post("/journal", {
        title,
        content,
        mood,
      });

      if (response.data.success) {
        setEntries((prev) => [response.data.data, ...prev]);
        setIsModalOpen(false);
        setTitle("");
        setContent("");
        setMood("cozy");
      }
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setError(err.response?.data?.error || "Failed to create journal entry");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this journal entry?")) return;
    try {
      await api.delete(`/journal/${id}`);
      setEntries((prev) => prev.filter((entry) => entry._id !== id));
    } catch (err) {
      console.error("Failed to delete entry:", err);
    }
  };

  return (
    <div className="flex flex-col pb-8">
      {/* Header */}
      <div className="flex justify-end gap-2">
        <button
          onClick={() => setIsModalOpen(true)}
          className="btn-primary"
        >
          <Plus className="w-4 h-4" /> New Entry
        </button>
      </div>

      {/* Grid of Journal logs */}
      {load.isRefetchError && <div className="mb-4"><StaleNote onRetry={() => fetchEntries()} /></div>}
      {loading ? (
        <Loading label="Loading journal" shape="card" count={4} className="grid grid-cols-1 md:grid-cols-2 gap-6" itemClassName="h-64" />
      ) : load.isLoadingError ? (
        <LoadError message="Couldn't load your journal." onRetry={() => { setLoading(true); fetchEntries(); }} />
      ) : entries.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 bg-card border border-border rounded-2xl text-center">
          <BookOpen className="w-12 h-12 text-muted-foreground/30 mb-3" />
          <h3 className="text-lg font-bold text-foreground">No journal logs</h3>
          <p className="text-sm text-muted-foreground mt-1 max-w-xs mx-auto">
            Write down your first entry today! Tell them how much you love them or write about your week.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {entries.map((entry) => (
            <motion.div
              layout
              key={entry._id}
              className="card-cozy p-6 flex flex-col justify-between relative overflow-hidden"
              whileHover={{ y: -4 }}
            >
              {/* Mood Badge absolute top right */}
              <div className="absolute top-4 right-4 flex items-center gap-2">
                <span className="text-sm" title={`Mood: ${entry.mood}`}>
                  {moodEmojis[entry.mood]}
                </span>
              </div>

              <div>
                <span className="text-xs font-bold text-primary uppercase tracking-wider bg-primary/10 py-1 px-2.5 rounded-full mb-3 inline-block">
                  {format(new Date(entry.createdAt), "PP")}
                </span>

                <h3 className="text-lg font-bold text-foreground leading-tight mb-3">
                  {entry.title}
                </h3>

                <p className="handwritten text-2xl text-foreground leading-relaxed whitespace-pre-wrap">
                  {entry.content}
                </p>
              </div>

              <div className="border-t border-border/60 pt-4 flex items-center justify-between mt-6">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center font-bold text-xs text-primary uppercase">
                    {entry.userId.name.slice(0, 1)}
                  </div>
                  <span className="text-xs font-bold text-muted-foreground">
                    Written by {entry.userId.name}
                  </span>
                </div>

                <AsyncButton busyLabel="Deleting" aria-label="Delete"
                  onClick={(e) => handleDelete(entry._id, e)}
                  className="text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </AsyncButton>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Creation Modal */}
        {isModalOpen && (
          <Sheet title="New Journal Entry" onClose={() => setIsModalOpen(false)}>
              <form onSubmit={handleSubmit}>
                <Fields saving={submitting} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="journalview-1" className="text-sm font-semibold text-muted-foreground">Entry title</label>
                  <input id="journalview-1"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. A Cozy Evening, Missing You Extra Today"
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-muted-foreground">Mood</label>
                  <div className="flex gap-2">
                    {(Object.keys(moodEmojis) as Array<"loved" | "cozy" | "happy" | "excited" | "thoughtful">).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMood(m)}
                        className={cn(
                          "px-3 py-2 rounded-xl border text-xs font-semibold capitalize flex items-center gap-1.5 cursor-pointer transition-all min-h-[44px]",
                          mood === m
                            ? "bg-primary border-primary text-primary-foreground"
                            : "bg-muted/50 border-border/50 text-muted-foreground hover:bg-muted"
                        )}
                      >
                        <span>{moodEmojis[m]}</span>
                        <span className="hidden sm:inline">{m}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="journalview-2" className="text-sm font-semibold text-muted-foreground">Your story</label>
                  <textarea id="journalview-2"
                    required
                    rows={8}
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Write your thoughts..."
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
                  />
                </div>

                {error && (
                  <p className="text-xs text-primary font-semibold bg-rose-50 dark:bg-rose-950/20 py-1.5 px-3 rounded-lg border border-rose-100 dark:border-rose-900/30">
                    {error}
                  </p>
                )}

                <div className="sheet-foot">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-primary w-full mt-2"
                  >
                    {submitting ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Saving...
                      </span>
                    ) : (
                      "Save entry"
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
