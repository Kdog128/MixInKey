"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Loader2, Music, Waypoints } from "lucide-react";
import { AddToSetButton } from "@/components/plan/add-to-set-button";
import { TransitionBadge } from "@/components/mix-badges";
import type { BenchTrack, PoolTrack } from "@/lib/dig/model";
import { fetchRecsCandidates, fitFromDig, fitFromRecs, rowFromFit, seedFromRow } from "@/lib/plan/client";
import type { FitCandidate } from "@/lib/plan/fits";
import { BRIDGE_SOURCE_LABELS, bridgeCandidates, roughTransitions } from "@/lib/plan/gap-fill";
import type { Recommendation } from "@/lib/recs-client";
import type { SetlistTrack } from "@/lib/setlist";
import { COHESIVE_INNER_CARD_CLASS, EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, artworkBackdrop, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

/**
 * Gap filling in the Set Planner: every rough transition (a Hard Transition
 * badge or clashing keys, `lib/plan/gap-fill.ts`) with tracks that would
 * bridge it — the linked gig's pool and bench first, then the recommendation
 * engine's picks for both sides (through `lib/recs-client.ts`) — each shown
 * with where it slots and the two badges it makes. One click inserts it.
 *
 * A pacing fix can pin a `request` on top: a slot inside a long run, with the
 * kind of track that would break it (a breather, a tempo or key change —
 * `PacingAlert.contrast`); the same sources are searched for tracks of that
 * kind that slot in smoothly.
 */
export interface GapRequest {
  /** Insert before this track. */
  index: number;
  label: string;
  accept: (track: FitCandidate) => boolean;
}

export function GapFill({
  tracks,
  pool,
  bench,
  request,
  onInsert,
}: {
  tracks: readonly SetlistTrack[];
  pool: readonly PoolTrack[];
  bench: readonly BenchTrack[];
  request: GapRequest | null;
  onInsert: (row: SetlistTrack, index: number) => void;
}) {
  const gaps = useMemo(() => roughTransitions(tracks), [tracks]);
  const [open, setOpen] = useState<number | null>(null);
  const openIndex = open ?? (request ? null : gaps[0]?.index) ?? null;
  const pinned = request && request.index > 0 && request.index < tracks.length ? request : null;

  if (gaps.length === 0 && !pinned) return null;
  return (
    <section id="gap-fill" aria-labelledby="gap-fill-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex scroll-mt-6 flex-col gap-3")} style={cohesiveCardStyle()}>
      <div>
        <h3 id="gap-fill-title" className="flex items-center gap-2 text-sm font-semibold tracking-wide text-foreground">
          <Waypoints className="size-4 text-[#a855f7]" />
          Fill the gaps
          <span className="font-mono text-xs font-normal text-muted-foreground">{gaps.length}</span>
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">Rough mixes in this set, and tracks that would bridge them: the gig&apos;s pool and bench first, then the recs engine.</p>
      </div>
      <ul className="flex flex-col gap-2">
        {pinned && (
          <GapRow
            key={`request-${pinned.index}-${pinned.label}`}
            fromIndex={pinned.index - 1}
            title={pinned.label}
            accept={pinned.accept}
            tracks={tracks}
            pool={pool}
            bench={bench}
            expanded
            onInsert={onInsert}
          />
        )}
        {gaps.map((gap) => (
          <GapRow
            key={`${gap.index}-${tracks[gap.index].spotify_id}-${tracks[gap.index + 1].spotify_id}`}
            fromIndex={gap.index}
            tracks={tracks}
            pool={pool}
            bench={bench}
            expanded={gap.index === openIndex}
            onToggle={() => setOpen(gap.index === openIndex ? -1 : gap.index)}
            onInsert={onInsert}
          />
        ))}
      </ul>
    </section>
  );
}

