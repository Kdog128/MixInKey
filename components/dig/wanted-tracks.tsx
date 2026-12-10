"use client";

import { X } from "lucide-react";
import type { KeyboardEvent } from "react";
import { Artwork } from "@/components/artwork";
import { TrackSearch, type TrackResult } from "@/components/track-search";
import { cancelsBriefSubmit, type WantedTrack } from "@/lib/dig/brief";
import { COHESIVE_INNER_CARD_CLASS, NEUTRAL_SURFACE_STYLE } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export const MAX_WANTED = 15;

export interface WantedPick extends WantedTrack {
  image: string | null;
}

export const toWanted = (track: TrackResult): WantedPick => ({
  spotify_id: track.spotify_id === null ? null : track.id,
  title: track.name,
  artist: track.artist,
  image: track.image,
});

/**
 * "Tracks I already want": the app's track search adds them, each shows as a
 * removable row. Research puts them first and keeps them in the pool.
 */
export function WantedTracks({ tracks, onChange }: { tracks: WantedPick[]; onChange: (tracks: WantedPick[]) => void }) {
  const full = tracks.length >= MAX_WANTED;
  const key = (track: WantedPick) => track.spotify_id ?? `${track.artist}|${track.title}`;
  // The search sits inside the brief's <form>: Enter picks a track there, and must not submit the brief (that starts paid research).
  const keepEnterFromBrief = (e: KeyboardEvent) => {
    if (cancelsBriefSubmit({ key: e.key, isComposing: e.nativeEvent.isComposing, inTextField: e.target instanceof HTMLInputElement })) e.preventDefault();
  };

  return (
    <div className="flex flex-col gap-2">
      {full ? (
        <p className="text-xs text-muted-foreground">That&apos;s {MAX_WANTED}, the most a brief takes.</p>
      ) : (
        <div onKeyDown={keepEnterFromBrief}>
          <TrackSearch
            label="Tracks I already want"
            accentColor="purple"
            compact
            selectedTrack={null}
            onSelect={(track) => {
              const pick = toWanted(track);
              if (!tracks.some((t) => key(t) === key(pick))) onChange([...tracks, pick]);
            }}
            onClear={() => undefined}
            placeholder="Search for a track you want in the pool…"
          />
        </div>
      )}
      {tracks.length > 0 && (
        <ul aria-label="Tracks I already want" className="flex flex-col gap-1.5">
          {tracks.map((track) => (
            <li
              key={key(track)}
              className={cn(COHESIVE_INNER_CARD_CLASS, "flex items-center gap-3 px-2.5 py-2")}
              style={NEUTRAL_SURFACE_STYLE}
            >
              <Artwork src={track.image} className="size-8" />
              <span className="min-w-0 flex-1 truncate text-sm">
                <span className="font-semibold text-foreground">{track.title}</span>
                <span className="text-muted-foreground"> · {track.artist}</span>
              </span>
              <button
                type="button"
                onClick={() => onChange(tracks.filter((t) => key(t) !== key(track)))}
                aria-label={`Remove ${track.title}`}
                className="flex size-8 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50"
              >
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
