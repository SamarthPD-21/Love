import { isVideoUrl } from "@/lib/utils";

/** An uploaded attachment: a picture, or a video with controls that never starts by itself. */
export function Media({ url, alt, className, video = isVideoUrl(url) }: { url: string; alt: string; className?: string; video?: boolean }) {
  return video ? (
    <video key={url} src={url} controls preload="metadata" playsInline aria-label={alt} className={className} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img decoding="async" src={url} alt={alt} className={className} />
  );
}