function GapRow({
  fromIndex,
  title,
  accept,
  tracks,
  pool,
  bench,
  expanded,
  onToggle,
  onInsert,
}: {
  /** The gap sits between this track and the next. */
  fromIndex: number;
  title?: string;
  accept?: (track: FitCandidate) => boolean;
  tracks: readonly SetlistTrack[];
  pool: readonly PoolTrack[];
  bench: readonly BenchTrack[];
  expanded: boolean;
  onToggle?: () => void;
  onInsert: (row: SetlistTrack, index: number) => void;
}) {
  const from = tracks[fromIndex];
  const to = tracks[fromIndex + 1];
  const [recs, setRecs] = useState<Recommendation[] | null>(null);

  useEffect(() => {
    if (!expanded || recs) return;
    const controller = new AbortController();
    const exclude = tracks.map((t) => t.spotify_id);
    void fetchRecsCandidates([seedFromRow(from), seedFromRow(to)], exclude, 6, controller.signal).then((picks) => {
      if (!controller.signal.aborted) setRecs(picks);
    });
    return () => controller.abort();
  }, [expanded, recs, from, to, tracks]);

  const candidates = useMemo(() => {
    const local = [...pool.map((t) => ({ track: fitFromDig(t, "pool"), source: "pool" as const })), ...bench.map((t) => ({ track: fitFromDig(t, "bench"), source: "bench" as const }))];
    const engine = (recs ?? []).map((pick) => ({ track: fitFromRecs(pick), source: "recs" as const }));
    const all = [...local, ...engine].filter((c) => !accept || accept(c.track));
    return bridgeCandidates<FitCandidate>(from, to, all, { exclude: tracks.map((t) => t.spotify_id), limit: 5 });
  }, [pool, bench, recs, from, to, tracks, accept]);

  const panelId = `gap-${fromIndex}${title ? "-request" : ""}`;
  return (
    <li className={cn(COHESIVE_INNER_CARD_CLASS, "overflow-hidden")} style={cohesiveSurfaceStyle()}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2.5 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a855f7]/50"
      >
        <span className="text-xs font-semibold tabular-nums text-foreground">
          #{fromIndex + 1} → #{fromIndex + 2}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{title ?? `${from.name} into ${to.name}`}</span>
        <TransitionBadge from={from} to={to} variant="compact" />
        <ChevronDown className={cn("size-4 flex-shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
      </button>
      {expanded && (
        <div id={panelId} className="flex flex-col gap-2 border-t border-border/60 px-3 pb-3 pt-2.5">
          <p className={EYEBROW_CLASS}>Slots in between #{fromIndex + 1} and #{fromIndex + 2}</p>
          {candidates.length === 0 && recs == null && (
            <p className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Looking in the pool, the bench and the recs engine…
            </p>
          )}
          {candidates.length === 0 && recs != null && (
            <p className="py-2 text-xs text-muted-foreground">
              {title ? "Nothing in the pool, the bench or the recs engine slots in here smoothly yet." : "Nothing bridges this one yet. Try a key shift (RMX this set, below) or an echo-out."}
            </p>
          )}
          <ul className="flex flex-col gap-1.5" aria-label={`Bridges for #${fromIndex + 1} → #${fromIndex + 2}`}>
            {candidates.map(({ track, source, into, out }) => {
              const backdrop = artworkBackdrop(track.artwork_url);
              return (
                <li key={track.spotify_id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-border/70 px-2.5 py-2", backdrop.className)} style={backdrop.style}>
                  {track.artwork_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={track.artwork_url} alt="" className="size-10 flex-shrink-0 rounded-md object-cover ring-1 ring-white/10" />
                  ) : (
                    <span className="flex size-10 flex-shrink-0 items-center justify-center rounded-md bg-muted ring-1 ring-white/10">
                      <Music className="size-4 text-muted-foreground" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">{track.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {track.artist} · {track.bpm} BPM · {track.camelot} · {BRIDGE_SOURCE_LABELS[source]}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5" aria-label={`Makes ${into.label}, then ${out.label}`}>
                    <TransitionBadge from={from} to={track} variant="compact" />
                    <span aria-hidden="true" className="text-xs text-muted-foreground">→</span>
                    <TransitionBadge from={track} to={to} variant="compact" />
                  </span>
                  <AddToSetButton track={track} label="Insert" onAdd={() => onInsert(rowFromFit(track), fromIndex + 1)} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </li>
  );
}
