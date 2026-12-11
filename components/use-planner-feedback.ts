"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/components/ui/toast";
import { TOASTS } from "@/lib/dig/copy";
import { DigApiError, fetchGigDig, reactToTrack } from "@/lib/dig/client";
import type { BenchTrack, PoolTrack } from "@/lib/dig/model";
import type { GigTiming } from "@/lib/plan/pacing";
import { holdSetFeedback, useSetFeedback, writeSetFeedback, type SetReaction } from "@/lib/set-feedback";
import { getSetlistGig, setSetlistGig, type SetlistGig, type SetlistTrack } from "@/lib/setlist";
import { linkIndex, type TrackLinks } from "@/lib/track-links";

const LOCAL_TOASTS: Record<SetReaction, { title: string; description: string }> = {
  fire: { title: "Fire. More like this.", description: "Saved on this device; suggestions for this set lean towards it." },
  ice: { title: "Iced. Less like this.", description: "Saved on this device; it stays in the set until you remove it." },
};

/** The planner's gig link and what hangs off it: 🔥/🧊 per track and `react`, the gig's pool, bench and times. */
export interface PlannerFeedback {
  gig: SetlistGig | null;
  /** The linked gig's pool and bench (gap filling and "Tracks that would fit" draw on them first). */
  pool: readonly PoolTrack[];
  bench: readonly BenchTrack[];
  /** The linked gig's start, end and peak times (the pacing alerts' time awareness). */
  timing: GigTiming | null;
  reactionOf: (track: SetlistTrack) => SetReaction | null;
  /** True when the track is in the linked gig's pool (its 🔥/🧊 also go to the gig). */
  inPool: (track: SetlistTrack) => boolean;
  /** SoundCloud/Hypeddit pages research found for the linked gig's pool and bench tracks, by Spotify id. */
  links: ReadonlyMap<string, TrackLinks>;
  busyId: string | null;
  react: (track: SetlistTrack, reaction: SetReaction | null) => Promise<void>;
  link: (gig: SetlistGig | null) => void;
}

/**
 * The Set Planner's gig link. 🔥/🧊 (`lib/set-feedback.ts`): every reaction
 * is kept on this device; for a set linked to a gig, tracks in that gig's pool
 * also get the gig's reaction API (Krate's toasts, bench refills, 🧊 replaces
 * the track in the pool). Reads the link on mount and loads the gig once:
 * its pool (to match tracks and their SoundCloud/Hypeddit pages), bench and
 * times for the other Plan panels.
 */
export function usePlannerFeedback(): PlannerFeedback {
  const local = useSetFeedback();
  const [gig, setGig] = useState<SetlistGig | null>(null);
  const [pool, setPool] = useState<ReadonlyMap<string, PoolTrack>>(new Map());
  const [bench, setBench] = useState<readonly BenchTrack[]>([]);
  const [timing, setTiming] = useState<GigTiming | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const link = useCallback((next: SetlistGig | null) => {
    setSetlistGig(next);
    setGig(next);
    if (!next) {
      setPool(new Map());
      setBench([]);
      setTiming(null);
    }
  }, []);

  useEffect(() => {
    // Sync from localStorage after hydration (the server render has no link).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGig(getSetlistGig());
  }, []);

  const gigId = gig?.id ?? null;
  useEffect(() => {
    if (!gigId) return;
    let cancelled = false;
    fetchGigDig(gigId)
      .then((res) => {
        if (cancelled) return;
        if (res.gig.name) link({ id: gigId, name: res.gig.name });
        setPool(new Map((res.dig?.pool ?? []).map((t) => [t.spotify_id ?? "", t])));
        setBench(res.dig?.bench ?? []);
        setTiming({ start_time: res.gig.start_time, end_time: res.gig.end_time, peak_time: res.gig.peak_time });
      })
      .catch((err) => {
        // A deleted gig (or one from another device): unlink quietly; other errors keep the link for later.
        if (!cancelled && err instanceof DigApiError && err.status === 404) link(null);
      });
    return () => {
      cancelled = true;
    };
  }, [gigId, link]);

  const poolTracks = useMemo(() => [...pool.values()], [pool]);
  const links = useMemo(() => linkIndex([...poolTracks, ...bench]), [poolTracks, bench]);

  const reactionOf = (track: SetlistTrack): SetReaction | null =>
    local[track.spotify_id] ?? (pool.get(track.spotify_id)?.reaction === "fire" ? "fire" : null);

  const react = async (track: SetlistTrack, reaction: SetReaction | null) => {
    const previous = reactionOf(track);
    // If the gig refuses it, this device's record goes back as it was, old time included: not a new reaction.
    const undo = holdSetFeedback(track.spotify_id);
    writeSetFeedback(track.spotify_id, reaction);
    const poolTrack = pool.get(track.spotify_id);
    // 🧊 already took the track out of the gig's pool, so taking it back is local only.
    const toGig = gig && poolTrack && (reaction !== null || previous === "fire");
    if (!toGig) {
      if (reaction) toast(LOCAL_TOASTS[reaction]);
      return;
    }
    setBusyId(track.spotify_id);
    try {
      const res = await reactToTrack(gig.id, poolTrack.id, reaction);
      setPool(new Map(res.dig.pool.map((t) => [t.spotify_id ?? "", t])));
      setBench(res.dig.bench);
      if (res.toast) toast(res.toast);
    } catch (err) {
      undo();
      toast(err instanceof DigApiError && err.toast ? err.toast : TOASTS.reactionFailed(err instanceof Error ? err.message : "Something went wrong"));
    } finally {
      setBusyId(null);
    }
  };

  return { gig, pool: poolTracks, bench, timing, reactionOf, inPool: (track) => pool.has(track.spotify_id), links, busyId, react, link };
}
