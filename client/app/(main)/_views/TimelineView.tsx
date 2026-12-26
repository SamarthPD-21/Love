"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Plus, Trash2, Loader2, Heart, Plane, Gift, Star, Sparkles } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { Fields } from "@/components/ui/Fields";
import { AsyncButton, LoadError, Loading, StaleNote, useLoadStatus } from "@/components/ui/States";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { format } from "date-fns";

interface Milestone {
  _id: string;
  title: string;
  date: string;
  description?: string;
  icon?: string;
  photos?: string[];
  userId: {
    _id: string;
    name: string;
    avatar?: string;
  };
}

const iconsMap: Record<string, React.ComponentType<{ className?: string }>> = {
  heart: Heart,
  plane: Plane,
  gift: Gift,
  star: Star,
};

export default function TimelinePage() {
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [error, setError] = useState("");

  // Form State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [icon, setIcon] = useState("heart");
  const [creating, setCreating] = useState(false);

  const load = useLoadStatus();

  const fetchMilestones = async () => {
    try {
      const response = await api.get("/timeline");
      load.ok();
      if (response.data.success) {
        setMilestones(response.data.data);
      }
    } catch (err) {
      load.fail();
      console.error("Failed to fetch milestones:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(() => fetchMilestones());
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !date) return;
    setError("");
    setCreating(true);

    try {
      const response = await api.post("/timeline", {
        title,
        description,
        date,
        icon,
      });

      if (response.data.success) {
        setMilestones((prev) => [...prev, response.data.data].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()));
        setIsModalOpen(false);
        setTitle("");
        setDescription("");
        setDate("");
        setIcon("heart");
      }
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setError(err.response?.data?.error || "Failed to create milestone");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this milestone?")) return;
    try {
      await api.delete(`/timeline/${id}`);
      setMilestones((prev) => prev.filter((m) => m._id !== id));
    } catch (err) {
      console.error("Failed to delete milestone:", err);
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
          <Plus className="w-4 h-4" /> Add Milestone
        </button>
      </div>

      {/* Content */}
      {load.isRefetchError && <div className="mb-4"><StaleNote onRetry={() => fetchMilestones()} /></div>}
      {loading ? (
        <Loading label="Loading milestones" shape="card" count={3} className="block mx-auto max-w-3xl space-y-12 pl-20 sm:px-4 sm:[&>*]:w-[45%] sm:[&>*:nth-child(even)]:ml-auto" itemClassName="h-40" />
      ) : load.isLoadingError ? (
        <LoadError message="Couldn't load your milestones." onRetry={() => { setLoading(true); fetchMilestones(); }} />
      ) : milestones.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 bg-card border border-border rounded-2xl text-center">
          <Sparkles className="w-12 h-12 text-muted-foreground/30 mb-3" />
          <h3 className="text-lg font-bold text-foreground">No milestones yet</h3>
          <p className="text-sm text-muted-foreground mt-1 max-w-xs">
            Start documenting your story! Add details about your first meeting, dates, or anniversaries.
          </p>
        </div>
      ) : (
        <div className="relative flex-1 max-w-3xl mx-auto w-full px-4">
          {/* Vertical Connecting Track */}
          <div className="absolute left-[39px] sm:left-1/2 top-4 bottom-4 w-0.5 bg-border -translate-x-1/2" />

          {/* Milestones list */}
          <div className="space-y-12">
            {milestones.map((milestone, idx) => {
              const IconComponent = iconsMap[milestone.icon || "heart"] || Heart;
              const isEven = idx % 2 === 0;

              return (
                <motion.div
                  key={milestone._id}
                  className={cn(
                    "flex flex-row items-center w-full relative",
                    isEven ? "sm:flex-row-reverse" : ""
                  )}
                >
                  {/* Left/Right Card spacing */}
                  <div className="w-14 sm:w-1/2" />

                  {/* Icon Node */}
                  <div className="absolute left-6 sm:left-1/2 w-12 h-12 rounded-full bg-background border-2 border-primary flex items-center justify-center -translate-x-1/2 z-10 shadow-md">
                    <IconComponent className="w-5 h-5 text-primary fill-primary/10" />
                  </div>

                  {/* Card Container */}
                  <div className="flex-1 sm:w-1/2 pl-6 sm:pl-12 sm:pr-12">
                    <motion.div
                      className="card-cozy p-6 relative group"
                      whileHover={{ scale: 1.01, y: -2 }}
                    >
                      <div className="flex items-start justify-between gap-4 mb-2">
                        <span className="text-xs font-bold text-primary uppercase tracking-wider bg-primary/10 py-1 px-2.5 rounded-full">
                          {format(new Date(milestone.date), "MMMM d, yyyy")}
                        </span>
                        <AsyncButton busyLabel="Deleting" aria-label="Delete"
                          onClick={() => handleDelete(milestone._id)}
                          className="sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 rounded-lg text-muted-foreground hover:text-rose-500 transition-all cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
                        >
                          <Trash2 className="w-4 h-4" />
                        </AsyncButton>
                      </div>

                      <h3 className="text-lg font-bold text-foreground leading-snug">
                        {milestone.title}
                      </h3>

                      {milestone.description && (
                        <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
                          {milestone.description}
                        </p>
                      )}
                    </motion.div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      )}

      {/* Creation Modal */}
        {isModalOpen && (
          <Sheet title="Add Milestone" onClose={() => setIsModalOpen(false)}>
              <form onSubmit={handleSubmit}>
                <Fields saving={creating} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="timelineview-1" className="text-sm font-semibold text-muted-foreground">Title</label>
                  <input id="timelineview-1"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. The Day We Met, Our First Flight"
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all duration-200"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="timelineview-2" className="text-sm font-semibold text-muted-foreground">Description</label>
                  <textarea id="timelineview-2"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe this beautiful moment..."
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all duration-200"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="timelineview-3" className="text-sm font-semibold text-muted-foreground">Date</label>
                  <input id="timelineview-3"
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-all duration-200"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-muted-foreground">Choose icon</label>
                  <div className="flex gap-4">
                    {Object.keys(iconsMap).map((key) => {
                      const IconNode = iconsMap[key];
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setIcon(key)}
                          className={cn(
                            "p-3 rounded-xl border transition-all cursor-pointer",
                            icon === key
                              ? "bg-primary border-primary text-primary-foreground"
                              : "bg-muted/50 border-border/50 text-muted-foreground hover:bg-muted hover:text-foreground"
                          )}
                        >
                          <IconNode className="w-5 h-5" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {error && (
                  <p className="text-xs text-primary font-semibold bg-rose-50 dark:bg-rose-950/20 py-1.5 px-3 rounded-lg border border-rose-100 dark:border-rose-900/30">
                    {error}
                  </p>
                )}

                <div className="sheet-foot">
                  <button
                    type="submit"
                    disabled={creating}
                    className="btn-primary w-full mt-2"
                  >
                    {creating ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Adding...
                      </span>
                    ) : (
                      "Save Milestone"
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
