"use client";

/**
 * Why a recommendation engine pick (`lib/recs/`) was suggested: its one-line
 * reason, a badge for where it came from, and its source tracklist and Beatport
 * links. Shared by What's Next (`compatibility-card.tsx`) and the Set Planner's
 * Recommended Next (`setlist-recommended-next.tsx`).
 */
import { ExternalLink } from "lucide-react";
import type { NextTrackPick, NextTrackSource } from "@/lib/recs/next-track";

const SOURCE_BADGES: Record<NextTrackSource, string> = {
  sets: "Played in sets",
  beatport_chart: "Beatport chart",
  own_playlists: "Your playlists",
  playlists: "Playlists",
  lastfm_track: "Last.fm",
  lastfm_artist: "Last.fm",
  cache: "Your cache",
  agent: "AI pick",
};

const LINK_CLASS =
  "inline-flex items-center gap-1 rounded-sm text-[10px] font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

/** Every field is optional: cached responses from before the engine had sources lack them. */
export function NextTrackEvidence({ reason, source, links }: Partial<Pick<NextTrackPick, "reason" | "source" | "links">>) {
  const badge = source && SOURCE_BADGES[source];
  return (
    <>
      {reason && (
        <p className="mt-0.5 truncate text-[11px] leading-snug text-muted-foreground/80" title={reason}>
          {reason}
        </p>
      )}
      {(badge || links?.tracklist || links?.beatport) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          {badge && (
            <span className="inline-flex items-center rounded-md border border-[#a855f7]/30 bg-[#a855f7]/10 px-1.5 py-px text-[10px] font-semibold leading-tight text-[#c084fc]">
              {badge}
            </span>
          )}
          {links?.tracklist && (
            <a href={links.tracklist} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
              Tracklist
              <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          )}
          {links?.beatport && (
            <a href={links.beatport} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
              Beatport
              <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </>
  );
}
