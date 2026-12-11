/**
 * The Set Planner's working set: `SetlistTrack` rows in localStorage
 * (`dj-companion-setlist`), built from the shared track model (`lib/track.ts`).
 *
 * The working set can belong to a gig (`dj-companion-setlist-gig`: id +
 * name), e.g. when it was built from a gig's pool or opened as
 * `/setlist?gig=<id>`; the planner then sends 🔥/🧊 to that gig
 * (`lib/set-feedback.ts`). New Set and loading a saved set unlink it.
 *
 * Used by the Set Planner, Compatibility and Recommendations ("Add to set"),
 * the Energy Arc, the track list and the `/perform` launcher. Key exports:
 * `SetlistTrack`, `SETLIST_STORAGE_KEY`, `parseSetlistTracks`,
 * `normalizeSetlistTrack`, `buildSetlistTrack`, `getSetlistTracks`,
 * `setSetlistTracks`, `addTrackToSetlist`, `removeTrackFromSetlist`,
 * `reorderSetlistTracks`, `clearSetlistTracks`, `formatSetDuration`,
 * `setlistSavePayload`, `WorkingSet`, `applyBpmChange`, `PacingUndo`, `pacingUndoRows`,
 * `SetlistGig`, `SETLIST_GIG_KEY`, `parseSetlistGig`, `getSetlistGig`,
 * `setSetlistGig`, `savedSetlistSchema` (the body `POST /api/setlists` and
 * `PUT /api/setlists/[id]` accept).
 */
import { z } from "zod";
import { parseMusicalKeyString } from "@/lib/camelot";
import { emptyTrack, normalizeTrack, type Track, type TrackAnalysis } from "@/lib/track";

export interface SetlistTrack {
  spotify_id: string;
  position: number;
  name: string;
  artist: string;
  album: string;
  image: string | null;
  bpm: number | null;
  original_bpm: number | null;
  musical_key: string | null;
  camelot_label: string | null;
  duration_ms: number;
}

export const SETLIST_STORAGE_KEY = "dj-companion-setlist";
const STORAGE_KEY = SETLIST_STORAGE_KEY;

function toSetlistTrack(
  track: Track,
  position: number,
  core: Pick<SetlistTrack, "bpm" | "original_bpm" | "musical_key" | "camelot_label">
): SetlistTrack {
  return {
    spotify_id: track.spotify_id ?? "",
    position,
    name: track.title,
    artist: track.artist,
    album: track.album,
    image: track.artwork_url,
    ...core,
    duration_ms: track.duration_ms ?? 0,
  };
}

/** A stored or loaded row (localStorage, `/api/setlists/[id]`), with legacy gaps filled: `original_bpm` defaults to `bpm`, blank images are null. */
export function normalizeSetlistTrack(raw: SetlistTrack): SetlistTrack {
  const track = normalizeTrack(raw) ?? emptyTrack();
  return toSetlistTrack(track, raw.position, {
    bpm: track.bpm,
    original_bpm: typeof raw.original_bpm === "number" ? raw.original_bpm : track.bpm,
    musical_key: track.musical_key,
    camelot_label: track.camelot,
  });
}

/** The stored JSON as normalized rows (missing or unreadable → empty). */
export function parseSetlistTracks(raw: string | null): SetlistTrack[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SetlistTrack[]).map(normalizeSetlistTrack) : [];
  } catch {
    return [];
  }
}

