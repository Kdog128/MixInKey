"use client";

import type { DraggableProvidedDragHandleProps } from "@hello-pangea/dnd";
import { GripVertical, Loader2, Lock, LockOpen, Pause, Play, Plus, VolumeX } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { AudioFeatureChips } from "@/components/audio-feature-chips";
import { Confidence, SourceLinks } from "@/components/dig/confidence";
import { canPreview, usePreviewProgress, usePreviewState } from "@/components/dig/preview-player";
import { ReactionButtons } from "@/components/dig/reaction-buttons";
import { TrackMarkMenu } from "@/components/graveyard/track-mark-menu";
import { CamelotBadge } from "@/components/mix-badges";
import { TapTempo } from "@/components/tap-tempo";
import { TrackLinkOuts } from "@/components/track-links";
import { useWaveformReveal, WaveformPeek } from "@/components/waveform-peek";
import type { BenchTrack, DigTrack, PoolTrack, Reaction } from "@/lib/dig/model";
import { markInput } from "@/lib/graveyard/client";
import { trackLinks } from "@/lib/track-links";
import { WILDCARD_LABEL } from "@/lib/dig/view";
import type { WaveformSource } from "@/lib/waveform";
import { COHESIVE_INNER_CARD_CLASS, artworkBackdrop, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const ICON_BUTTON_CLASS =
  "flex size-11 flex-shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 @2xl:size-8";

/** Artwork that plays the 30-second preview; the play badge is always visible (no hover-only affordance). */
function PlayArtwork({ track }: { track: DigTrack }) {
  const { playing, loading, current, toggle } = usePreviewState(track);
  const playable = canPreview(track);
  const Icon = loading ? Loader2 : playing ? Pause : playable ? Play : VolumeX;
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={!playable}
      aria-label={!playable ? "No preview available" : playing ? "Pause preview" : "Play 30-second preview"}
      className={cn(
        "group/play relative size-12 flex-shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/60 disabled:cursor-default",
        current && "ring-2 ring-[#3b82f6]/70"
      )}
    >
      <Artwork src={track.artwork_url} className="size-12" />
      <span
        aria-hidden="true"
        className={cn(
          "absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border border-black/40 shadow-md transition-colors",
          playable ? "bg-white text-zinc-900 group-hover/play:bg-[#d8b4fe]" : "bg-zinc-800 text-zinc-500"
        )}
      >
        <Icon className={cn("size-3", loading && "animate-spin", Icon === Play && "translate-x-px fill-current")} />
      </span>
    </button>
  );
}

/** "✨ wildcard": Dig's pool and bench, and What's Next's wildcard pick. */
export function WildcardBadge() {
  return (
    <span
      title={WILDCARD_LABEL}
      className="inline-flex h-5 flex-shrink-0 items-center gap-1 rounded-full border border-violet-400/40 bg-violet-500/15 px-2 text-[10px] font-semibold text-violet-200"
    >
      <span aria-hidden="true">✨</span> wildcard
      <span className="sr-only">: {WILDCARD_LABEL}</span>
    </span>
  );
}

const bpmText = (bpm: number | null) => (bpm != null ? `${Math.round(bpm)}` : "—");

interface RowProps {
  index: number;
  dragHandle?: DraggableProvidedDragHandleProps | null;
  highlight?: boolean;
  busy?: boolean;
  dragging?: boolean;
}

/** The parts both rows share: play artwork, title + mix + wildcard + SoundCloud/Hypeddit, artist + reason, then confidence, features, year/genre, sources. */
function TrackBody({ track, why, aside, children }: { track: DigTrack; why: string | null; aside?: React.ReactNode; children?: React.ReactNode }) {
  const details = [track.year, track.genres[0]].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0 flex-1">
      <p className="flex min-w-0 items-center gap-2">
        <span className="truncate text-sm font-semibold text-foreground" title={track.title}>
          {track.title}
        </span>
        {track.mix && !track.title.toLowerCase().includes(track.mix.toLowerCase()) && (
          <span className="hidden min-w-0 truncate text-xs font-medium text-[#93c5fd] @md:inline">{track.mix}</span>
        )}
        {track.is_wildcard && <WildcardBadge />}
        <TrackLinkOuts links={trackLinks(track.sources)} title={track.title} />
        {aside}
      </p>
      <p className="truncate text-xs text-muted-foreground" title={why ?? undefined}>
        <span className="text-foreground/80">{track.artist}</span>
        {why && <> · {why}</>}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        {children}
        <Confidence track={track} className="-ml-1.5" />
        <AudioFeatureChips energy={track.energy} danceability={track.danceability} />
        {details && <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">{details}</span>}
        <SourceLinks track={track} />
      </div>
    </div>
  );
}

