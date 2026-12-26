"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { Heart, MapPin, Play } from "lucide-react";
import { format } from "date-fns";
import { land, takeOff } from "@/lib/photoFlight";
import { cn, isVideoUrl, sized } from "@/lib/utils";

interface MemoryCardProps {
  memory: {
    _id: string;
    title: string;
    photos: string[];
    videos: string[];
    location?: string;
    date: string | Date;
    favorite: boolean;
  };
  onFavoriteToggle?: (id: string, e: React.MouseEvent) => void;
}

export function MemoryCard({ memory, onFavoriteToggle }: MemoryCardProps) {
  const card = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => land(memory._id, frame.current, card.current), [memory._id]);

  const formattedDate = format(new Date(memory.date), "MMMM d, yyyy");

  // The first picture, else the first video (older ones are saved among the photos).
  const media = [...(memory.photos ?? []), ...(memory.videos ?? [])];
  const isVideoOf = (url: string) => !!memory.videos?.includes(url) || isVideoUrl(url);
  const mediaUrl = media.find((url) => !isVideoOf(url)) ?? media[0] ?? "";
  const isVideo = !!mediaUrl && isVideoOf(mediaUrl);

  const isFavorite = memory.favorite;
  // Pops when this person favourites it, not when an existing favourite loads.
  const [tapped, setTapped] = useState(false);

  return (
    <div ref={card} className="relative flex w-full min-w-0 flex-col rounded-sm border border-border bg-card p-3 shadow-sm">
      <Link href={`/scrapbook/${memory._id}`} onClick={() => takeOff(memory._id, frame.current)} className="block flex-1">
        {/* Media window: a fixed ratio, so a slow photo never moves the grid. */}
        <div ref={frame} className="relative mb-3 aspect-[4/3] overflow-hidden rounded-sm bg-muted">
          {mediaUrl ? (
            isVideo ? (
              <div className="w-full h-full relative">
                <video src={`${mediaUrl}#t=0.1`} preload="metadata" className="w-full h-full object-cover" muted playsInline />
                <div className="absolute inset-0 bg-black/20 flex items-center justify-center">
                  <div className="w-10 h-10 rounded-full bg-card flex items-center justify-center shadow-sm">
                    <Play aria-label="Video" className="w-5 h-5 text-foreground" />
                  </div>
                </div>
              </div>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img decoding="async" src={sized(mediaUrl, 640)} alt={memory.title} className="w-full h-full object-cover" loading="lazy" />
            )
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground gap-1">
              <span aria-hidden="true" className="text-4xl">🌸</span>
              <span className="text-xs">No photo</span>
            </div>
          )}

          {/* Location Badge */}
          {memory.location && (
            <div className="absolute bottom-2 left-2 bg-black/60 text-white text-xs px-2 py-0.5 rounded-full flex items-center gap-1">
              <MapPin aria-hidden="true" className="w-4 h-4" />
              <span className="truncate max-w-[160px]">{memory.location}</span>
            </div>
          )}
        </div>

        {/* Written Area */}
        <div className="px-1">
          <h3 className="truncate text-base font-semibold text-foreground">{memory.title}</h3>
          <p className="text-sm text-muted-foreground">{formattedDate}</p>
        </div>
      </Link>

      {/* Favorite Heart Trigger */}
      {onFavoriteToggle && (
        <button
          aria-label={`Favourite ${memory.title}`}
          aria-pressed={isFavorite}
          onClick={(e) => {
            setTapped(true);
            onFavoriteToggle(memory._id, e);
          }}
          className={cn(
            "absolute top-4 right-4 flex h-[44px] w-[44px] items-center justify-center rounded-full bg-card shadow-sm",
            isFavorite ? "text-primary" : "text-muted-foreground hover:text-primary"
          )}
        >
          <Heart aria-hidden="true" className={cn("w-5 h-5", isFavorite && "fill-current", isFavorite && tapped && "done-pop")} />
        </button>
      )}
    </div>
  );
}
