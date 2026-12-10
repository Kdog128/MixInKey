import { Music } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Cover art with a music-note placeholder when there's none. A plain <img>:
 * covers come from Spotify, Deezer and the mock SVG route, and next/image
 * would need every host allow-listed for no gain at these sizes.
 */
export function Artwork({ src, className }: { src: string | null | undefined; className?: string }) {
  if (!src) {
    return (
      <span className={cn("flex flex-shrink-0 items-center justify-center rounded-md bg-muted ring-1 ring-white/10", className)} aria-hidden="true">
        <Music className="size-1/2 max-h-5 max-w-5 text-muted-foreground" />
      </span>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" className={cn("flex-shrink-0 rounded-md object-cover ring-1 ring-white/10", className)} />;
}
