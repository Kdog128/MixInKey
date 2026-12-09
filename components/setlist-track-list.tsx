"use client";

import { useEffect, useState } from "react";
import {
  DragDropContext,
  Droppable,
  Draggable,
  type DraggableProvided,
  type DraggableStateSnapshot,
  type DragUpdate,
  type DropResult,
} from "@hello-pangea/dnd";
import { GripVertical, Trash2, Heart, Music, Loader2 } from "lucide-react";
import { ReactionButtons } from "@/components/dig/reaction-buttons";
import { TrackMarkMenu } from "@/components/graveyard/track-mark-menu";
import type { PlannerFeedback } from "@/components/use-planner-feedback";
import type { SetlistTrack } from "@/lib/setlist";
import { CamelotBadge, TransitionBadge } from "@/components/mix-badges";
import { KeyShiftChip, KeyShiftNote } from "@/components/key-shift";
import { TapTempo } from "@/components/tap-tempo";
import { TrackLinkOuts } from "@/components/track-links";
import { useWaveformReveal, WaveformPeek } from "@/components/waveform-peek";
import { parseMusicalKeyString, type KeyCompatibility } from "@/lib/camelot";
import { moveItem } from "@/lib/dig/view";
import { transitionKeyShift } from "@/lib/key-shift";
import { keyCompatBetween } from "@/lib/mix-badges";
import { markInput } from "@/lib/graveyard/client";
import { hydrateFavoritesFromServer, isFavorite, toggleFavorite } from "@/lib/favorites";
import { COHESIVE_INNER_CARD_CLASS, artworkBackdrop, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const SETLIST_TRACK_GRID_CLASS =
  "sm:grid sm:grid-cols-[1rem_3rem_1.5rem_minmax(0,1fr)_2.5rem_2.75rem_7.5rem_4.75rem_2rem_2rem] sm:items-center sm:gap-x-2 sm:px-3";

export function SetlistTrackListHeader() {
  return (
    <div
      className={cn(
        "hidden pt-2.5 pb-0 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground",
        SETLIST_TRACK_GRID_CLASS
      )}
    >
      <span aria-hidden="true" />
      <span aria-hidden="true" />
      <span className="text-center">#</span>
      <span>Track</span>
      <span className="text-right tabular-nums">BPM</span>
      <span className="text-center">Key</span>
      <div className="flex justify-end min-w-0">
        <span>Mix</span>
      </div>
      <span className="text-center">Vibe</span>
      <span aria-hidden="true" />
      <span aria-hidden="true" />
    </div>
  );
}

interface SetlistTrackListProps {
  tracks: SetlistTrack[];
  audioAnalyzingIds?: Set<string>;
  onReorder: (fromIndex: number, toIndex: number) => void;
  onRemove: (spotifyId: string) => void;
  /** The order the set would have if the dragged row were dropped now (null when no row is dragged), so the Energy Arc can follow live. */
  onDragPreview?: (order: SetlistTrack[] | null) => void;
  /** 🔥/🧊 per track (`usePlannerFeedback`). */
  feedback?: PlannerFeedback;
  /** Rows to point out (a pacing alert's "Show me"), by index, inclusive. */
  highlight?: { from: number; to: number } | null;
}

function feedbackHints(feedback: PlannerFeedback, track: SetlistTrack) {
  if (feedback.gig && feedback.inPool(track)) {
    const gig = feedback.gig.name || "the gig";
    return { fire: `Keep it in ${gig}'s pool + find more like this`, ice: `Out of ${gig}'s pool + find less like this; it stays in this set` };
  }
  return { fire: "More like this (saved on this device)", ice: "Less like this (saved on this device)" };
}

const SET_REACTIONS = ["fire", "ice"] as const;

function displayCamelotLabel(track: SetlistTrack): string | null {
  if (track.camelot_label) return track.camelot_label;
  const parsed = track.musical_key ? parseMusicalKeyString(track.musical_key) : null;
  return parsed?.label ?? null;
}

function TrackRowsBox({ children }: { children: React.ReactNode }) {
  return (
    <div className={cn(COHESIVE_INNER_CARD_CLASS, "mt-1.5")} style={cohesiveSurfaceStyle()}>
      {children}
    </div>
  );
}

interface SetlistTrackRowProps {
  track: SetlistTrack;
  index: number;
  trackCount: number;
  dragProvided: DraggableProvided;
  snapshot: DraggableStateSnapshot;
  favoriteIds: Set<string>;
  onFavoriteToggle: (track: SetlistTrack) => void;
  onRemove: (spotifyId: string) => void;
  nextTrack: SetlistTrack | null;
  keyCompat: KeyCompatibility | null;
  keyShift: ReturnType<typeof transitionKeyShift>;
  nextBpm: number | null;
  camelotLabel: string | null;
  audioAnalyzing?: boolean;
  feedback?: PlannerFeedback;
  highlighted?: boolean;
}

function SetlistTrackRow({
  track,
  index,
  trackCount,
  dragProvided,
  snapshot,
  favoriteIds,
  onFavoriteToggle,
  onRemove,
  nextTrack,
  keyCompat,
  keyShift,
  nextBpm,
  camelotLabel,
  audioAnalyzing = false,
  feedback,
  highlighted = false,
}: SetlistTrackRowProps) {
  const { style: dragStyle, ...draggableProps } = dragProvided.draggableProps;
  const isDraggingVisual = snapshot.isDragging || snapshot.isClone;
  const backdrop = artworkBackdrop(track.image, { blur: 0, opacity: 0.18, scrim: true });
  const waveform = useWaveformReveal();

  return (
    <div
      ref={dragProvided.innerRef}
      {...draggableProps}
      style={dragStyle}
      data-set-index={index}
      className={cn("scroll-mt-24", index < trackCount - 1 && "mb-2.5")}
    >
      <div
        className={cn(
          COHESIVE_INNER_CARD_CLASS,
          "relative h-full w-full px-3 py-4 min-w-0",
          "flex flex-wrap items-center gap-2 sm:gap-0",
          SETLIST_TRACK_GRID_CLASS,
          backdrop.className,
          isDraggingVisual && "shadow-lg ring-1 ring-white/10",
          highlighted && "ring-2 ring-[#c084fc]/70 shadow-[0_0_24px_rgba(168,85,247,0.35)]"
        )}
        style={{ ...cohesiveSurfaceStyle(), ...backdrop.style }}
        {...waveform.bind}
      >
        <WaveformPeek
          source={track.spotify_id ? { id: track.spotify_id, title: track.name, artist: track.artist, preview_url: null, duration_ms: track.duration_ms } : null}
          shown={waveform.shown && !isDraggingVisual}
          className="absolute inset-x-3 bottom-1 h-2.5"
        />
        <button
          type="button"
          {...dragProvided.dragHandleProps}
          aria-label={`Reorder ${track.name}`}
          className="flex-shrink-0 text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="size-4" />
        </button>

        {track.image ? (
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

        <span className="flex-shrink-0 w-5 sm:w-6 text-sm font-mono text-muted-foreground text-center">
          {track.position}
        </span>

        <div className="min-w-0 overflow-hidden sm:col-auto flex-1 sm:flex-none">
          <p
            className="text-base font-semibold truncate text-foreground"
            title={track.name}
          >
            {track.name}
          </p>
          <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
            <span className="truncate" title={track.artist}>
              {track.artist}
            </span>
            <TrackLinkOuts links={feedback?.links.get(track.spotify_id) ?? {}} title={track.name} className="-my-0.5" />
          </p>
          {audioAnalyzing && (
            <p className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
              <Loader2 className="size-3 shrink-0 animate-spin" />
              Analyzing audio…
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 mt-1 sm:hidden">
            <span className="text-xs font-mono text-muted-foreground">
              <TapTempo bpm={track.bpm} title={track.name}>
                {track.bpm != null ? track.bpm : "—"}
              </TapTempo>{" "}
              BPM
            </span>
            {camelotLabel && (
              <CamelotBadge label={camelotLabel} compat={keyCompat} />
            )}
            {nextTrack ? <TransitionBadge from={track} to={nextTrack} variant="compact" /> : null}
          </div>
        </div>

        <span className="hidden sm:block text-right text-sm font-mono text-muted-foreground tabular-nums">
          <TapTempo bpm={track.bpm} title={track.name}>
            {track.bpm != null ? track.bpm : "—"}
          </TapTempo>
        </span>

        <div className="hidden sm:flex justify-center">
            {camelotLabel ? (
              <CamelotBadge label={camelotLabel} compat={keyCompat} />
            ) : (
              <span className="text-sm text-muted-foreground">—</span>
            )}
        </div>

        <div className="hidden sm:flex flex-col items-end gap-0.5 min-w-0">
          {nextTrack ? <TransitionBadge from={track} to={nextTrack} variant="compact" /> : null}
          {keyShift && (
            <KeyShiftChip from={keyShift.from} shift={keyShift.shift} bpm={nextBpm} />
          )}
        </div>

        {/* Phones: 🔥/🧊, favourite and remove share a second line, so the title gets the first. */}
        <span aria-hidden="true" className="order-last basis-full sm:hidden" />
        {feedback && (
          <ReactionButtons
            track={{ title: track.name, reaction: feedback.reactionOf(track) }}
            busy={feedback.busyId === track.spotify_id}
            onReact={(reaction) => void feedback.react(track, reaction === "fire" || reaction === "ice" ? reaction : null)}
            reactions={SET_REACTIONS}
            hints={feedbackHints(feedback, track)}
            className="order-last -ml-1 sm:order-none sm:ml-0 sm:justify-center"
          />
        )}

        <button
          type="button"
          onClick={() => onFavoriteToggle(track)}
          aria-label={
            favoriteIds.has(track.spotify_id) ? "Remove from favorites" : "Save to favorites"
          }
          aria-pressed={favoriteIds.has(track.spotify_id)}
          className={cn(
            "order-last ml-auto flex-shrink-0 size-8 rounded-full flex items-center justify-center transition-colors sm:order-none sm:ml-0",
            favoriteIds.has(track.spotify_id)
              ? "text-rose-400 hover:text-rose-300 hover:bg-rose-400/10"
              : "text-muted-foreground hover:text-rose-400 hover:bg-rose-400/10"
          )}
        >
          <Heart
            className={cn("size-4", favoriteIds.has(track.spotify_id) && "fill-current")}
          />
        </button>

        <TrackMarkMenu track={markInput(track)} context="set" className="order-last sm:order-none" />

        <button
          type="button"
          onClick={() => onRemove(track.spotify_id)}
          aria-label={`Remove ${track.name}`}
          className="order-last flex-shrink-0 size-8 rounded-full sm:order-none flex items-center justify-center text-muted-foreground hover:text-red-400 hover:bg-red-400/10 transition-colors"
        >
          <Trash2 className="size-4" />
        </button>

        {keyShift && (
          <KeyShiftNote from={keyShift.from} shift={keyShift.shift} className="basis-full pl-6 sm:hidden" />
        )}
      </div>
    </div>
  );
}

function getTrackRowContext(tracks: SetlistTrack[], index: number) {
  const track = tracks[index];
  const nextTrack = tracks[index + 1] ?? null;
  return {
    track,
    nextTrack,
    keyCompat: nextTrack ? keyCompatBetween(track, nextTrack) : null,
    keyShift: nextTrack ? transitionKeyShift(track, nextTrack) : null,
    nextBpm: nextTrack?.bpm ?? null,
    camelotLabel: displayCamelotLabel(track),
  };
}

export function SetlistTrackList({
  tracks,
  audioAnalyzingIds,
  onReorder,
  onRemove,
  onDragPreview,
  feedback,
  highlight = null,
}: SetlistTrackListProps) {
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    void hydrateFavoritesFromServer().then(() => {
      if (cancelled) return;
      setFavoriteIds(
        new Set(tracks.filter((t) => isFavorite(t.spotify_id)).map((t) => t.spotify_id))
      );
    });
    return () => {
      cancelled = true;
    };
  }, [tracks]);

  function handleDragUpdate(update: DragUpdate) {
    const to = update.destination?.index ?? update.source.index;
    onDragPreview?.(moveItem(tracks, update.source.index, to));
  }

  function handleDragEnd(result: DropResult) {
    onDragPreview?.(null);
    if (!result.destination) return;
    onReorder(result.source.index, result.destination.index);
  }

  function handleFavoriteToggle(track: SetlistTrack) {
    const { favorited } = toggleFavorite({
      name: track.name,
      artist: track.artist,
      spotify_id: track.spotify_id,
      bpm: track.bpm,
      key: track.musical_key,
      image: track.image ?? null,
    });
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      if (favorited) next.add(track.spotify_id);
      else next.delete(track.spotify_id);
      return next;
    });
  }

  if (tracks.length === 0) {
    return (
      <>
        <SetlistTrackListHeader />
        <TrackRowsBox>
          <div className="px-4 py-10 text-center">
            <p className="text-sm text-muted-foreground">
              No tracks yet — search above to build your set.
            </p>
          </div>
        </TrackRowsBox>
      </>
    );
  }

  return (
    <>
      <SetlistTrackListHeader />
      <TrackRowsBox>
        <DragDropContext onDragUpdate={handleDragUpdate} onDragEnd={handleDragEnd}>
          <Droppable
            droppableId="setlist"
            getContainerForClone={() => document.body}
            renderClone={(provided, snapshot, rubric) => {
              const context = getTrackRowContext(tracks, rubric.source.index);

              return (
                <SetlistTrackRow
                  {...context}
                  index={rubric.source.index}
                  trackCount={tracks.length}
                  dragProvided={provided}
                  snapshot={snapshot}
                  favoriteIds={favoriteIds}
                  onFavoriteToggle={handleFavoriteToggle}
                  onRemove={onRemove}
                  audioAnalyzing={audioAnalyzingIds?.has(context.track.spotify_id) ?? false}
                  feedback={feedback}
                />
              );
            }}
          >
            {(provided) => (
              <div
                ref={provided.innerRef}
                {...provided.droppableProps}
                className="flex flex-col p-3 sm:p-4"
              >
                {tracks.map((track, index) => {
                  const context = getTrackRowContext(tracks, index);

                  return (
                    <Draggable
                      key={track.spotify_id}
                      draggableId={track.spotify_id}
                      index={index}
                    >
                      {(dragProvided, snapshot) => (
                        <SetlistTrackRow
                          {...context}
                          index={index}
                          trackCount={tracks.length}
                          dragProvided={dragProvided}
                          snapshot={snapshot}
                          favoriteIds={favoriteIds}
                          onFavoriteToggle={handleFavoriteToggle}
                          onRemove={onRemove}
                          audioAnalyzing={audioAnalyzingIds?.has(track.spotify_id) ?? false}
                          feedback={feedback}
                          highlighted={highlight != null && index >= highlight.from && index <= highlight.to}
                        />
                      )}
                    </Draggable>
                  );
                })}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>
      </TrackRowsBox>
    </>
  );
}
