"use client";

import { useState, useEffect } from "react";
import { Fields } from "@/components/ui/Fields";
import { motion, AnimatePresence } from "framer-motion";
import { Flower2, Trash2, Heart, Loader2 } from "lucide-react";
import { AsyncButton, LoadError, Loading, StaleNote, useLoadStatus } from "@/components/ui/States";
import api from "@/lib/api";
import { saveLater, saveNow } from "@/lib/saveLater";
import { useAuthStore } from "@/stores/useAuthStore";
import { cn } from "@/lib/utils";
import { format } from "date-fns";

interface Gratitude {
  _id: string;
  content: string;
  likes: string[];
  createdAt: string;
  userId: {
    _id: string;
    name: string;
    avatar?: string;
  };
}

export default function GratitudePage() {
  const { user } = useAuthStore();
  const [items, setItems] = useState<Gratitude[]>([]);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useLoadStatus();

  const fetchItems = async () => {
    try {
      const response = await api.get("/gratitude");
      load.ok();
      if (response.data.success) {
        setItems(response.data.data);
      }
    } catch (err) {
      load.fail();
      console.error("Failed to load gratitude items:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    Promise.resolve().then(() => fetchItems());
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSubmitting(true);

    try {
      const response = await api.post("/gratitude", { content });
      if (response.data.success) {
        setItems((prev) => [response.data.data, ...prev]);
        setContent("");
      }
    } catch (err) {
      console.error("Failed to add gratitude item:", err);
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => saveNow, []);

  const handleLike = (id: string, liked: boolean) => {
    const me = user?._id;
    if (!me) return;
    const show = (value: boolean) =>
      setItems((prev) =>
        prev.map((item) => {
          if (item._id !== id) return item;
          const others = item.likes.filter((like) => like !== me);
          return { ...item, likes: value ? [...others, me] : others };
        }),
      );
    show(liked);
    saveLater(`like:${id}`, {
      value: liked,
      send: (value, config) => api.post(`/gratitude/${id}/like`, { liked: value }, config),
      undo: show,
    });
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this gratitude item?")) return;
    try {
      await api.delete(`/gratitude/${id}`);
      setItems((prev) => prev.filter((item) => item._id !== id));
    } catch (err) {
      console.error("Failed to delete item:", err);
    }
  };

  return (
    <div className="flex flex-col pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
        {/* Composer (Left Panel) */}
        <div className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-sm">
          <h3 className="font-bold text-foreground text-sm uppercase tracking-wider mb-4">
            Express Thanks
          </h3>

          <form onSubmit={handleSubmit}>
            <Fields saving={submitting} className="space-y-4">
            <textarea
              required
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              aria-label="What are you grateful for today?"
              placeholder="What are you grateful for today? e.g. Grateful that you listened to me complain about work..."
              className="w-full px-4 py-2.5 rounded-xl bg-background border border-border text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all duration-200"
            />
            <button
              type="submit"
              disabled={submitting || !content.trim()}
              className="btn-primary w-full"
            >
              {submitting ? (
                <span className="flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Submitting...
                </span>
              ) : (
                "Post to Board 🌼"
              )}
            </button>
            </Fields>
          </form>
        </div>

        {/* Board Display (Right/Middle Panel) */}
        <div className="lg:col-span-2 space-y-4">
          <h3 className="font-bold text-foreground text-sm uppercase tracking-wider mb-2">
            Shared board
          </h3>

          {load.isRefetchError && <div className="mb-4"><StaleNote onRetry={() => fetchItems()} /></div>}
          {loading ? (
            <Loading label="Loading gratitude notes" shape="card" count={4} className="grid grid-cols-1 md:grid-cols-2 gap-4" itemClassName="h-36" />
          ) : load.isLoadingError ? (
            <LoadError message="Couldn't load the gratitude board." onRetry={() => { setLoading(true); fetchItems(); }} />
          ) : items.length === 0 ? (
            <div className="p-8 rounded-3xl border border-border bg-card text-center">
              <Flower2 className="w-10 h-10 text-muted-foreground/30 mx-auto mb-2" />
              <p className="text-xs text-muted-foreground italic">No posts on the gratitude board yet.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <AnimatePresence initial={false}>
                {items.map((item) => {
                  const hasLiked = user?._id ? item.likes.includes(user._id) : false;
                  return (
                    <motion.div
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="card-cozy p-5 flex flex-col justify-between"
                      key={item._id}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-4 mb-3">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-full bg-primary/20 flex items-center justify-center font-bold text-xs text-foreground uppercase">
                              {item.userId.name.slice(0, 1)}
                            </div>
                            <span className="text-xs font-bold text-muted-foreground">
                              {item.userId.name}
                            </span>
                          </div>

                          <span className="text-xs text-muted-foreground uppercase tracking-wider">
                            {format(new Date(item.createdAt), "MMM d")}
                          </span>
                        </div>

                        <p className="handwritten text-2xl text-foreground leading-relaxed mb-4">
                          &ldquo;{item.content}&rdquo;
                        </p>
                      </div>

                      <div className="border-t border-border/60 pt-3 flex items-center justify-between">
                        {/* Like Button */}
                        <button
                          onClick={() => handleLike(item._id, !hasLiked)}
                          className={cn(
                            "flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider py-1 px-2.5 rounded-lg transition-all cursor-pointer min-h-[44px]",
                            hasLiked
                              ? "bg-rose-50 dark:bg-rose-950/20 text-primary border border-rose-100 dark:border-rose-900/30"
                              : "text-muted-foreground hover:text-rose-500"
                          )}
                        >
                          <Heart className={cn("w-4 h-4", hasLiked ? "fill-rose-500 text-rose-500" : "")} />
                          <span>{item.likes.length || ""} Like</span>
                        </button>

                        {/* Delete Button */}
                        {user?._id === item.userId._id && (
                          <AsyncButton busyLabel="Deleting" aria-label="Delete"
                            onClick={() => handleDelete(item._id)}
                            className="text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </AsyncButton>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