/**
 * BPM + Camelot, inline on narrow rows and as columns on wide ones; the BPM
 * opens tap tempo. `className` on the inline one: a row that switches to the
 * columns when wide hides it there (bench rows keep it at every width).
 */
function TempoKey({ track, wide, className }: { track: DigTrack; wide?: boolean; className?: string }) {
  return wide ? (
    <>
      <span className="w-14 text-right font-mono text-sm tabular-nums text-foreground">
        <TapTempo bpm={track.bpm} title={track.title}>
          {bpmText(track.bpm)}
        </TapTempo>
        <span className="ml-1 text-[10px] text-muted-foreground">BPM</span>
      </span>
      <span className="flex w-11 justify-center">{track.camelot ? <CamelotBadge label={track.camelot} /> : <span className="text-muted-foreground">—</span>}</span>
    </>
  ) : (
    <span className={cn("flex items-center gap-2", className)}>
      <span className="font-mono text-xs tabular-nums text-foreground">
        <TapTempo bpm={track.bpm} title={track.title}>
          {bpmText(track.bpm)}
        </TapTempo>{" "}
        <span className="text-[10px] text-muted-foreground">BPM</span>
      </span>
      {track.camelot && <CamelotBadge label={track.camelot} />}
    </span>
  );
}

/** The row's surface with its cover, blurred, behind it (the shared card artwork treatment). */
function rowSurface(track: DigTrack) {
  const backdrop = artworkBackdrop(track.artwork_url, { opacity: 0.14 });
  return { backdrop: backdrop.className, style: { ...cohesiveSurfaceStyle(), ...backdrop.style } };
}

function rowClass({ highlight, dragging, locked }: { highlight?: boolean; dragging?: boolean; locked?: boolean }) {
  return cn(
    COHESIVE_INNER_CARD_CLASS,
    "@container relative px-2.5 py-2.5 transition-[box-shadow,border-color] duration-300 @2xl:px-3",
    locked && "border-[#a855f7]/50",
    highlight && "border-emerald-400/70 shadow-[0_0_0_2px_rgba(52,211,153,0.35),0_0_24px_rgba(52,211,153,0.2)]",
    dragging && "shadow-2xl ring-1 ring-white/15"
  );
}

const waveformSource = (track: DigTrack): WaveformSource | null =>
  canPreview(track)
    ? { id: track.spotify_id ?? track.id, title: track.title, artist: track.artist, preview_url: track.preview_url, isrc: track.isrc, duration_ms: track.duration_ms }
    : null;

const WAVEFORM_CLASS = "absolute inset-x-3 bottom-[3px] h-2.5";

function PlayingWaveform({ track }: { track: DigTrack }) {
  return <WaveformPeek source={waveformSource(track)} shown progress={usePreviewProgress()} className={WAVEFORM_CLASS} />;
}

/** The preview's waveform along the row's bottom edge: on hover/focus/tap, and while it plays (with its progress). */
function RowWaveform({ track, shown }: { track: DigTrack; shown: boolean }) {
  const { current } = usePreviewState(track);
  return current ? <PlayingWaveform track={track} /> : <WaveformPeek source={waveformSource(track)} shown={shown} className={WAVEFORM_CLASS} />;
}

/**
 * A pool track (Krate §3.5.1): drag handle, number and lock, play artwork,
 * the text block, BPM + Camelot, the never/always-play menu and the four
 * reactions. Wide rows (the desktop pool) put everything on one line; narrow
 * ones (phones) move the handle, lock and reactions to a bottom bar within
 * thumb reach and the list menu to the title line.
 */
