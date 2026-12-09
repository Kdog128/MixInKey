/**
 * DJ-mix segment and mashup detection.
 *
 * Tracks lifted from DJ mixes ("… - Mixed", albums titled "… (DJ Mix)") and
 * mashups ("Title A / Title B") are poor lookup seeds: Last.fm has no data for
 * the segment, the BPM/key a provider reports may be the DJ's pitched version,
 * and the credit list mixes artists from several songs. `detectMixSegment`
 * flags them and splits out the original songs so callers can look those up.
 */
import { cleanTitle, splitArtists, straightenQuotes } from "@/lib/recs/normalize";

export interface OriginalSong {
  /** Song title as credited (remix kept), quotes straightened, versions stripped. */
  title: string;
  /** Remixer named in the title, tried first when searching for the original. */
  remixer: string | null;
}

export interface MixSegmentInfo {
  /** "- Mixed" suffix or an album named "(DJ Mix)". */
  isMixSegment: boolean;
  /** Two or more titles joined by "/". */
  isMashup: boolean;
  /** BPM/key from providers may describe the mixed or pitched edit. */
  lowConfidence: boolean;
  originals: OriginalSong[];
  /** Every credited artist, for per-artist genre and similarity lookups. */
  artists: string[];
}

const MIXED_SUFFIX = /\s[-–—]\s*mixed\s*$|[([]\s*mixed\s*[)\]]\s*$/i;
const DJ_MIX_ALBUM = /\(\s*(?:dj|continuous)\s*mix\s*\)|\[\s*(?:dj|continuous)\s*mix\s*\]/i;
const REMIXER = /[([]\s*([^)\]]+?)\s+(?:remix|rework|re-?edit|edit|bootleg|flip)\s*[)\]]/i;

/** "A / B" always; "A/B" only when both sides are multi-word, so "24/7" and "AC/DC" pass. */
function splitMashup(title: string): string[] {
  const spaced = title.split(/\s+\/\s+/);
  if (spaced.length > 1) return spaced;
  const tight = title.split("/");
  return tight.length > 1 && tight.every((part) => part.trim().includes(" ")) ? tight : [title];
}

export function detectMixSegment(track: {
  name: string;
  artist: string;
  album?: string | null;
}): MixSegmentInfo {
  const name = straightenQuotes(track.name);
  const isMixSegment = MIXED_SUFFIX.test(name) || DJ_MIX_ALBUM.test(track.album ?? "");
  const parts = splitMashup(cleanTitle(name)).map((part) => part.trim()).filter(Boolean);
  const isMashup = parts.length > 1;

  return {
    isMixSegment,
    isMashup,
    lowConfidence: isMixSegment || isMashup,
    originals: parts.map((part) => ({
      title: cleanTitle(part),
      remixer: part.match(REMIXER)?.[1]?.trim() ?? null,
    })),
    artists: splitArtists(track.artist),
  };
}
