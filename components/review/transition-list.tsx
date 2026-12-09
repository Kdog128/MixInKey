"use client";

import { TrackMarkMenu } from "@/components/graveyard/track-mark-menu";
import { TransitionBadge } from "@/components/mix-badges";
import { TrackLinkOuts } from "@/components/track-links";
import { markInput } from "@/lib/graveyard/client";
import { formatDuration } from "@/lib/perform/timing";
import { REACTIONS } from "@/lib/requests/model";
import type { ReviewTransition, SetReview, TransitionKind } from "@/lib/review/review";
import type { TrackLinks } from "@/lib/track-links";
import { cn } from "@/lib/utils";

const KIND: Record<TransitionKind, { label: string; className: string }> = {
  as_planned: { label: "As planned", className: "border-border text-muted-foreground" },
  reordered: { label: "Swapped in", className: "border-sky-400/40 bg-sky-400/10 text-sky-200" },
  off_plan: { label: "Off-plan", className: "border-amber-300/40 bg-amber-300/10 text-amber-200" },
  request: { label: "Request", className: "border-emerald-300/40 bg-emerald-300/10 text-emerald-200" },
};

/**
 * Every transition in the set as played, in order: when it happened, the
 * two tracks, the multi-factor mix badge, how it came about (as planned, a
 * swap or skip, off-plan, a guest request) with the planned mix it replaced,
 * the crowd's taps on the incoming track, its SoundCloud/Hypeddit pages
 * (from the gig's research, by Spotify id) and its never/always-play mark.
 */
export function TransitionList({ review, links = {} }: { review: SetReview; links?: Record<string, TrackLinks> }) {
  if (review.transitions.length === 0) {
    return <p className="text-sm text-muted-foreground">Only one track was played, so there are no transitions to look back on.</p>;
  }
  return (
    <ol className="flex flex-col divide-y divide-border/60" aria-label="Transitions">
      {review.transitions.map((transition) => (
        <TransitionRow key={transition.to} review={review} transition={transition} links={links} />
      ))}
    </ol>
  );
}

function TransitionRow({ review, transition, links }: { review: SetReview; transition: ReviewTransition; links: Record<string, TrackLinks> }) {
  const from = review.played[transition.from].track;
  const to = review.played[transition.to].track;
  const kind = KIND[transition.kind];
  const taps = review.played[transition.to].reactions;
  return (
    <li className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 py-3 first:pt-0 last:pb-0 md:grid-cols-[3.25rem_minmax(0,1fr)_auto] md:items-center" data-transition-kind={transition.kind}>
      <span className="font-mono text-xs tabular-nums text-muted-foreground md:row-span-1">{formatDuration(transition.offset)}</span>
      <div className="min-w-0">
        <p className="flex min-w-0 items-baseline gap-1.5 text-sm">
          <span className="truncate text-foreground/70">{from.name}</span>
          <span aria-hidden="true" className="flex-shrink-0 text-muted-foreground">→</span>
          <span className="sr-only">into</span>
          <span className="truncate font-medium text-foreground">{to.name}</span>
        </p>
        {transition.planned && (
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            Plan had {transition.planned.track.name}
            {transition.planned.badge ? ` · ${transition.planned.badge.label}` : ""}
          </p>
        )}
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-1.5 md:col-start-3 md:justify-end">
        <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-semibold", kind.className)}>{kind.label}</span>
        {transition.badge ? (
          <TransitionBadge from={from} to={to} variant="compact" />
        ) : (
          <span className="rounded-full border border-dashed border-border px-2 py-0.5 text-[11px] text-muted-foreground" title="A BPM or key is missing on one side">
            No badge
          </span>
        )}
        {transition.response > 0 || taps.ice > 0 ? (
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-foreground/80" aria-label={REACTIONS.map((r) => `${r.label} ${taps[r.kind]}`).join(", ")}>
            {REACTIONS.filter((r) => taps[r.kind] > 0).map((r) => (
              <span key={r.kind} aria-hidden="true">
                {r.emoji}
                {taps[r.kind]}
              </span>
            ))}
          </span>
        ) : null}
        <TrackLinkOuts links={links[to.spotify_id] ?? {}} title={to.name} />
        <TrackMarkMenu track={markInput(to)} context="review" className="-my-1" />
      </div>
    </li>
  );
}
