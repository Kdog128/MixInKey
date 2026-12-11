"use client";

import { useEffect, useMemo, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Loader2, Sparkles, X } from "lucide-react";
import { CompatibleTrackRow } from "@/components/compatible-track-row";
import { fetchGigDig } from "@/lib/dig/client";
import { TONE_COLORS } from "@/lib/arc-colors";
import type { MixBadgeTrack } from "@/lib/mix-badges";
import { rankOffPlan } from "@/lib/perform/off-plan";
import { toPerformTrack, type PerformTrack } from "@/lib/perform/state";
import { fetchRecsCandidates, fitFromDig, fitFromRecs, rowFromFit, seedFromRow } from "@/lib/plan/client";
import { FIT_SOURCE_LABELS, type FitCandidate } from "@/lib/plan/fits";
import { useSetFeedback } from "@/lib/set-feedback";
import { ACCENT_BUTTON_CLASS, COHESIVE_CARD_CLASS, EYEBROW_CLASS, cohesiveCardStyle, cohesiveSurfaceStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

export interface OffPlanContrast {
  /** "a breather", "a tempo change", "a key change". */
  label: string;
  /** Why: the fatigue alert's title, e.g. "19 min at peak". */
  reason: string;
  filter: (track: MixBadgeTrack) => boolean;
}

interface Candidates {
  key: string;
  tracks: FitCandidate[];
  note: string | null;
}

/** The gig's pool and bench (when the set has a gig) and the recs engine's picks after `playing`. */
async function loadCandidates(gigId: string | null, playing: PerformTrack, exclude: string[]): Promise<Omit<Candidates, "key">> {
  const [dig, recs] = await Promise.all([
    gigId ? fetchGigDig(gigId).catch(() => null) : Promise.resolve(null),
    fetchRecsCandidates([seedFromRow(playing)], exclude, 8),
  ]);
  const view = dig?.dig ?? null;
  const tracks = [
    ...(view?.bench ?? []).map((t) => fitFromDig(t, "bench")),
    ...(view?.pool ?? []).map((t) => fitFromDig(t, "pool")),
    ...recs.map(fitFromRecs),
  ];
  const note = !gigId ? "No gig linked to this set, so picks come from the recs engine only." : !view ? "The gig’s pool couldn’t load, so picks come from the recs engine only." : null;
  return { tracks, note };
}

/**
 * Off-plan: the best-compatible tracks for right now (`lib/perform/off-plan.ts`
 * — Phase 3's fit ranking from now playing, with the way back into the plan),
 * from the gig's bench and pool and the recs engine (`POST
 * /api/plan/candidates`, through `lib/recs-client.ts`). "Play next" puts one in
 * as up next. A live fatigue chip can open it narrowed to a contrast ("a
 * breather").
 */
export function OffPlanDialog({
  open,
  onOpenChange,
  playing,
  plannedNext,
  order,
  gigId,
  contrast,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  playing: PerformTrack | null;
  plannedNext: PerformTrack | null;
  order: readonly PerformTrack[];
  gigId: string | null;
  contrast: OffPlanContrast | null;
  onPick: (track: PerformTrack) => void;
}) {
  const feedback = useSetFeedback();
  const [candidates, setCandidates] = useState<Candidates | null>(null);
  // Keyed on the ids, not the array: a re-render with the same running order mustn't cancel a load in flight.
  const excludeKey = order.map((t) => t.spotify_id).join(",");
  const exclude = useMemo(() => (excludeKey ? excludeKey.split(",") : []), [excludeKey]);
  const key = playing ? `${playing.key}:${gigId}` : null;

  useEffect(() => {
    if (!open || !playing || !key || candidates?.key === key) return;
    let cancelled = false;
    void loadCandidates(gigId, playing, exclude).then((loaded) => !cancelled && setCandidates({ key, ...loaded }));
    return () => {
      cancelled = true;
    };
  }, [open, playing, key, gigId, exclude, candidates?.key]);

  const ready = candidates && candidates.key === key ? candidates : null;
  const fireArtists = useMemo(() => order.filter((t) => feedback[t.spotify_id] === "fire").map((t) => t.artist), [order, feedback]);
  const picks = playing && ready ? rankOffPlan(playing, plannedNext, ready.tracks, { exclude, feedback, fireArtists, filter: contrast?.filter }) : [];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[150] bg-black/70 backdrop-blur-sm" />
        <Dialog.Popup
          className={cn(
            COHESIVE_CARD_CLASS,
            "fixed left-1/2 top-1/2 z-[160] flex max-h-[calc(100dvh-2rem)] w-[min(46rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto bg-popover p-5 shadow-2xl outline-none sm:p-6"
          )}
          style={cohesiveCardStyle()}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Dialog.Title className="flex items-center gap-2 text-lg font-semibold text-foreground">
                <Sparkles className="size-5 text-[#a855f7]" />
                {contrast ? `Off-plan: ${contrast.label}` : "Off-plan: best for right now"}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted-foreground">
                {playing ? (
                  <>
                    After <span className="text-foreground/90">{playing.name}</span>
                    {contrast ? ` (${contrast.reason})` : ""} · Perfect Match first · from {gigId ? "the gig’s bench and pool and " : ""}the recs engine
                  </>
                ) : (
                  "Start the set first: off-plan picks match what’s playing."
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label="Close off-plan" className="rounded-lg p-1.5 text-muted-foreground hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a855f7]/50">
              <X className="size-5" />
            </Dialog.Close>
          </div>

          {playing && !ready && (
            <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Looking through the pool, the bench and the recs engine…
            </p>
          )}
          {ready && picks.length === 0 && (
            <p className="py-6 text-sm text-muted-foreground">
              {contrast ? `Nothing that mixes from here is ${contrast.label}.` : "Nothing mixes well from this track right now."} Stay on the plan.
            </p>
          )}
          {picks.length > 0 && playing && (
            <ul className="flex flex-col gap-2" aria-label="Off-plan picks">
              {picks.map(({ track, rejoin }) => (
                <li key={track.spotify_id}>
                  <CompatibleTrackRow
                    from={playing}
                    track={{ spotify_id: track.spotify_id, name: track.title, artist: track.artist, image: track.artwork_url, bpm: track.bpm, camelot: String(track.camelot ?? "") }}
                    actions={
                      <Dialog.Close
                        onClick={() => onPick(toPerformTrack(rowFromFit(track), `off-${crypto.randomUUID()}`, { source: track.source, reason: track.reason ?? null }))}
                        className={cn(ACCENT_BUTTON_CLASS, "px-3 py-1.5 text-xs")}
                      >
                        Play next
                      </Dialog.Close>
                    }
                  />
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 px-1 text-xs text-muted-foreground">
                    <span className={EYEBROW_CLASS}>{FIT_SOURCE_LABELS[track.source]}</span>
                    {rejoin && plannedNext && (
                      <span>
                        then back to <span className="text-foreground/80">{plannedNext.name}</span>:{" "}
                        <span className="font-semibold" style={{ color: TONE_COLORS[rejoin.tone] }}>
                          {rejoin.label}
                        </span>
                      </span>
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {ready?.note && (
            <p className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground" style={cohesiveSurfaceStyle()}>
              {ready.note}
            </p>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
