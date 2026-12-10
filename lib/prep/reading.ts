/**
 * Where a BPM/key reading the DJ confirmed from their own file is kept: the
 * shared track cache for a Spotify track (the set and every later lookup read
 * it) and the gig's pool row when the track is in the pool. A track with
 * neither, an unmatched Rekordbox import that isn't in the pool, has nowhere
 * to keep it, so saving it fails with `NOWHERE_TO_SAVE` instead of reporting
 * a save that a reload would undo. Pure (the writers are passed in); used by
 * `components/prep/prep-section.tsx`.
 *
 * Key exports: `saveConfirmedReading`, `ConfirmedReading`, `ReadingWriters`,
 * `NOWHERE_TO_SAVE`.
 */
import type { PrepTrack } from "@/lib/prep/model";
import { REKORDBOX_ID_PREFIX } from "@/lib/rekordbox/enrich";

export interface ConfirmedReading {
  bpm: number;
  /** e.g. "A minor". */
  musical_key: string;
}

export interface ReadingWriters {
  cache: (track: PrepTrack, reading: ConfirmedReading) => Promise<void>;
  poolRow: (rowId: string, reading: ConfirmedReading) => Promise<void>;
}

export const NOWHERE_TO_SAVE =
  "Couldn't save this reading: the track isn't on Spotify or in the gig's pool, so there's nowhere to keep it. Set its BPM and key in Rekordbox.";

export async function saveConfirmedReading(track: PrepTrack, reading: ConfirmedReading, writers: ReadingWriters): Promise<void> {
  const onSpotify = Boolean(track.spotify_id && !track.spotify_id.startsWith(REKORDBOX_ID_PREFIX));
  if (!onSpotify && !track.poolRowId) throw new Error(NOWHERE_TO_SAVE);
  if (onSpotify) await writers.cache(track, reading);
  if (track.poolRowId) await writers.poolRow(track.poolRowId, reading);
}
