"use client";

/**
 * Why a recommendation engine pick (`lib/recs/`) was suggested: its one-line
 * reason, "✨ wildcard" on the list's wildcard, "New this week" for a release
 * from the last 7 days, "In your library" when the DJ owns it, badges for the two strongest
 * sources that found it (all of them on hover), and its source tracklist and
 * Beatport links. Shared by What's Next
 * and Bridge Tracks (`compatibility-card.tsx`) and the Set Planner's
 * Recommended Next (`setlist-recommended-next.tsx`).
 */
import { Check, ExternalLink } from "lucide-react";
import { WildcardBadge } from "@/components/dig/dig-track-row";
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
  label_graph: "Label & remixers",
  new_releases: "New releases",
};

const LINK_CLASS =
  "inline-flex items-center gap-1 rounded-sm text-[10px] font-medium text-muted-foreground underline-offset-2 transition-colors hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50";

/** Every field is optional: cached responses from before the engine had sources lack them. */
export function NextTrackEvidence({
  reason,
  source,
  sources,
  links,
  inLibrary = false,
  wildcard = false,
  newThisWeek = false,
}: Partial<Pick<NextTrackPick, "reason" | "source" | "sources" | "links">> & {
  /** Released in the last 7 days: a "New this week" chip. */
  newThisWeek?: boolean;
  /** The list's wildcard (`lib/recs/variety.ts`): Dig's "✨ wildcard" chip. */
  wildcard?: boolean;
  /** The DJ owns it (matched to the browser's library scan): an "In your library" chip before the source badges. */
  inLibrary?: boolean;
}) {
  const all = [...new Set((sources ?? (source ? [source] : [])).map((s) => SOURCE_BADGES[s]).filter(Boolean))];
  const badges = all.slice(0, 2);
  return (
    <>
      {reason && (
        <p className="mt-0.5 truncate text-[11px] leading-snug text-muted-foreground/80" title={reason}>
          {reason}
        </p>
      )}
      {(wildcard || newThisWeek || inLibrary || badges.length > 0 || links?.tracklist || links?.beatport) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          {(wildcard || newThisWeek || inLibrary || badges.length > 0) && (
            <span className="inline-flex flex-wrap gap-1" title={all.length > badges.length ? `Found by ${all.join(", ")}` : undefined}>
              {wildcard && <WildcardBadge />}
              {newThisWeek && (
                <span className="inline-flex items-center rounded-md border border-sky-400/30 bg-sky-500/10 px-1.5 py-px text-[10px] font-semibold leading-tight text-sky-300">
                  New this week
                </span>
              )}
              {inLibrary && (
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/10 px-1.5 py-px text-[10px] font-semibold leading-tight text-emerald-300">
                  <Check className="size-2.5" strokeWidth={3} aria-hidden="true" />
                  In your library
                </span>
              )}
              {badges.map((badge) => (
                <span
                  key={badge}
                  className="inline-flex items-center rounded-md border border-[#a855f7]/30 bg-[#a855f7]/10 px-1.5 py-px text-[10px] font-semibold leading-tight text-[#c084fc]"
                >
                  {badge}
                </span>
              ))}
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
