"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { parseMusicalKeyString } from "@/lib/camelot";
import type { PoolTrack } from "@/lib/dig/model";
import type { Gig } from "@/lib/gigs/model";
import { prepChecklist, type PrepChecklist } from "@/lib/prep/checklist";
import { prepSubject, transitionKey, type PrepSubject } from "@/lib/prep/model";
import { findRmxMoments, type RmxMoment } from "@/lib/rmx/moments";
import { useMomentStatus } from "@/lib/rmx/status";
import { normalizeSetlistTrack, type SetlistTrack } from "@/lib/setlist";
import { visitorFetch } from "@/lib/visitor-id";

export interface GigPrepState {
  /** The linked set's rows are loading (the checklist waits for them). */
  loading: boolean;
  setError: string | null;
  subject: PrepSubject;
  checklist: PrepChecklist;
  /** RMX's clash fix for a hard transition, by `transitionKey`, when the planner's RMX panel has one. */
  rmxFixes: Map<string, RmxMoment>;
  /** Reloads the linked set (its BPM/key come from the track cache). */
  reloadSet: () => void;
}

async function fetchSetTracks(id: string): Promise<SetlistTrack[]> {
  const res = await visitorFetch(`/api/setlists/${encodeURIComponent(id)}`);
  const data = (await res.json().catch(() => ({}))) as { tracks?: SetlistTrack[]; error?: string };
  if (!res.ok) throw new Error(data.error ?? "Couldn't load the gig's set");
  return (data.tracks ?? []).map(normalizeSetlistTrack);
}

/**
 * A gig's Prep: its linked set (the newest) loaded and merged with the pool
 * (`prepSubject`), and the checklist from the gig's stored Prep state. Hard
 * transitions that the planner's "RMX this set" marked done or dismissed
 * count as acknowledged, and their RMX fix is offered.
 */
export function useGigPrep(gig: Gig, pool: readonly PoolTrack[] | null): GigPrepState {
  const setId = gig.sets[0]?.id ?? null;
  const [set, setSet] = useState<{ id: string; tracks: SetlistTrack[] | null; error: string | null } | null>(null);
  const [version, setVersion] = useState(0);
  const [rmxStatus] = useMomentStatus();

  useEffect(() => {
    if (!setId) return;
    let live = true;
    fetchSetTracks(setId).then(
      (tracks) => live && setSet({ id: setId, tracks, error: null }),
      (err: unknown) => live && setSet({ id: setId, tracks: null, error: err instanceof Error ? err.message : "Couldn't load the gig's set" })
    );
    return () => {
      live = false;
    };
  }, [setId, version]);

  const current = set?.id === setId ? set : null;
  // A set that didn't load leaves nothing to check, rather than checking the pool in its place.
  const subject = useMemo(() => prepSubject(current?.error ? "failed" : (current?.tracks ?? null), pool ?? []), [current, pool]);

  const rmxFixes = useMemo(() => {
    const tracks = subject.tracks;
    const moments = findRmxMoments(
      tracks.map((t) => ({ id: t.spotify_id ?? t.key, name: t.title, artist: t.artist, bpm: t.bpm, key: parseMusicalKeyString(t.camelot ?? t.musical_key ?? ""), durationMs: t.duration_ms ?? 0 }))
    );
    return new Map(moments.filter((m) => m.kind === "clash").map((m) => [transitionKey(tracks[m.position], tracks[m.position + 1]), m]));
  }, [subject]);

  const checklist = useMemo(() => {
    const handled = new Set([...rmxFixes].filter(([, m]) => rmxStatus[m.id] != null).map(([key]) => key));
    return prepChecklist(subject, gig.prep, handled);
  }, [subject, gig.prep, rmxFixes, rmxStatus]);

  const reloadSet = useCallback(() => setVersion((v) => v + 1), []);

  return { loading: setId != null && current == null, setError: current?.error ?? null, subject, checklist, rmxFixes, reloadSet };
}
