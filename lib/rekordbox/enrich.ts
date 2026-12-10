/**
 * Bringing a Rekordbox track into MixInKey: the search query to find it,
 * which search result is really it, and how its Rekordbox readings and the
 * pipeline's (search → features → Camelot) combine into the shared `Track`.
 * Pure; the import dialog (`components/plan/rekordbox-import.tsx`) runs the
 * requests.
 *
 * Merge rule: Rekordbox's own BPM and key win when it has them — they were
 * analysed from the very file the DJ will play — and the pipeline fills
 * everything else (Spotify id, artwork, album, duration, popularity) and any
 * BPM/key Rekordbox lacks. Both readings are kept in `sources`. A track no
 * search result matches keeps Rekordbox's data under a `rekordbox:<TrackID>`
 * id (fine in a set; the pool import skips it, since pool tracks need a
 * Spotify id).
 *
 * Key exports: `searchQuery`, `pickMatch`, `enrichTrack`, `unmatchedId`, `REKORDBOX_ID_PREFIX`,
 * `PipelineFeatures`.
 */
import { parseMusicalKeyString } from "@/lib/camelot";
import { foldText } from "@/lib/dig/text";
import type { RekordboxTrack } from "@/lib/rekordbox/parse";
import { emptyTrack, type Track, type TrackResult, type TrackSource } from "@/lib/track";

export const REKORDBOX_ID_PREFIX = "rekordbox:";

/** What `/api/spotify/features` gives back that the import uses. */
export interface PipelineFeatures {
  bpm: number | null;
  musical_key: string | null;
  camelot: { label: string } | null;
  source?: string | null;
  genres?: string[];
  popularity?: number | null;
  release_date?: string | null;
}

/** "(Original Mix)", "[Extended]", "- Radio Edit": version credits that searches and matching ignore. */
const VERSION = /\s*[([][^)\]]*[)\]]|\s+-\s+.*$/g;

const baseTitle = (title: string) => foldText(title.replace(VERSION, ""));
const artistWords = (artist: string) => new Set(foldText(artist).split(" ").filter((w) => w.length > 1 && w !== "and" && w !== "feat" && w !== "ft"));

export function searchQuery(track: RekordboxTrack): string {
  return [track.artist.split(/,|&| feat\.? | ft\.? /i)[0].trim(), track.name.replace(VERSION, "").trim()].filter(Boolean).join(" ");
}

/**
 * The result whose title (without version credits) matches and which shares
 * an artist word; null when none does. An exact title anywhere in the results
 * wins. A title that only starts the other ("Gypsy Woman" for "Gypsy Woman
 * She's Homeless") counts only when both lengths are known and agree within
 * a few seconds, so "One" never becomes "One More Time".
 */
export function pickMatch(track: RekordboxTrack, results: readonly TrackResult[]): TrackResult | null {
  const title = baseTitle(track.name);
  const artists = artistWords(track.artist);
  if (!title) return null;
  const byArtist = results.filter((result) => artists.size === 0 || [...artistWords(result.artist)].some((w) => artists.has(w)));
  return (
    byArtist.find((result) => baseTitle(result.name) === title) ??
    byArtist.find((result) => {
      const candidate = baseTitle(result.name);
      const sameLength = track.durationSeconds != null && result.duration_ms > 0 && Math.abs(result.duration_ms / 1000 - track.durationSeconds) <= PREFIX_LENGTH_SLACK_S;
      return sameLength && (candidate.startsWith(`${title} `) || title.startsWith(`${candidate} `));
    }) ??
    null
  );
}

/** How far apart (seconds) a prefix match's length may be from the Rekordbox track's. */
const PREFIX_LENGTH_SLACK_S = 3;

/** FNV-1a, 32-bit, base 36: a short, stable, browser-safe fingerprint (no crypto needed for an id). */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

/**
 * The id of a track no search matched. TrackIDs restart at 1 in every
 * Rekordbox collection, so the id comes from the file (its Location), else
 * the artist, title and length: the same file keeps its id across imports,
 * and two collections' "TrackID 1"s stay apart.
 */
export function unmatchedId(track: RekordboxTrack): string {
  const identity = track.location || [track.artist, track.name, track.durationSeconds ?? ""].join("\u0000");
  return `${REKORDBOX_ID_PREFIX}${fingerprint(identity)}`;
}

export function enrichTrack(track: RekordboxTrack, match: TrackResult | null, features: PipelineFeatures | null): Track {
  const own = track.camelot ? parseMusicalKeyString(track.camelot) : null;
  const pipelineKey = features?.camelot?.label ? parseMusicalKeyString(features.camelot.label) : null;
  const key = own ?? pipelineKey;
  const sources: TrackSource[] = [];
  if (track.bpm != null || own) sources.push({ kind: "provider", label: "Rekordbox", bpm: track.bpm, camelot: own?.label ?? null });
  if (features && (features.bpm != null || pipelineKey)) {
    sources.push({ kind: "provider", label: features.source || "MixInKey", bpm: features.bpm, camelot: pipelineKey?.label ?? null });
  }
  return {
    ...emptyTrack(),
    // A search result's id is the app's track id (an iTunes id when Spotify search fell back, as everywhere else).
    spotify_id: match ? match.id : unmatchedId(track),
    title: track.name || match?.name || "",
    artist: track.artist || match?.artist || "",
    artist_id: match?.artist_id ?? null,
    album: track.album || match?.album || "",
    mix: track.mix || null,
    bpm: track.bpm ?? features?.bpm ?? null,
    musical_key: key?.musicalKey ?? features?.musical_key ?? null,
    camelot: key?.label ?? null,
    genres: track.genre ? [track.genre] : (features?.genres ?? []),
    artwork_url: match?.image ?? null,
    preview_url: match?.preview_url ?? null,
    duration_ms: track.durationSeconds != null ? Math.round(track.durationSeconds * 1000) : match?.duration_ms || null,
    popularity: match?.popularity || features?.popularity || null,
    release_date: match?.release_date ?? features?.release_date ?? (track.year ? String(track.year) : null),
    isrc: match?.isrc ?? null,
    sources,
    provider: own ? "rekordbox" : (features?.source ?? null),
  };
}
