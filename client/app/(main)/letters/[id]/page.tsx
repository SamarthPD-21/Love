"use client";

import { useState, useEffect, use, useRef } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, Trash2, Calendar, Gift, Music, Mic, Image as ImageIcon, Sparkles, Loader2, MailOpen } from "lucide-react";
import { format } from "date-fns";
import { Sheet } from "@/components/ui/Sheet";
import { AudioPlayer } from "@/components/voice/AudioPlayer";
import { LoadError, StaleNote } from "@/components/ui/States";
import api from "@/lib/api";
import { Media } from "@/components/ui/Media";
import { useToastStore } from "@/stores/useToastStore";
import { duration, ease } from "@/lib/motion";
import { useSoundEffects } from "@/hooks/useSoundEffects";
import { cn } from "@/lib/utils";

interface LetterDetailPageProps {
  params: Promise<{ id: string }>;
}

export default function LetterDetailPage({ params }: LetterDetailPageProps) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  const { playSound } = useSoundEffects();

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [confirmEvent, setConfirmEvent] = useState(false);
  // The seal breaking. Only after the server has said yes, and a tap ends it early.
  const [opening, setOpening] = useState(false);
  const reducedMotion = useReducedMotion();
  // Focus follows an opening made here: to Skip, then to the letter itself.
  const justOpened = useRef(false);
  useEffect(() => {
    if (!opening) return;
    const timer = setTimeout(() => setOpening(false), 520);
    return () => clearTimeout(timer);
  }, [opening]);

  // Fetch letter details
  const { data: letter, isLoading, error, isLoadingError, isRefetchError, refetch } = useQuery({
    queryKey: ["letter", id],
    queryFn: async () => {
      const res = await api.get(`/letters/${id}`);
      return res.data.data;
    },
  });

  // Unlock mutation (manual)
  const unlockMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post(`/letters/${id}/unlock`);
      return res.data.data;
    },
    onSuccess: (updatedLetter) => {
      // The unlock reply names the sender by id only; keep the name already loaded.
      queryClient.setQueryData(["letter", id], (old: { userId?: unknown } | undefined) => ({
        ...updatedLetter,
        userId: old?.userId ?? updatedLetter.userId,
      }));
      queryClient.invalidateQueries({ queryKey: ["letters"] });
      justOpened.current = true;
      setOpening(!reducedMotion);
      playSound("chime");
    },
    onError: () => {
      showToast("Failed to unlock letter. Please try again.", "error");
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: async () => {
      await api.delete(`/letters/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["letters"] });
      showToast("Letter deleted successfully.", "success");
      router.push("/letters");
    },
    onError: () => {
      showToast("Failed to delete letter.", "error");
    },
  });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-muted-foreground gap-3">
        <Loader2 className="w-6 h-6 text-primary animate-spin" />
        <p className="text-sm font-medium">Opening letter...</p>
      </div>
    );
  }

  const missing = (error as { response?: { status?: number } } | null)?.response?.status === 404;
  if (isLoadingError && !missing) {
    return <LoadError message="Couldn't open this letter." onRetry={() => refetch()} />;
  }

  if (missing || !letter) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4">
        <span className="text-5xl">⚠️</span>
        <h2 className="text-lg font-bold">Letter not found</h2>
        <button
          onClick={() => router.push("/letters")}
          className="btn-primary"
        >
          Back to Letters
        </button>
      </div>
    );
  }

  const handleManualUnlock = () => {
    playSound("tap");
    unlockMutation.mutate();
  };

  return (
    <>
      <div className="max-w-2xl mx-auto space-y-6 pb-12 px-4 sm:px-0">
        
        {/* Header navigation bar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              aria-label="Back"
              onClick={() => router.back()}
              className="rounded-xl bg-card border border-border text-muted-foreground hover:text-foreground transition-all cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <h1 className="text-xl font-bold tracking-tight text-foreground truncate max-w-[240px]">
              {letter.title}
            </h1>
          </div>

          <button aria-label="Delete"
            onClick={() => {
              playSound("tap");
              setShowDeleteConfirm(true);
            }}
            className="rounded-xl border border-border bg-card text-muted-foreground hover:text-destructive hover:border-destructive/30 transition-all cursor-pointer inline-flex shrink-0 min-h-[44px] min-w-[44px] items-center justify-center"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {isRefetchError && <StaleNote onRetry={() => refetch()} />}

        {/* Sealed envelope until the letter is unlocked */}
        {!letter.isUnlocked || opening ? (
          <div className="flex flex-col items-center justify-center py-12 text-center space-y-8">
            
            {/* The envelope. The paper stays blank: the words arrive with the letter itself. */}
            <div
              style={{ perspective: "1200px" }}
              className={cn("w-full max-w-md aspect-[1.58] relative flex items-center justify-center overflow-visible", opening && "cursor-pointer")}
              onClick={opening ? () => setOpening(false) : undefined}
            >
              {/* Backside flap & base pocket */}
              <div className="absolute inset-0 bg-[#E0D9D0] dark:bg-[#2B2635] rounded-2xl shadow-xl border border-[#D5CDC3] dark:border-[#383144]" />

              {opening && (
                <motion.div
                  aria-hidden="true"
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: "-42%" }}
                  transition={{ duration: 0.3, delay: 0.22, ease: ease.out }}
                  className="absolute inset-x-5 top-4 bottom-4 z-20 rounded-lg bg-[#FAF9F6] dark:bg-zinc-800 border border-[#F0EFEA] dark:border-zinc-700 shadow-md"
                />
              )}

              {/* Triangular Front Pocket Cover (Z-index 25) */}
              <div
                className="absolute inset-0 z-25 bg-[#D2CAC0] dark:bg-[#241F2D] rounded-2xl border-t border-white/5"
                style={{ clipPath: "polygon(0% 100%, 100% 100%, 100% 30%, 50% 65%, 0% 30%)" }}
              />

              {/* Top flap, hinged on the top edge */}
              <motion.div
                style={{ clipPath: "polygon(0% 0%, 100% 0%, 50% 65%)", transformOrigin: "top" }}
                animate={opening ? { rotateX: 165, zIndex: 10 } : { rotateX: 0, zIndex: 30 }}
                transition={{ duration: duration.normal, delay: 0.08, ease: ease.standard, zIndex: { delay: 0.17, duration: 0 } }}
                className="absolute inset-0 bg-[#E8E1D9] dark:bg-[#342D3E] rounded-t-2xl shadow-sm border-b border-black/5"
              />

              <motion.div
                animate={opening ? { opacity: 0, scale: 0.8 } : { opacity: 1, scale: 1 }}
                transition={{ duration: 0.1 }}
                className="absolute z-35 bg-card backdrop-blur-xs border border-border shadow-sm px-4 py-2.5 rounded-full flex items-center gap-2"
              >
                <span className="text-lg">🔒</span>
                <span className="text-xs font-black uppercase tracking-wider text-muted-foreground">
                  Sealed Letter
                </span>
              </motion.div>
            </div>

            {letter.userId?.name && <p className="text-xs text-muted-foreground">From {letter.userId.name}</p>}

            {/* Lock Details Info */}
            <div className={cn("relative space-y-4 max-w-sm w-full", opening && "invisible")}>
              {opening && (
                <button type="button" autoFocus onClick={() => setOpening(false)} className="visible absolute left-1/2 top-0 -translate-x-1/2 min-h-[44px] px-4 text-xs font-semibold text-muted-foreground underline cursor-pointer">
                  Skip
                </button>
              )}
              {letter.unlockType === "date" && letter.unlockDate && (
                <div className="p-4 bg-rose-50/50 dark:bg-rose-950/10 border border-rose-100 dark:border-rose-950/30 rounded-2xl">
                  <p className="text-xs text-primary font-semibold flex items-center justify-center gap-1.5">
                    <Calendar className="w-4 h-4" />
                    Locked until {format(new Date(letter.unlockDate), "MMMM d, yyyy")}
                  </p>
                </div>
              )}

              {letter.unlockType === "event" && letter.unlockEvent && (
                <div className="p-4 bg-rose-50/50 dark:bg-rose-950/10 border border-rose-100 dark:border-rose-950/30 rounded-2xl">
                  <p className="text-xs text-primary font-semibold flex items-center justify-center gap-1.5">
                    <Gift className="w-4 h-4" />
                    Unlock condition: {letter.unlockEvent}
                  </p>
                </div>
              )}

              {letter.unlockType === "event" &&
                (confirmEvent ? (
                  <div role="group" aria-label="Confirm opening" className="space-y-2">
                    <p className="text-sm text-foreground">Open it now? It can&apos;t be sealed again.</p>
                    <div className="flex justify-center gap-2">
                      <button type="button" autoFocus onClick={() => setConfirmEvent(false)}
                        className="min-h-[44px] px-4 text-xs font-semibold border border-border rounded-xl cursor-pointer">
                        Not yet
                      </button>
                      <button type="button" onClick={handleManualUnlock} disabled={unlockMutation.isPending}
                        className="min-h-[44px] min-w-28 px-4 text-xs font-bold bg-primary text-primary-foreground rounded-xl cursor-pointer disabled:opacity-60">
                        {unlockMutation.isPending ? "Opening…" : "Yes, open it"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => setConfirmEvent(true)}
                    className="min-h-[44px] px-6 text-xs font-bold bg-primary text-primary-foreground rounded-xl shadow-md cursor-pointer active:scale-[0.98]">
                    It happened, open it
                  </button>
                ))}

              {letter.unlockType === "manual" && (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground italic handwritten text-sm">
                    This letter requires manual unlock. Ready to break the seal?
                  </p>
                  <button
                    onClick={handleManualUnlock}
                    disabled={unlockMutation.isPending}
                    className="px-6 py-3 bg-gradient-to-r from-primary to-accent text-primary-foreground font-extrabold text-xs rounded-xl shadow-md hover:shadow-lg transition-all inline-flex items-center gap-1.5 cursor-pointer hover:scale-[1.02]"
                  >
                    <Sparkles className="w-4 h-4" />
                    {unlockMutation.isPending ? "Opening…" : "Open letter"}
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Opened Handwritten Letter View (If Unlocked) */
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: duration.normal, ease: ease.out }}
            className="space-y-6"
          >
            <div className="bg-[#FAF9F6] dark:bg-zinc-800 text-zinc-800 dark:text-zinc-50 border border-[#F0EFEA] dark:border-zinc-700/50 shadow-lg rounded-2xl p-8 sm:p-12 relative overflow-hidden">
              {/* Paper margin line decoration */}
              <div className="absolute left-0 top-0 bottom-0 w-[1px] bg-red-200/50 dark:bg-red-900/30 ml-8 sm:ml-12" />

              {/* Letter Header */}
              <div className="relative pl-6 sm:pl-10 space-y-2 mb-6 border-b border-zinc-200/50 dark:border-zinc-700/50 pb-4">
                <span className="text-xs text-muted-foreground uppercase tracking-widest font-semibold flex items-center gap-1">
                  <MailOpen className="w-4 h-4" />
                  Sealed {format(new Date(letter.createdAt), "MMMM d, yyyy")}
                </span>
                <h2
                  tabIndex={-1}
                  ref={(el) => {
                    if (!el || !justOpened.current) return;
                    justOpened.current = false;
                    el.focus({ preventScroll: true });
                  }}
                  className="text-xl sm:text-2xl font-black tracking-tight leading-snug"
                >{letter.title}</h2>
                <span className="text-xs text-muted-foreground handwritten text-base block mt-2">
                  Dear Partner,
                </span>
              </div>

              {/* Letter Content */}
              <div className="relative pl-6 sm:pl-10 leading-relaxed text-lg sm:text-xl font-normal text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap handwritten min-h-[25vh]">
                {letter.content}
              </div>

              {/* Letter Footer */}
              <div className="relative pl-6 sm:pl-10 mt-8 pt-4 border-t border-zinc-200/50 dark:border-zinc-700/50 text-right">
                {letter.userId?.name && (
                  <>
                    <p className="text-xs text-muted-foreground uppercase tracking-wider font-extrabold">Written with love by</p>
                    <p className="font-black text-sm text-foreground">{letter.userId.name}</p>
                  </>
                )}
              </div>
            </div>

            {/* Media attachments */}
            {((letter.photos && letter.photos.length > 0) || letter.voiceNote || letter.songLink) && (
              <div className="glass rounded-2xl p-6 space-y-5 border border-border/40">
                <h3 className="text-xs font-black uppercase tracking-wider text-muted-foreground flex items-center gap-1 border-b border-border/40 pb-2">
                  📎 Letter Attachments
                </h3>

                {/* Attached photos */}
                {letter.photos && letter.photos.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs font-black text-muted-foreground uppercase flex items-center gap-1">
                      <ImageIcon className="w-4 h-4" />
                      Photos
                    </span>
                    <div className="grid grid-cols-2 gap-4">
                      {letter.photos.map((url: string, idx: number) => (
                        <div
                          key={url}
                          className="aspect-video rounded-xl overflow-hidden border border-border/50 relative shadow-sm group"
                        >
                          <Media
                            url={url}
                            alt={`Attachment ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Attached voice note */}
                {letter.voiceNote && (
                  <div className="space-y-2">
                    <span className="text-xs font-black text-muted-foreground uppercase flex items-center gap-1">
                      <Mic className="w-4 h-4" />
                      Voice Note
                    </span>
                    <AudioPlayer url={letter.voiceNote} sender={letter.userId?.name} />
                  </div>
                )}

                {/* Attached Song link */}
                {letter.songLink && (
                  <div className="space-y-2">
                    <span className="text-xs font-black text-muted-foreground uppercase flex items-center gap-1">
                      <Music className="w-4 h-4" />
                      Soundtrack
                    </span>
                    <a
                      href={letter.songLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 p-3.5 bg-muted/40 border border-border rounded-xl hover:bg-muted text-xs font-semibold text-foreground transition-all"
                    >
                      <Music className="w-4 h-4 text-primary fill-primary" />
                      <span className="truncate flex-1 font-bold">{letter.songLink}</span>
                      <span className="text-xs text-primary uppercase font-black tracking-wider">
                        Listen
                      </span>
                    </a>
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}

        {/* Cozy Delete Confirm Dialog */}
        {showDeleteConfirm && (
          <Sheet title="Delete this letter?" onClose={() => setShowDeleteConfirm(false)}>
            <p className="text-sm text-muted-foreground">
              This action is permanent and cannot be undone. This letter will be lost forever.
            </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => {
                    playSound("tap");
                    setShowDeleteConfirm(false);
                  }}
                  className="px-4 py-2 text-xs font-semibold border border-border rounded-xl hover:bg-muted cursor-pointer min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    playSound("tap");
                    setShowDeleteConfirm(false);
                    deleteMutation.mutate();
                  }}
                  disabled={deleteMutation.isPending}
                  className="px-4 py-2 text-xs font-semibold bg-destructive text-destructive-foreground rounded-xl hover:bg-destructive/90 flex items-center gap-1 cursor-pointer min-h-[44px]"
                >
                  {deleteMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    "Delete"
                  )}
                </button>
              </div>
          </Sheet>
        )}
      </div>
    </>
  );
}
