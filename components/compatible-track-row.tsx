"use client";

import type { ReactNode } from "react";
import { Music } from "lucide-react";
import { CamelotBadge, TransitionBadge } from "@/components/mix-badges";
import { TapTempo } from "@/components/tap-tempo";
import { useWaveformReveal, WaveformPeek } from "@/components/waveform-peek";
import { keyCompatBetween, type MixBadgeTrack } from "@/lib/mix-badges";
import { COHESIVE_INNER_CARD_CLASS, artworkBackdrop, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export interface CompatibleTrackDisplay {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number | null;
  camelot: string;
}

export const COMPATIBLE_TRACK_ROW_GRID_CLASS =
  "sm:grid sm:grid-cols-[3rem_minmax(0,1fr)_2.5rem_2.75rem_7.5rem_auto] sm:items-center sm:gap-x-2";

/** A suggested track after `from` (What's Next, Recommendations), with its mix badge from `from` into it. */
export function CompatibleTrackRow({
  track,
  from,
  detail,
  actions,
  className,
}: {
  track: CompatibleTrackDisplay;
  from: MixBadgeTrack;
  /** Full-width line under the row, aligned with the title, e.g. why the track was suggested. */
  detail?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const compat = keyCompatBetween(from, track);
  const badge = <TransitionBadge from={from} to={track} variant="compact" />;
  const backdrop = artworkBackdrop(track.image);
  const waveform = useWaveformReveal();

  return (
    <div
      className={cn(
        COHESIVE_INNER_CARD_CLASS,
        "relative px-3 py-4 min-w-0 flex items-center gap-2 sm:gap-0",
        detail != null && "flex-wrap",
        COMPATIBLE_TRACK_ROW_GRID_CLASS,
        backdrop.className,
        className
      )}
      style={{ ...cohesiveSurfaceStyle(), ...backdrop.style }}
      {...waveform.bind}
    >
      <WaveformPeek
        source={track.spotify_id ? { id: track.spotify_id, title: track.name, artist: track.artist, preview_url: null } : null}
        shown={waveform.shown}
        className="absolute inset-x-3 bottom-1 h-2.5"
      />
      {track.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={track.image}
          alt=""
          className="size-12 rounded-md object-cover flex-shrink-0 ring-1 ring-white/10"
        />
      ) : (
        <div className="size-12 rounded-md bg-muted flex items-center justify-center flex-shrink-0 ring-1 ring-white/10">
          <Music className="size-5 text-muted-foreground" />
        </div>
      )}

      <div className="min-w-0 overflow-hidden flex-1 sm:flex-none">
        <p className="text-base font-semibold truncate text-foreground" title={track.name}>
          {track.name}
        </p>
        <p className="text-sm text-muted-foreground truncate" title={track.artist}>
          {track.artist}
        </p>
        <div className="flex flex-wrap items-center gap-2 mt-1 sm:hidden">
          <span className="text-xs font-mono text-muted-foreground">
            <TapTempo bpm={track.bpm} title={track.name}>
              {track.bpm != null ? track.bpm : "—"}
            </TapTempo>{" "}
            BPM
          </span>
          {track.camelot ? <CamelotBadge label={track.camelot} compat={compat} /> : null}
          {badge}
        </div>
      </div>

      <span className="hidden sm:block text-right text-sm font-mono text-muted-foreground tabular-nums">
        <TapTempo bpm={track.bpm} title={track.name}>
          {track.bpm != null ? track.bpm : "—"}
        </TapTempo>
      </span>

      <div className="hidden sm:flex justify-center">
        {track.camelot ? (
          <CamelotBadge label={track.camelot} compat={compat} />
        ) : (
          <span className="text-sm text-muted-foreground">—</span>
        )}
      </div>

      <div className="hidden sm:flex justify-end min-w-0">{badge}</div>

      {actions ? (
        <div className="ml-auto sm:ml-0 flex items-center justify-end gap-1.5 flex-shrink-0">
          {actions}
        </div>
      ) : null}

      {detail != null && <div className="basis-full min-w-0 pl-14 sm:col-[2/-1] sm:pl-0">{detail}</div>}
    </div>
  );
}
