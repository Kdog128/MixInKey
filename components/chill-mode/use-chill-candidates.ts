"use client";

/**
 * Chill mode's rolling recommendations (React): candidates for each track
 * that plays (`loadChillCandidates` — the gig's bench and pool, the recs
 * engine after now playing and the queue's tail), the best fits for now
 * playing to show, and the rolling refill: while `rolling` is on and fewer
 * than `ROLLING_AHEAD` tracks are queued, the best fit joins the end
 * (`refill`, logged `queued`).
 *
 * Key exports: `useChillCandidates`.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { chillSeeds, loadChillCandidates, type ChillCandidates } from "@/lib/chill/candidates";
import { fitsNow, playedIds, queuedCount, refill, ROLLING_AHEAD } from "@/lib/chill/queue";
import type { ChillSession } from "@/lib/chill/use-chill-session";
import { playingIndex } from "@/lib/perform/state";
import { useSetFeedback } from "@/lib/set-feedback";

const FITS_SHOWN = 3;

export function useChillCandidates({ active, session, gigId, rolling }: { active: boolean; session: ChillSession; gigId: string | null; rolling: boolean }) {
  const { state, run } = session;
  const feedback = useSetFeedback();
  const [loaded, setLoaded] = useState<(ChillCandidates & { key: string }) | null>(null);
  const playing = playingIndex(state);
  const playingKey = playing != null && state.endedAt == null ? state.order[playing].key : null;
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  useEffect(() => {
    if (!active || !playingKey) return;
    let cancelled = false;
    const now = stateRef.current;
    void loadChillCandidates({ gigId, seeds: chillSeeds(now), exclude: playedIds(now) }).then((result) => !cancelled && setLoaded({ key: playingKey, ...result }));
    return () => {
      cancelled = true;
    };
  }, [active, playingKey, gigId]);

  const current = loaded && loaded.key === playingKey ? loaded : null;
  const queued = queuedCount(state);

  useEffect(() => {
    if (!active || !rolling || !current || queued >= ROLLING_AHEAD) return;
    run((now, ctx) => refill(now, current.tracks, ctx, { feedback }));
  }, [active, rolling, current, queued, run, feedback]);

  const fits = useMemo(() => (current ? fitsNow(state, current.tracks, { feedback, limit: FITS_SHOWN }) : []), [current, state, feedback]);
  return { fits, loading: active && playingKey != null && !current, note: current?.note ?? null };
}
