/**
 * Browser side of Plan: asking the recommendation engine for candidates
 * (`POST /api/plan/candidates`, which goes through `lib/recs-client.ts`) and
 * the conversions between the shapes the planner panels pass around — set
 * rows, the linked gig's pool/bench tracks, the engine's picks — and the
 * pure modules' inputs (`FitCandidate`, `PlanTrack`).
 *
 * Used by `components/plan/*`. Key exports: `fetchRecsCandidates`,
 * `seedFromRow`, `fitFromDig`, `fitFromRecs`, `rowFromFit`, `planTrackFromRow`,
 * `planTrackFromPool`.
 */
import type { BenchTrack, PoolTrack } from "@/lib/dig/model";
import type { PlanTrack } from "@/lib/plan/auto-build";
import type { FitCandidate, FitSource } from "@/lib/plan/fits";
import type { Recommendation } from "@/lib/recs-client";
import { buildSetlistTrack, type SetlistTrack } from "@/lib/setlist";
import { visitorFetch } from "@/lib/visitor-id";

export interface CandidateSeed {
  spotify_id: string;
  title: string;
  artist: string;
  album: string;
  bpm: number | null;
  camelot: string | null;
}

/** The engine's picks for `seeds` (none on failure: the panels then show pool/bench only). */
export async function fetchRecsCandidates(seeds: CandidateSeed[], exclude: string[], count = 6, signal?: AbortSignal): Promise<Recommendation[]> {
  const usable = seeds.filter((s) => s.spotify_id && !s.spotify_id.startsWith("rekordbox:"));
  if (usable.length === 0) return [];
  try {
    const res = await visitorFetch("/api/plan/candidates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seeds: usable, exclude: exclude.slice(0, 500), count }),
      signal,
    });
    const data = (await res.json().catch(() => ({}))) as { picks?: Recommendation[] };
    return data.picks ?? [];
  } catch (err) {
    if ((err as Error).name !== "AbortError") console.warn("[plan] candidates failed:", err);
    return [];
  }
}

export const seedFromRow = (row: SetlistTrack): CandidateSeed => ({
  spotify_id: row.spotify_id,
  title: row.name,
  artist: row.artist,
  album: row.album,
  bpm: row.bpm,
  camelot: row.camelot_label,
});

export const fitFromDig = (track: PoolTrack | BenchTrack, source: Extract<FitSource, "pool" | "bench">): FitCandidate => ({
  spotify_id: track.spotify_id ?? "",
  title: track.title,
  artist: track.artist,
  artwork_url: track.artwork_url,
  bpm: track.bpm,
  camelot: track.camelot,
  popularity: track.popularity,
  duration_ms: track.duration_ms,
  source,
  reason: track.reason,
});

export const fitFromRecs = (pick: Recommendation): FitCandidate => ({
  spotify_id: pick.spotify_id,
  title: pick.title,
  artist: pick.artist,
  artwork_url: pick.artwork_url,
  bpm: pick.bpm,
  camelot: pick.camelot,
  source: "recs",
  reason: pick.reason,
});

/** A set row for a candidate, with its own BPM and key. */
export const rowFromFit = (fit: FitCandidate): SetlistTrack =>
  buildSetlistTrack({ spotify_id: fit.spotify_id, title: fit.title, artist: fit.artist, artwork_url: fit.artwork_url, bpm: fit.bpm, camelot: fit.camelot, duration_ms: fit.duration_ms ?? null });

export const planTrackFromRow = (row: SetlistTrack): PlanTrack & { row: SetlistTrack } => ({
  id: row.spotify_id,
  artist: row.artist,
  bpm: row.bpm,
  camelot_label: row.camelot_label,
  musical_key: row.musical_key,
  duration_ms: row.duration_ms || null,
  row,
});

export const planTrackFromPool = (track: PoolTrack): PlanTrack & { track: PoolTrack } => ({
  id: track.id,
  artist: track.artist,
  bpm: track.bpm,
  camelot: track.camelot,
  musical_key: track.musical_key,
  energy: track.energy,
  duration_ms: track.duration_ms,
  locked: track.locked,
  fire: track.reaction === "fire",
  track,
});
