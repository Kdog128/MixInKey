"use client";

import { useEffect, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { orderForVenue } from "@/lib/venues/brief";
import type { VenueProfile } from "@/lib/venues/model";
import { COHESIVE_INNER_CARD_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

interface Pick {
  spotify_id: string;
  name: string;
  artist: string;
  bpm: number | null;
  camelot: string;
  reason: string;
}

/**
 * Recommendations with the venue as context: the recs engine
 * (`/api/recommendations/next-track`) seeded with the track that landed best
 * here, then `orderForVenue` (iced tracks out, the room's peak tempo first).
 */
export function VenueFitTracks({ profile }: { profile: VenueProfile }) {
  const seed = profile.best_tracks.find((t) => t.spotify_id && t.bpm != null && t.camelot);
  const [picks, setPicks] = useState<Pick[] | null>(null);
  /** The engine's own reason when it has no picks (e.g. nothing cleared its style bar). */
  const [empty, setEmpty] = useState<string | null>(null);

  useEffect(() => {
    if (!seed) return;
    let cancelled = false;
    fetch("/api/recommendations/next-track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        exclude_spotify_ids: profile.best_tracks.flatMap((t) => (t.spotify_id ? [t.spotify_id] : [])),
        track2: { spotify_id: seed.spotify_id, camelot: seed.camelot, bpm: seed.bpm, name: seed.title, artist: seed.artist },
      }),
    })
      .then((res) => (res.ok ? res.json() : { tracks: [] }))
      .then((data: { tracks?: Pick[]; empty?: { message: string } | null }) => {
        if (cancelled) return;
        // What's Next's empty reasons can point at its re-roll button, which this card doesn't have.
        setEmpty(data.empty?.message.replace(/\s*Roll the dice[^.]*\.\s*$/, "") ?? null);
        setPicks(orderForVenue(data.tracks ?? [], profile).slice(0, 5));
      })
      .catch(() => !cancelled && setPicks([]));
    return () => {
      cancelled = true;
    };
  }, [seed, profile]);

  return (
    <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()} aria-labelledby="venue-fit-title">
      <div className="flex items-start gap-2.5">
        <Sparkles className="mt-0.5 size-5 flex-shrink-0 text-[#a855f7]" />
        <div className="min-w-0">
          <h2 id="venue-fit-title" className="text-sm font-semibold tracking-wide text-foreground">
            Tracks that fit this room
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {seed
              ? `What mixes out of ${seed.title}, the track that landed best here. Iced tracks are left out, and the room's peak tempo comes first.`
              : "Once a track lands here in a reviewed gig, recommendations start from it."}
          </p>
        </div>
      </div>
      {seed && picks == null && <Loader2 className="mx-auto my-2 size-5 animate-spin text-muted-foreground" aria-label="Loading recommendations" />}
      {picks?.length === 0 && (
        <p className="text-sm text-muted-foreground" role="status">
          {empty ?? "No recommendations right now."}
        </p>
      )}
      {picks && picks.length > 0 && (
        <ul className="flex flex-col gap-2">
          {picks.map((p) => (
            <li key={p.spotify_id} className={cn(COHESIVE_INNER_CARD_CLASS, "flex items-center gap-3 px-3 py-2.5")} style={cohesiveSurfaceStyle()}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{p.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {p.artist} · {p.reason}
                </p>
              </div>
              <span className="flex-shrink-0 font-mono text-xs text-muted-foreground">
                {p.bpm ?? "—"} · {p.camelot}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