function readTracks(): SetlistTrack[] {
  if (typeof window === "undefined") return [];
  try {
    return parseSetlistTracks(localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

/**
 * The working set exactly as stored (for `useSyncExternalStore`, which needs
 * a stable snapshot), or null when there's none or the browser blocks
 * storage: a blocked read throws, and must never take a page down with it.
 */
export function readStoredSetlistRaw(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeTracks(tracks: SetlistTrack[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tracks));
}

function withPositions(tracks: SetlistTrack[]): SetlistTrack[] {
  return tracks.map((track, index) => ({ ...track, position: index + 1 }));
}

export function getSetlistTracks(): SetlistTrack[] {
  return readTracks();
}

export function setSetlistTracks(tracks: SetlistTrack[]): SetlistTrack[] {
  const normalized = withPositions(tracks);
  writeTracks(normalized);
  return normalized;
}

/** What `/api/setlists` stores for the set: positions from the order the planner shows, never the rows' own (an inserted row has 0, a reorder keeps old ones). */
export function setlistSavePayload(tracks: SetlistTrack[]): { spotify_id: string; position: number }[] {
  return tracks.map((t, index) => ({ spotify_id: t.spotify_id, position: index + 1 }));
}

/**
 * The planner's working set as one generation: its rows, and a number that
 * changes whenever rows are replaced, added, removed or reordered (a saved
 * set loaded, New Set, an import, a planner link, a pacing fix, a drag in the
 * list), but not when one row's BPM or key is edited in place. Anything
 * worked out against an older generation (a late Energy Arc drag, the
 * pacing undo) no longer applies, even if the new rows look the same.
 */
export interface WorkingSet {
  rows: SetlistTrack[];
  generation: number;
}

/**
 * An Energy Arc BPM drag on row `index` of the generation the chart drew:
 * the current rows with that row's new BPM (edits made in place since, like
 * a background analysis, are kept), or null when the set has been replaced or
 * reordered since and the index no longer points at the dragged row.
 */
export function applyBpmChange(set: WorkingSet, drag: { generation: number; index: number; bpm: number }): SetlistTrack[] | null {
  if (drag.generation !== set.generation || !set.rows[drag.index]) return null;
  return set.rows.map((track, i) => (i === drag.index ? { ...track, bpm: Math.max(1, Math.round(drag.bpm)), original_bpm: track.original_bpm ?? track.bpm } : track));
}

/** The last pacing fix: the set before it, and the generation the fix produced. */
export interface PacingUndo {
  before: SetlistTrack[];
  generation: number;
}

/** The rows "Undo the last pacing fix" restores, or null once the working set has moved on from the generation the fix produced. */
export function pacingUndoRows(undo: PacingUndo | null, generation: number): SetlistTrack[] | null {
  return undo && undo.generation === generation ? undo.before : null;
}

/**
 * A new set row from any track shape `normalizeTrack` reads. With `analysis`
 * (Compatibility's features) its BPM/key are used as given; without it the
 * track's own BPM and key are used, and its Camelot label (else musical key)
 * is parsed into the canonical label and key name, as What's Next picks need.
 */
export function buildSetlistTrack(
  input: object,
  analysis?: TrackAnalysis | null,
  position = 0
): SetlistTrack {
  const track = normalizeTrack(input) ?? emptyTrack();
  if (analysis) {
    return toSetlistTrack(track, position, {
      bpm: analysis.bpm ?? null,
      original_bpm: analysis.bpm ?? null,
      musical_key: analysis.musical_key ?? null,
      camelot_label: analysis.camelot?.label ?? null,
    });
  }
  const key = parseMusicalKeyString(track.camelot ?? track.musical_key ?? "");
  return toSetlistTrack(track, position, {
    bpm: track.bpm,
    original_bpm: track.bpm,
    musical_key: track.musical_key ?? key?.musicalKey ?? null,
    camelot_label: key?.label ?? null,
  });
}

export function addTrackToSetlist(track: SetlistTrack): {
  tracks: SetlistTrack[];
  added: boolean;
} {
  const existing = readTracks();
  if (existing.some((t) => t.spotify_id === track.spotify_id)) {
    return { tracks: existing, added: false };
  }
  const tracks = withPositions([...existing, { ...track, position: existing.length + 1 }]);
  writeTracks(tracks);
  return { tracks, added: true };
}

export function removeTrackFromSetlist(spotifyId: string): SetlistTrack[] {
  const tracks = withPositions(readTracks().filter((t) => t.spotify_id !== spotifyId));
  writeTracks(tracks);
  return tracks;
}

export function reorderSetlistTracks(fromIndex: number, toIndex: number): SetlistTrack[] {
  const tracks = [...readTracks()];
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= tracks.length ||
    toIndex >= tracks.length ||
    fromIndex === toIndex
  ) {
    return tracks;
  }
  const [moved] = tracks.splice(fromIndex, 1);
  tracks.splice(toIndex, 0, moved);
  return setSetlistTracks(tracks);
}

/** Empties the working set (and unlinks it from its gig). */
export function clearSetlistTracks(): void {
  localStorage.removeItem(STORAGE_KEY);
  setSetlistGig(null);
}

/** The gig the working set belongs to. */
export interface SetlistGig {
  id: string;
  name: string;
}

export const SETLIST_GIG_KEY = "dj-companion-setlist-gig";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The stored link, or null when missing or malformed. */
export function parseSetlistGig(raw: string | null): SetlistGig | null {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return null;
    const { id, name } = parsed as Record<string, unknown>;
    return typeof id === "string" && UUID.test(id) ? { id, name: typeof name === "string" ? name : "" } : null;
  } catch {
    return null;
  }
}

export function getSetlistGig(): SetlistGig | null {
  if (typeof window === "undefined") return null;
  try {
    return parseSetlistGig(localStorage.getItem(SETLIST_GIG_KEY));
  } catch {
    return null;
  }
}

/** Links the working set to a gig, or with null unlinks it. */
export function setSetlistGig(gig: SetlistGig | null): void {
  try {
    if (gig && UUID.test(gig.id)) localStorage.setItem(SETLIST_GIG_KEY, JSON.stringify({ id: gig.id, name: gig.name }));
    else localStorage.removeItem(SETLIST_GIG_KEY);
  } catch {
    // Storage blocked: the planner just won't remember the gig.
  }
}

export function formatSetDuration(trackCount: number, minutesPerTrack = 6): string {
  const totalMinutes = trackCount * minutesPerTrack;
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

/**
 * A saved set as the planner sends it: `{ name, tracks: [{ spotify_id,
 * position }] }`. A row's id may be empty (a pool track Spotify didn't
 * match) or synthetic (`rekordbox:<id>`), as the planner keeps them.
 */
export const savedSetlistSchema = z.object({
  name: z.string().trim().min(1, "Setlist name is required").max(200),
  tracks: z
    .array(z.object({ spotify_id: z.string().trim().max(200), position: z.number().int().nonnegative().max(100_000) }))
    .min(1, "At least one track is required")
    .max(1000),
});
