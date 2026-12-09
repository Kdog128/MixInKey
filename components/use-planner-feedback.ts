"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/components/ui/toast";
import { TOASTS } from "@/lib/dig/copy";
import { DigApiError, fetchGigDig, reactToTrack } from "@/lib/dig/client";
import type { PoolTrack } from "@/lib/dig/model";
import { useSetFeedback, writeSetFeedback, type SetReaction } from "@/lib/set-feedback";
import { getSetlistGig, setSetlistGig, type SetlistGig, type SetlistTrack } from "@/lib/setlist";

const LOCAL_TOASTS: Record<SetReaction, { title: string; description: string }> = {
  fire: { title: "Fire. More like this.", description: "Saved on this device; suggestions for this set lean towards it." },
  ice: { title: "Iced. Less like this.", description: "Saved on this device; it stays in the set until you remove it." },
};

/** What the planner's 🔥/🧊 need: the gig link, each track's reaction, and `react`. */
export interface PlannerFeedback {
  gig: SetlistGig | null;
  reactionOf: (track: SetlistTrack) => SetReaction | null;
  /** True when the track is in the linked gig's pool (its 🔥/🧊 also go to the gig). */
  inPool: (track: SetlistTrack) => boolean;
  busyId: string | null;
  react: (track: SetlistTrack, reaction: SetReaction | null) => Promise<void>;
  link: (gig: SetlistGig | null) => void;
}

/**
 * 🔥/🧊 for the Set Planner (`lib/set-feedback.ts`): every reaction is kept on
 * this device; for a set linked to a gig, tracks in that gig's pool also get
 * the gig's reaction API (Krate's toasts, bench refills, 🧊 replaces the track
 * in the pool). Reads the link on mount and the gig's pool to match tracks.
 */
export function usePlannerFeedback(): PlannerFeedback {
  const local = useSetFeedback();
  const [gig, setGig] = useState<SetlistGig | null>(null);
  const [pool, setPool] = useState<ReadonlyMap<string, PoolTrack>>(new Map());
  const [busyId, setBusyId] = useState<string | null>(null);

  const link = useCallback((next: SetlistGig | null) => {
    setSetlistGig(next);
    setGig(next);
    if (!next) setPool(new Map());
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
      })
      .catch((err) => {
        // A deleted gig (or one from another device): unlink quietly; other errors keep the link for later.
        if (!cancelled && err instanceof DigApiError && err.status === 404) link(null);
      });
    return () => {
      cancelled = true;
    };
  }, [gigId, link]);

  const reactionOf = (track: SetlistTrack): SetReaction | null =>
    local[track.spotify_id] ?? (pool.get(track.spotify_id)?.reaction === "fire" ? "fire" : null);

  const react = async (track: SetlistTrack, reaction: SetReaction | null) => {
    const previous = reactionOf(track);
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
      if (res.toast) toast(res.toast);
    } catch (err) {
      writeSetFeedback(track.spotify_id, previous);
      toast(err instanceof DigApiError && err.toast ? err.toast : TOASTS.reactionFailed(err instanceof Error ? err.message : "Something went wrong"));
    } finally {
      setBusyId(null);
    }
  };

  return { gig, reactionOf, inPool: (track) => pool.has(track.spotify_id), busyId, react, link };
}