export function PoolTrackRow({
  track,
  index,
  dragHandle,
  highlight,
  busy = false,
  dragging,
  onReact,
  onLock,
}: RowProps & { track: PoolTrack; onReact: (reaction: Reaction | null) => void; onLock: (locked: boolean) => void }) {
  const surface = rowSurface(track);
  const waveform = useWaveformReveal();
  return (
    <div className={cn(rowClass({ highlight, dragging, locked: track.locked }), surface.backdrop)} style={surface.style} data-track-id={track.id} {...waveform.bind}>
      <RowWaveform track={track} shown={waveform.shown} />
      <div
        className={cn(
          "grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 [grid-template-areas:'art_body_body'_'ctl_ctl_react']",
          "@2xl:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto] @2xl:[grid-template-areas:'ctl_art_body_tempo_react']"
        )}
      >
        <div className="-mr-3 flex items-center gap-0.5 border-t border-border/50 pt-2 pr-3 [grid-area:ctl] @2xl:mr-0 @2xl:border-0 @2xl:pt-0 @2xl:pr-0">
          <span
            {...dragHandle}
            aria-label={`Drag to reorder ${track.title}`}
            className={cn(ICON_BUTTON_CLASS, "cursor-grab active:cursor-grabbing")}
          >
            <GripVertical className="size-4" />
          </span>
          <span className="w-7 text-center font-mono text-xs text-muted-foreground tabular-nums @2xl:w-6">{String(index + 1).padStart(2, "0")}</span>
          <button
            type="button"
            onClick={() => onLock(!track.locked)}
            disabled={busy}
            aria-pressed={track.locked}
            aria-label={track.locked ? `Unlock ${track.title}` : `Lock ${track.title}`}
            className={cn(ICON_BUTTON_CLASS, track.locked && "text-[#c084fc] hover:text-[#d8b4fe]")}
          >
            {track.locked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
          </button>
          <TrackMarkMenu track={markInput(track)} context="pool" className={cn(ICON_BUTTON_CLASS, "hidden rounded-xl @2xl:flex")} />
        </div>
        <div className="[grid-area:art]">
          <PlayArtwork track={track} />
        </div>
        <div className="flex min-w-0 [grid-area:body]">
          <TrackBody
            track={track}
            why={track.reason}
            aside={<TrackMarkMenu track={markInput(track)} context="pool" className="-my-2 -mr-1.5 ml-auto size-11 @2xl:hidden" />}
          >
            <TempoKey track={track} className="@2xl:hidden" />
          </TrackBody>
        </div>
        <div className="hidden items-center gap-2 [grid-area:tempo] @2xl:flex">
          <TempoKey track={track} wide />
        </div>
        <ReactionButtons
          track={track}
          busy={busy}
          onReact={onReact}
          className="justify-end border-t border-border/50 pt-2 [grid-area:react] @2xl:border-0 @2xl:pt-0"
        />
      </div>
    </div>
  );
}

/** A bench track: drag into the pool or "+ Pool"; its rank reason replaces the research reason when there is one. */
export function BenchTrackRow({
  track,
  index,
  dragHandle,
  busy = false,
  dragging,
  onPromote,
}: RowProps & { track: BenchTrack; onPromote: () => void }) {
  const surface = rowSurface(track);
  const waveform = useWaveformReveal();
  return (
    <div className={cn(rowClass({ dragging }), surface.backdrop)} style={surface.style} data-track-id={track.id} {...waveform.bind}>
      <RowWaveform track={track} shown={waveform.shown} />
      <div className="flex items-start gap-2.5">
        {dragHandle !== undefined && (
          <span
            {...dragHandle}
            aria-label={`Drag ${track.title} into the pool`}
            className="-ml-1 mt-2.5 hidden cursor-grab text-muted-foreground hover:text-foreground active:cursor-grabbing lg:block"
          >
            <GripVertical className="size-4" />
          </span>
        )}
        <PlayArtwork track={track} />
        <TrackBody track={track} why={track.rank_reason ?? track.reason}>
          <TempoKey track={track} />
        </TrackBody>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground">#{index + 1} on the bench</span>
        <TrackMarkMenu track={markInput(track)} context="bench" className="ml-auto size-11 rounded-lg sm:size-8" />
        <button
          type="button"
          onClick={onPromote}
          disabled={busy}
          aria-label={`Add ${track.title} to the pool`}
          className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-[#a855f7]/40 bg-[#a855f7]/15 px-3 text-xs font-semibold text-[#c084fc] transition-colors hover:border-[#a855f7]/60 hover:bg-[#a855f7]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50 disabled:opacity-40 sm:h-8"
        >
          <Plus className="size-3.5" />
          Pool
        </button>
      </div>
    </div>
  );
}
