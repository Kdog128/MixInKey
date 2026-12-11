"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Loader2, Sparkles } from "lucide-react";
import { CompatibleTrackRow } from "@/components/compatible-track-row";
import { AddToSetButton } from "@/components/plan/add-to-set-button";
import { PopularitySlider } from "@/components/popularity-slider";
import type { BenchTrack, PoolTrack } from "@/lib/dig/model";
import { fetchRecsCandidates, fitFromDig, fitFromRecs, rowFromFit, seedFromRow, type CandidateSeed } from "@/lib/plan/client";
import { DIRECTION_LABELS, FIT_SOURCE_LABELS, rankFits, type BpmDirection, type FitCandidate } from "@/lib/plan/fits";
import { filterByPopularity } from "@/lib/popularity";
import type { Recommendation } from "@/lib/recs-client";
import { useSetFeedback } from "@/lib/set-feedback";
import type { SetlistTrack } from "@/lib/setlist";
import { EYEBROW_CLASS, PAGE_SECTION_CARD_CLASS, cohesiveCardStyle } from "@/lib/ui-surfaces";
import { cn } from "@/lib/utils";

const DIRECTION_ICON: Record<BpmDirection, typeof ArrowUpRight> = { building: ArrowUpRight, winding_down: ArrowDownRight, holding: ArrowRight };
const DIRECTION_TONE: Record<BpmDirection, string> = {
  building: "border-orange-400/35 bg-orange-500/10 text-orange-300",
  winding_down: "border-sky-400/35 bg-sky-500/10 text-sky-300",
  holding: "border-border bg-white/5 text-muted-foreground",
};

/**
 * "Tracks that would fit your set" (Ideas Backlog → Recommendations), after
 * the set's last track: candidates from the linked gig's bench and pool and
 * from the recommendation engine (the cache and Last.fm similar tracks,
 * through `lib/recs-client.ts`), ranked by `lib/plan/fits.ts` — mix badge
 * pre-calculated, Perfect Match first, BPM direction shown, 🧊 out, 🔥
 * artists up — and filtered by the popularity slider. One click adds.
 */
export function FitRecommendations({
  tracks,
  pool,
  bench,
  onAdd,
}: {
  tracks: readonly SetlistTrack[];
  pool: readonly PoolTrack[];
  bench: readonly BenchTrack[];
  onAdd: (row: SetlistTrack) => boolean;
}) {
  const last = tracks[tracks.length - 1];
  const feedback = useSetFeedback();
  const [recs, setRecs] = useState<{ seed: string; picks: Recommendation[] } | null>(null);
  const [popularity, setPopularity] = useState<number | null>(null);
  const setIds = useMemo(() => tracks.map((t) => t.spotify_id), [tracks]);

  // Ask the engine again only when the last track (or its BPM/key) changes, not on every reorder above it.
  const seedKey = last?.bpm && last.camelot_label ? JSON.stringify(seedFromRow(last)) : "";
  const exclude = useRef<string[]>([]);
  useEffect(() => {
    exclude.current = setIds;
  }, [setIds]);
  useEffect(() => {
    if (!seedKey) return;
    const controller = new AbortController();
    void fetchRecsCandidates([JSON.parse(seedKey) as CandidateSeed], exclude.current, 8, controller.signal).then((picks) => {
      if (!controller.signal.aborted) setRecs({ seed: seedKey, picks });
    });
    return () => controller.abort();
  }, [seedKey]);

  const loadingRecs = seedKey !== "" && recs?.seed !== seedKey;
  const candidates: FitCandidate[] = useMemo(
    () => [...bench.map((t) => fitFromDig(t, "bench")), ...pool.map((t) => fitFromDig(t, "pool")), ...(recs?.seed === seedKey ? recs.picks.map(fitFromRecs) : [])],
    [bench, pool, recs, seedKey]
  );
  const fireArtists = useMemo(() => tracks.filter((t) => feedback[t.spotify_id] === "fire").map((t) => t.artist), [tracks, feedback]);
  const filtered = filterByPopularity(candidates, popularity);
  const ranked = last ? rankFits(last, filtered.tracks, { exclude: setIds, feedback, fireArtists, limit: 6 }) : [];

  if (!last) return null;
  return (
    <section aria-labelledby="fits-title" className={cn(PAGE_SECTION_CARD_CLASS, "flex flex-col gap-3")} style={cohesiveCardStyle()}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="fits-title" className="flex items-center gap-2 text-sm font-semibold tracking-wide text-foreground">
            <Sparkles className="size-4 text-[#a855f7]" />
            Tracks that would fit your set
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            After #{tracks.length} {last.name} · Perfect Match first · from {pool.length + bench.length > 0 ? "the gig's bench and pool and " : ""}the recs engine
          </p>
        </div>
        {/* Nothing here has a popularity to filter on: a slider would do nothing while looking like it did. */}
        {filtered.available && <PopularitySlider value={popularity} onChange={setPopularity} clearable className="w-full sm:w-64" />}
      </div>
      {!last.bpm || !last.camelot_label ? (
        <p className="py-3 text-xs text-muted-foreground">The last track needs a BPM and key before anything can be matched to it.</p>
      ) : ranked.length === 0 ? (
        <p className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
          {loadingRecs ? (
            <>
              <Loader2 className="size-3.5 animate-spin" /> Asking the recs engine…
            </>
          ) : filtered.hidden > 0 ? (
            "Nothing fits at this popularity. Widen the slider."
          ) : (
            "Nothing fits after this track yet."
          )}
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Tracks that would fit your set">
          {ranked.map(({ track, direction, key }) => {
            const Icon = DIRECTION_ICON[direction];
            return (
              <li key={track.spotify_id}>
                <CompatibleTrackRow
                  from={last}
                  track={{ spotify_id: track.spotify_id, name: track.title, artist: track.artist, image: track.artwork_url, bpm: track.bpm, camelot: String(track.camelot ?? "") }}
                  actions={
                    <>
                      <span className={cn("hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold md:inline-flex", DIRECTION_TONE[direction])} title={`${key.label} · ${DIRECTION_LABELS[direction]}`}>
                        <Icon className="size-3" />
                        {DIRECTION_LABELS[direction]}
                      </span>
                      <span className={cn(EYEBROW_CLASS, "hidden lg:inline")}>{FIT_SOURCE_LABELS[track.source]}</span>
                      <AddToSetButton track={track} onAdd={() => onAdd(rowFromFit(track))} />
                    </>
                  }
                />
                <p className="mt-1 flex items-center gap-1.5 px-1 text-[11px] text-muted-foreground md:hidden">
                  <Icon className="size-3" />
                  {DIRECTION_LABELS[direction]} · {FIT_SOURCE_LABELS[track.source]}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {loadingRecs && ranked.length > 0 && (
        <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <Loader2 className="size-3 animate-spin" /> Adding the recs engine’s picks…
        </p>
      )}
    </section>
  );
}
