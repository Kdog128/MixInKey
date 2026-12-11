/**
 * Pure helpers for a Spotify playlist export, shared by the export dialog
 * (how many tracks can go) and the server (`lib/spotify-user.ts`): which
 * tracks have a Spotify id, in order, and the batches of 100 Spotify's
 * add-items endpoint takes. Key exports: `playlistPlan`, `chunk`,
 * `PLAYLIST_BATCH`, `PlaylistTrack`.
 */

/** Spotify's cap on uris per add-items request. */
export const PLAYLIST_BATCH = 100;

const SPOTIFY_ID = /^[0-9A-Za-z]{22}$/;

export interface PlaylistTrack {
  spotify_id: string | null;
  title: string;
  artist: string;
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));
}

/** Track uris in play order, and the tracks that can't go on a Spotify playlist (no Spotify id). */
export function playlistPlan(tracks: readonly PlaylistTrack[]) {
  const uris: string[] = [];
  const missing: { title: string; artist: string }[] = [];
  for (const track of tracks) {
    if (track.spotify_id && SPOTIFY_ID.test(track.spotify_id)) uris.push(`spotify:track:${track.spotify_id}`);
    else missing.push({ title: track.title, artist: track.artist });
  }
  return { uris, missing };
}
