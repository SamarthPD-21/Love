"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Target, Plus, Trash2, Calendar, CheckSquare, Square, Loader2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { Fields } from "@/components/ui/Fields";
import { AsyncButton, LoadError, Loading, StaleNote, useLoadStatus } from "@/components/ui/States";
import api from "@/lib/api";
import { saveLater, saveNow } from "@/lib/saveLater";
import { StudyLink } from "@/components/study/StudyLink";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { formatDay } from "@/components/study/styles";

interface Dream {
  _id: string;
  title: string;
  description?: string;
  category: "travel" | "fun" | "house" | "career" | "general";
  isCompleted: boolean;
  targetDate?: string;
  /** A study goal: changed in Study, not here. */
  study?: boolean;
}

export default function DreamsPage() {
  const [dreams, setDreams] = useState<Dream[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [error, setError] = useState("");

  // Filter category
  const [activeFilter, setActiveFilter] = useState<string>("all");

  // Form State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<"travel" | "fun" | "house" | "career" | "general">("general");
  const [targetDate, setTargetDate] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useLoadStatus();
  const router = useRouter();

  const fetchDreams = async () => {
    try {
      const response = await api.get("/dreams");
      load.ok();
      if (response.data.success) {
        setDreams(response.data.data);
      }
    } catch (err) {
      load.fail();
      console.error("Failed to load dreams:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(() => fetchDreams());
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title) return;
    setError("");
    setSubmitting(true);

    try {
      const response = await api.post("/dreams", {
        title,
        description,
        category,
        targetDate: targetDate || undefined,
      });

      if (response.data.success) {
        setDreams((prev) => [response.data.data, ...prev]);
        setIsModalOpen(false);
        setTitle("");
        setDescription("");
        setCategory("general");
        setTargetDate("");
      }
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setError(err.response?.data?.error || "Failed to add dream");
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => saveNow, []);

  const handleToggleCompleted = (id: string, currentStatus: boolean) => {
    const show = (isCompleted: boolean) =>
      setDreams((prev) => prev.map((d) => (d._id === id ? { ...d, isCompleted } : d)));
    show(!currentStatus);
    saveLater(`dream:${id}`, {
      value: !currentStatus,
      send: (isCompleted, config) => api.put(`/dreams/${id}`, { isCompleted }, config),
      undo: show,
    });
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this dream goal?")) return;
    try {
      await api.delete(`/dreams/${id}`);
      setDreams((prev) => prev.filter((d) => d._id !== id));
    } catch (err) {
      console.error("Failed to delete dream:", err);
    }
  };

  // Stats calculation
  const completedCount = dreams.filter((d) => d.isCompleted).length;
  const totalCount = dreams.length;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // Filtered List
  const filteredDreams = dreams.filter(
    (d) => activeFilter === "all" || d.category === activeFilter
  );

  return (
    <div className="flex flex-col pb-8">
      {/* Header */}
      <div className="flex justify-end gap-2">
        <button
          onClick={() => setIsModalOpen(true)}
          className="btn-primary"
        >
          <Plus className="w-4 h-4" /> Add Goal
        </button>
      </div>

      {/* Progress Bar Header Card */}
      <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex-1">
          <div className="flex justify-between items-center mb-2">
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
              Bucket List Completed
            </span>
            <span className="text-sm font-bold text-primary">{loading ? <Loading label="Loading progress" shape="block" itemClassName="h-5 w-20 rounded-full" /> : load.isLoadingError ? "—" : `${progressPercent}% (${completedCount}/${totalCount})`}</span>
          </div>
          <div className="w-full h-3 bg-muted border border-border/50 rounded-full overflow-hidden">
            <motion.div
              className="h-full bg-primary"
              initial={{ width: 0 }}
              animate={{ width: `${progressPercent}%` }}
              transition={{ duration: 0.8, ease: "easeOut" }}
            />
          </div>
        </div>

        {/* Category Filters */}
        <div className="flex flex-wrap gap-2">
          {["all", "travel", "fun", "house", "career", "general"].map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveFilter(cat)}
              className={cn(
                "px-3.5 py-1.5 rounded-xl text-xs font-semibold capitalize border transition-all cursor-pointer min-h-[44px]",
                activeFilter === cat
                  ? "bg-primary border-primary text-primary-foreground"
                  : "bg-card border-border text-muted-foreground hover:bg-muted"
              )}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Content grid list */}
      {load.isRefetchError && <div className="mb-4"><StaleNote onRetry={() => fetchDreams()} /></div>}
      {loading ? (
        <Loading label="Loading dreams" shape="card" count={3} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" itemClassName="h-48" />
      ) : load.isLoadingError ? (
        <LoadError message="Couldn't load your dreams." onRetry={() => { setLoading(true); fetchDreams(); }} />
      ) : filteredDreams.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 bg-card border border-border rounded-2xl text-center">
          <Target className="w-12 h-12 text-muted-foreground/30 mb-3" />
          <h3 className="text-lg font-bold text-foreground">No dreams found</h3>
          <p className="text-sm text-muted-foreground mt-1 max-w-xs mx-auto">
            {activeFilter === "all" ? "Add the first goal you want to reach together." : `Nothing under ${activeFilter} yet.`}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <AnimatePresence initial={false}>
            {filteredDreams.map((dream) => (
              <motion.div
                layout
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className={cn(
                  "card-cozy p-6 flex flex-col justify-between cursor-pointer border transition-all",
                  dream.isCompleted ? "bg-muted/50 border-emerald-500/20" : ""
                )}
                onClick={() =>
                  dream.study ? router.push("/study?tab=goals") : handleToggleCompleted(dream._id, dream.isCompleted)
                }
                key={dream._id}
              >
                <div>
                  <div className="flex items-start justify-between gap-4 mb-2">
                    <span className="text-xs font-bold text-foreground uppercase tracking-wider bg-primary/10 py-1 px-2.5 rounded-full">
                      {dream.study ? "goal" : dream.category}
                    </span>
                    {dream.study ? <StudyLink title={dream.title} /> : <AsyncButton busyLabel="Deleting" aria-label="Delete"
                      onClick={(e) => handleDelete(dream._id, e)}
                      className="rounded-lg text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" />
                    </AsyncButton>}
                  </div>

                  <div className="flex items-center gap-3">
                    {dream.isCompleted ? (
                      <CheckSquare className="w-5 h-5 text-emerald-500 shrink-0" />
                    ) : (
                      <Square className="w-5 h-5 text-muted-foreground shrink-0" />
                    )}
                    <h3 className={cn(
                      "font-bold text-foreground text-base leading-snug",
                      dream.isCompleted ? "line-through text-muted-foreground" : ""
                    )}>
                      {dream.title}
                    </h3>
                  </div>

                  {dream.description && (
                    <p className={cn(
                      "text-xs text-muted-foreground mt-2 pl-8 leading-relaxed",
                      dream.isCompleted ? "line-through" : ""
                    )}>
                      {dream.description}
                    </p>
                  )}
                </div>

                {dream.targetDate && (
                  <div className="mt-4 pl-8 flex items-center gap-1.5 text-xs text-muted-foreground font-semibold uppercase tracking-wider">
                    <Calendar className="w-4 h-4 text-primary" />
                    <span>Target: {dream.study ? formatDay(dream.targetDate.slice(0, 10)) : format(new Date(dream.targetDate), "PP")}</span>
                  </div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      {/* Creation Modal */}
        {isModalOpen && (
          <Sheet title="Add Future Goal" onClose={() => setIsModalOpen(false)}>
              <form onSubmit={handleSubmit}>
                <Fields saving={submitting} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="dreamsview-1" className="text-sm font-semibold text-muted-foreground">Goal title</label>
                  <input id="dreamsview-1"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Travel to Switzerland, Buy an apartment"
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="dreamsview-2" className="text-sm font-semibold text-muted-foreground">Description (optional)</label>
                  <textarea id="dreamsview-2"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="How are we going to make this dream happen?"
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="dreamsview-3" className="text-sm font-semibold text-muted-foreground">Category</label>
                    <select id="dreamsview-3"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as "travel" | "fun" | "house" | "career" | "general")}
                      className="w-full px-3 py-2.5 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200 cursor-pointer"
                    >
                      <option value="general">General</option>
                      <option value="travel">Travel</option>
                      <option value="fun">Fun</option>
                      <option value="house">House</option>
                      <option value="career">Career</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="dreamsview-4" className="text-sm font-semibold text-muted-foreground">Target date</label>
                    <input id="dreamsview-4"
                      type="date"
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
                    />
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
                    disabled={submitting || !title}
                    className="btn-primary w-full mt-2"
                  >
                    {submitting ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Adding...
                      </span>
                    ) : (
                      "Save Goal"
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
