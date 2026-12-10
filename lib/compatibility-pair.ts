import { emptyTrack, normalizeTrack, toTrackResult, type TrackResult } from "@/lib/track";

export function compatibilityPairHref(trackAId: string, trackBId: string): string {
  const params = new URLSearchParams({ a: trackAId, b: trackBId });
  return `/?${params.toString()}`;
}

/** A Compatibility slot from `/api/tracks/metadata` (only the fields named here are read). */
export function metadataToTrackResult(
  id: string,
  meta: {
    name?: string;
    artist?: string;
    album?: string;
    image?: string | null;
    duration_ms?: number;
  }
): TrackResult {
  const { name, artist, album, image, duration_ms } = meta;
  const result = toTrackResult(
    normalizeTrack({ spotify_id: id, name, artist, album, image, duration_ms }) ?? emptyTrack()
  );
  return {
    ...result,
    id,
    name: result.name || "Unknown Track",
    artist: result.artist || "Unknown Artist",
  };
}
