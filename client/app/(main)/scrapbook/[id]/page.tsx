"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Tag, Image as ImageIcon, Heart, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { format } from "date-fns";
import { LoadError } from "@/components/ui/States";
import api from "@/lib/api";
import { land, takeOff } from "@/lib/photoFlight";
import { Media } from "@/components/ui/Media";
import { cn, isVideoUrl } from "@/lib/utils";
import type { Memory } from "@/types";

export default function MemoryDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(0);

  const queryClient = useQueryClient();
  const { data: memory, isLoading, error, isLoadingError, refetch } = useQuery({
    queryKey: ["memory", id],
    queryFn: async () => {
      const res = await api.get(`/memories/${id}`);
      return res.data.data;
    },
    enabled: !!id,
    // The grid already has it: the photo's frame is there from the first paint.
    placeholderData: () =>
      queryClient.getQueriesData<Memory[]>({ queryKey: ["memories"] }).flatMap(([, list]) => list ?? []).find((m) => m._id === id),
  });

  // Runs when the frame appears; the cleanup records where it was as the page is left.
  const frame = useRef<HTMLDivElement>(null);
  const shown = !!memory;
  useLayoutEffect(() => {
    const el = frame.current;
    land(id, el);
    return () => takeOff(id, el);
  }, [id, shown]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
        <p className="mt-4 text-sm text-muted-foreground font-medium">Loading memory...</p>
      </div>
    );
  }

  const missing = (error as { response?: { status?: number } } | null)?.response?.status === 404;
  if (isLoadingError && !missing) {
    return <LoadError message="We couldn't load this memory." onRetry={() => refetch()} />;
  }

  if (missing || !memory) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] text-center space-y-4">
        <span aria-hidden="true" className="text-5xl">💔</span>
        <h1 className="type-section">This memory is no longer available</h1>
        <button onClick={() => router.push("/scrapbook")} className="btn-primary">
          Back to Scrapbook
        </button>
      </div>
    );
  }

  const formattedDate = format(new Date(memory.date), "MMMM d, yyyy");

  // Videos saved before they had their own list are still among the photos.
  const media: string[] = [...(memory.photos ?? []), ...(memory.videos ?? [])];
  const isVideo = (url: string) => !!memory.videos?.includes(url) || isVideoUrl(url);
  const current = media[selectedPhotoIndex] ?? media[0];

  const nextPhoto = () => {
    if (media.length > 0) setSelectedPhotoIndex((prev) => (prev + 1) % media.length);
  };

  const prevPhoto = () => {
    if (media.length > 0) setSelectedPhotoIndex((prev) => (prev - 1 + media.length) % media.length);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      {/* Header Navigation */}
      <div className="flex items-center gap-3">
        <Link href="/scrapbook" aria-label="Back to Scrapbook" className="btn-secondary h-[44px] w-[44px] shrink-0 px-0!">
          <ArrowLeft aria-hidden="true" className="w-5 h-5" />
        </Link>
        <h1 className="type-section min-w-0 break-words">{memory.title}</h1>
      </div>

      {/* Main Content Area */}
      <div className="card-room rounded-2xl">
        {media.length > 0 ? (
          <div className="p-3 pb-0">
            {/* 4:3 like the card, reserved before the photo arrives. */}
            <div ref={frame} className="relative z-10 mx-auto aspect-[4/3] w-full max-w-[calc(70dvh*4/3)] overflow-hidden rounded-lg bg-muted">
              <Media url={current} video={isVideo(current)} alt={memory.title} className="w-full h-full object-contain" />
              {memory.favorite && (
                <span role="img" aria-label="Favourite" className="absolute top-3 right-3 rounded-full bg-card p-2 text-primary shadow-sm">
                  <Heart aria-hidden="true" className="w-5 h-5 fill-current" />
                </span>
              )}
              {media.length > 1 && (
                <>
                  <button onClick={prevPhoto} aria-label="Previous photo"
                    className="absolute left-2 top-1/2 flex h-[44px] w-[44px] -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white">
                    <ChevronLeft aria-hidden="true" className="w-5 h-5" />
                  </button>
                  <button onClick={nextPhoto} aria-label="Next photo"
                    className="absolute right-2 top-1/2 flex h-[44px] w-[44px] -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white">
                    <ChevronRight aria-hidden="true" className="w-5 h-5" />
                  </button>
                  <span className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-white">
                    {selectedPhotoIndex + 1} / {media.length}
                  </span>
                </>
              )}
            </div>

            {media.length > 1 && (
              <div className="flex overflow-x-auto gap-2 py-3 hide-scrollbar">
                {media.map((url, index) => (
                  <button
                    key={index}
                    onClick={() => setSelectedPhotoIndex(index)}
                    aria-label={`${isVideo(url) ? "Video" : "Photo"} ${index + 1}`}
                    aria-current={selectedPhotoIndex === index}
                    className={cn("h-[56px] w-[56px] shrink-0 overflow-hidden rounded-lg border-2", selectedPhotoIndex === index ? "border-primary" : "border-transparent")}
                  >
                    {isVideo(url) ? (
                      <video src={`${url}#t=0.1`} preload="metadata" muted playsInline className="w-full h-full object-cover" />
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={url} alt="" className="w-full h-full object-cover" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="m-3 flex aspect-[21/9] flex-col items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <ImageIcon aria-hidden="true" className="w-10 h-10 mb-2" />
            <p className="text-sm font-medium">No photos or videos for this memory</p>
          </div>
        )}

        {/* Memory Details */}
        <div className="p-4 sm:p-5 space-y-4">
          
          <p className="text-sm text-muted-foreground">
            {[formattedDate, memory.location, memory.mood && `Mood: ${memory.mood}`].filter(Boolean).join(" · ")}
          </p>

          {/* Story Text */}
          {memory.story ? (
            <p className="handwritten whitespace-pre-wrap text-lg leading-[30px] text-foreground">{memory.story}</p>
          ) : (
            <p className="text-base text-muted-foreground">No story was written for this memory.</p>
          )}

          {/* Tags */}
          {memory.tags && memory.tags.length > 0 && (
            <div className="pt-6 border-t border-border/50 flex flex-wrap gap-2">
              <div className="flex items-center gap-1.5 text-muted-foreground mr-2">
                <Tag className="w-4 h-4" />
                <span className="text-xs font-medium uppercase tracking-wider">Tags</span>
              </div>
              {memory.tags.map((tag: string, i: number) => (
                <span key={i} className="px-2.5 py-1 text-xs font-medium bg-primary/10 text-primary rounded-full border border-primary/20">
                  #{tag}
                </span>
              ))}
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
