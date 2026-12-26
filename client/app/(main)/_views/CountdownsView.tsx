"use client";

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Plus, Trash2, Calendar, Clock, Loader2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { Fields } from "@/components/ui/Fields";
import { AsyncButton, LoadError, Loading, StaleNote, useLoadStatus } from "@/components/ui/States";
import api from "@/lib/api";
import { StudyLink } from "@/components/study/StudyLink";
import { formatDay } from "@/components/study/styles";
import { useCountdown } from "@/hooks/useCountdown";
import { format } from "date-fns";

interface Countdown {
  _id: string;
  title: string;
  description?: string;
  targetDate: string;
  coverImage?: string;
  /** A study deadline: changed in Study, not here. */
  study?: boolean;
  day?: string;
  isEstimate?: boolean;
}

export default function CountdownsPage() {
  const [countdowns, setCountdowns] = useState<Countdown[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [error, setError] = useState("");

  // Form State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [coverImage, setCoverImage] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useLoadStatus();

  const fetchCountdowns = async () => {
    try {
      const response = await api.get("/countdowns");
      load.ok();
      if (response.data.success) {
        setCountdowns(response.data.data);
      }
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      load.fail();
      console.error("Failed to fetch countdowns:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(() => fetchCountdowns());
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !targetDate) return;
    setError("");
    setCreating(true);

    try {
      const response = await api.post("/countdowns", {
        title,
        description,
        targetDate,
        coverImage: coverImage || undefined,
      });

      if (response.data.success) {
        setCountdowns((prev) => [...prev, response.data.data].sort((a, b) => new Date(a.targetDate).getTime() - new Date(b.targetDate).getTime()));
        setIsModalOpen(false);
        setTitle("");
        setDescription("");
        setTargetDate("");
        setCoverImage("");
      }
    } catch (err: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
      setError(err.response?.data?.error || "Failed to create countdown");
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this countdown?")) return;
    try {
      await api.delete(`/countdowns/${id}`);
      setCountdowns((prev) => prev.filter((c) => c._id !== id));
    } catch (err) {
      console.error("Failed to delete countdown:", err);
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
          <Plus className="w-4 h-4" /> Add countdown
        </button>
      </div>

      {/* Content Grid */}
      {load.isRefetchError && <div className="mb-4"><StaleNote onRetry={() => fetchCountdowns()} /></div>}
      {loading ? (
        <Loading label="Loading countdowns" shape="card" count={3} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6" itemClassName="h-56" />
      ) : load.isLoadingError ? (
        <LoadError message="Couldn't load your countdowns." onRetry={() => { setLoading(true); fetchCountdowns(); }} />
      ) : countdowns.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 bg-card border border-border rounded-2xl text-center">
          <Clock className="w-12 h-12 text-muted-foreground/30 mb-3" />
          <h3 className="text-lg font-bold text-foreground">No active countdowns</h3>
          <p className="text-sm text-muted-foreground mt-1 max-w-xs">
            Start a countdown for your next trip, anniversary, or visit!
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {countdowns.map((countdown) => (
            <CountdownCard key={countdown._id} countdown={countdown} onDelete={handleDelete} />
          ))}
        </div>
      )}

      {/* Creation Modal */}
        {isModalOpen && (
          <Sheet title="New Countdown" onClose={() => setIsModalOpen(false)}>
              <form onSubmit={handleSubmit}>
                <Fields saving={creating} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="countdownsview-1" className="text-sm font-semibold text-muted-foreground">Title</label>
                  <input id="countdownsview-1"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Next Hug, Trip to Beach"
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="countdownsview-2" className="text-sm font-semibold text-muted-foreground">Description (optional)</label>
                  <textarea id="countdownsview-2"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe what we are waiting for!"
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="countdownsview-3" className="text-sm font-semibold text-muted-foreground">Target date and time</label>
                  <input id="countdownsview-3"
                    type="datetime-local"
                    required
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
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
                    disabled={creating}
                    className="btn-primary w-full mt-2"
                  >
                    {creating ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Creating...
                      </span>
                    ) : (
                      "Create Countdown"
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

// Countdown Card component to update timer dynamically
function CountdownCard({ countdown, onDelete }: { countdown: Countdown; onDelete: (id: string) => Promise<void> }) {
  const timer = useCountdown(countdown.targetDate);

  return (
    <motion.div
      layout
      className="card-cozy p-6 flex flex-col justify-between"
      whileHover={{ y: -4, scale: 1.01 }}
    >
      <div>
        <div className="flex items-start justify-between gap-4 mb-2">
          <h3 className="font-bold text-foreground text-lg leading-tight line-clamp-1">
            {countdown.title}
          </h3>
          {countdown.study ? <StudyLink title={countdown.title} /> : <AsyncButton busyLabel="Deleting"
            onClick={() => onDelete(countdown._id)}
            className="rounded-lg text-muted-foreground hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 transition-all cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
            title="Delete countdown"
          >
            <Trash2 className="w-4 h-4" />
          </AsyncButton>}
        </div>

        {countdown.description && (
          <p className="text-xs text-muted-foreground mb-4 line-clamp-2">
            {countdown.description}
          </p>
        )}

        <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-semibold uppercase tracking-wider mb-4">
          <Calendar className="w-4 h-4 text-primary" />
          <span>
            {countdown.study && countdown.day
              ? `${countdown.isEstimate ? "About " : ""}${formatDay(countdown.day)}`
              : format(new Date(countdown.targetDate), "PPP p")}
          </span>
        </div>
      </div>

      <div>
        {timer.isExpired && countdown.study ? (
          <p className="text-sm font-semibold text-muted-foreground">This day has passed.</p>
        ) : timer.isExpired ? (
          <div className="py-2 px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 text-emerald-800 dark:text-emerald-400 text-center font-bold text-sm">
            It&apos;s time! 🎉
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-2 text-center bg-background border border-border/50 rounded-2xl p-3">
            <div className="flex flex-col">
              <span className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">
                {timer.days}
              </span>
              <span className="text-xs uppercase tracking-wider text-muted-foreground font-bold">Days</span>
            </div>
            <div className="flex flex-col">
              <span className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">
                {timer.hours}
              </span>
              <span className="text-xs uppercase tracking-wider text-muted-foreground font-bold">Hours</span>
            </div>
            <div className="flex flex-col">
              <span className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">
                {timer.minutes}
              </span>
              <span className="text-xs uppercase tracking-wider text-muted-foreground font-bold">Min</span>
            </div>
            <div className="flex flex-col">
              <span className="text-xl sm:text-2xl font-bold text-foreground tabular-nums">
                {timer.seconds}
              </span>
              <span className="text-xs uppercase tracking-wider text-muted-foreground font-bold">Sec</span>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}
