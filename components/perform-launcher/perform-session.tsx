"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Music, Pencil } from "lucide-react";
import { LiveSyncPanel } from "@/components/perform/live-sync-panel";
import { TapTempo } from "@/components/tap-tempo";
import { useControllerSync } from "@/lib/midi/use-controller-sync";
import { formatSetDuration, type SetlistTrack } from "@/lib/setlist";
import {
  COHESIVE_INNER_CARD_CLASS,
  PAGE_SECTION_CARD_CLASS,
  SECONDARY_BUTTON_CLASS,
  cohesiveCardStyle,
  cohesiveSurfaceStyle,
} from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export interface PerformSet {
  title: string;
  /** Where the set comes from, e.g. "Gig · Blue Light Friday". */
  source: string;
  tracks: SetlistTrack[];
  /** The working set can be edited in the Set Planner. */
  editable: boolean;
}

/**
 * One set at the decks: the phases 10–18 track's Live sync panel (rendered
 * as-is) following it, and the running order with now playing and up next
 * marked. The launcher remounts this per set, so a new set starts a fresh
 * sync session.
 */
export function PerformSession({ set }: { set: PerformSet }) {
  const { tracks } = set;
  const liveSet = useMemo(
    () => ({ length: tracks.length, durationAt: (position: number) => tracks[position]?.duration_ms || null }),
    [tracks]
  );
  const controller = useControllerSync(liveSet);

  return (
    <>
      <section className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-5")} style={cohesiveCardStyle()} aria-labelledby="perform-set-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-muted-foreground">{set.source}</p>
            <h2 id="perform-set-title" className="gradient-flow-text truncate text-lg font-bold tracking-tight">
              {set.title}
            </h2>
            <p className="text-xs text-muted-foreground">
              {tracks.length} {tracks.length === 1 ? "track" : "tracks"} · about {formatSetDuration(tracks.length)}
            </p>
          </div>
          {set.editable && (
            <Link href="/setlist" className={cn(SECONDARY_BUTTON_CLASS, "py-1.5 text-xs")} style={cohesiveSurfaceStyle()}>
              <Pencil className="size-3.5" />
              Edit in the Set Planner
            </Link>
          )}
        </div>
        <div className="border-t border-border/50 pt-5">
          <LiveSyncPanel controller={controller} tracks={tracks} />
        </div>
      </section>

      <section className={cn(PAGE_SECTION_CARD_CLASS, "p-0 md:p-0")} style={cohesiveCardStyle()} aria-labelledby="running-order-title">
        <h2 id="running-order-title" className="border-b border-border/50 px-5 pt-5 pb-3 text-sm font-semibold tracking-wide text-foreground md:px-6">
          Running order
        </h2>
        <ol className="flex flex-col gap-1.5 p-3 sm:p-4">
          {tracks.map((track, position) => (
            <RunningOrderRow
              key={`${track.spotify_id}-${position}`}
              track={track}
              position={position}
              mark={position === controller.now ? "Playing" : position === controller.next ? "Next" : null}
            />
          ))}
        </ol>
      </section>
    </>
  );
}

function RunningOrderRow({ track, position, mark }: { track: SetlistTrack; position: number; mark: string | null }) {
  const live = mark === "Playing";
  return (
    <li
      className={cn(
        COHESIVE_INNER_CARD_CLASS,
        "flex min-w-0 items-center gap-3 px-3 py-2",
        live && "border-[#a855f7]/60 shadow-[0_0_18px_rgba(168,85,247,0.25)]"
      )}
      style={cohesiveSurfaceStyle()}
      aria-current={live ? "true" : undefined}
    >
      <span className="w-5 flex-shrink-0 text-right font-mono text-xs text-muted-foreground">{position + 1}</span>
      {track.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote cover art, same as the Set Planner rows
        <img src={track.image} alt="" className="size-9 flex-shrink-0 rounded-md object-cover" />
      ) : (
        <span className="flex size-9 flex-shrink-0 items-center justify-center rounded-md bg-zinc-900">
          <Music className="size-4 text-muted-foreground" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{track.name}</span>
        <span className="block truncate text-xs text-muted-foreground">{track.artist}</span>
      </span>
      {mark && (
        <span
          className={cn(
            "hidden flex-shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider sm:inline",
            live ? "border-[#a855f7]/50 bg-[#a855f7]/15 text-[#c084fc]" : "border-border text-muted-foreground"
          )}
        >
          {mark}
        </span>
      )}
      <span className="w-14 flex-shrink-0 text-right font-mono text-xs text-foreground/90">
        <TapTempo bpm={track.bpm} title={track.name}>
          {track.bpm != null ? `${Math.round(track.bpm)} BPM` : "—"}
        </TapTempo>
      </span>
      <span className="w-8 flex-shrink-0 text-center font-mono text-xs font-semibold text-foreground">{track.camelot_label ?? "—"}</span>
    </li>
  );
}
