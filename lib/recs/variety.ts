/**
 * Variety in a short list of picks: at most one track per artist, and every
 * third slot a labelled wildcard, so What's Next shows 2 safe picks and 1
 * wildcard. The wildcard is the best remaining pick found by a source not
 * already in the list ("discovered differently"), else the best one whose key
 * move differs from every pick so far (an energy drop after two same-key
 * picks: it takes the set somewhere else). It gets `wildcard: true` and its
 * reason starts with "Wildcard · ". With neither, the slot takes the next
 * best, unlabelled. `onePerArtist` is the same artist rule without wildcards,
 * for bench. Pure; used by `engine.ts`.
 */
import { foldText, splitArtists } from "@/lib/recs/normalize";

/** Every `WILDCARD_EVERY`th slot is a wildcard (What's Next: 2 safe + 1). */
export const WILDCARD_EVERY = 3;

interface Pick {
  artist: string;
  source: string;
  reason: string;
  compatibility?: { type: string };
}

/** Every credited artist of a pick, folded, so "MEDUZA" and "Meduza, Becky Hill" share one. */
const artistsOf = (pick: { artist: string }) => splitArtists(pick.artist).map(foldText);

/** The best pick per artist (by any credited artist), in rank order, with no wildcard: bench's list. */
export function onePerArtist<T extends { artist: string }>(ranked: readonly T[]): T[] {
  const seen = new Set<string>();
  return ranked.filter((pick) => {
    const artists = artistsOf(pick);
    if (artists.some((a) => seen.has(a))) return false;
    artists.forEach((a) => seen.add(a));
    return true;
  });
}

/**
 * `count` picks from `ranked` (best first): one per artist, with a wildcard in
 * every third slot. Each artist is represented by their best-ranked track, and
 * the wildcard is chosen among those: a weaker track by an artist doesn't
 * replace their best just to bring a new source (on the golden set that swaps
 * a liked pick for an unrated one).
 */
export function varied<T extends Pick>(ranked: readonly T[], count: number): Array<T & { wildcard?: true }> {
  const out: Array<T & { wildcard?: true }> = [];
  const left = onePerArtist(ranked);
  while (out.length < count && left.length > 0) {
    const slot = out.length + 1;
    const sources = new Set(out.map((p) => p.source));
    const moves = new Set(out.map((p) => p.compatibility?.type));
    const fresh =
      slot % WILDCARD_EVERY !== 0
        ? -1
        : [left.findIndex((p) => !sources.has(p.source)), left.findIndex((p) => p.compatibility && !moves.has(p.compatibility.type))].find((i) => i >= 0) ?? -1;
    if (fresh >= 0) {
      const [pick] = left.splice(fresh, 1);
      out.push({ ...pick, wildcard: true, reason: `Wildcard · ${pick.reason}` });
    } else {
      // Not a wildcard slot, or nothing new to offer: the next best, unlabelled.
      out.push(left.shift()!);
    }
  }
  return out;
}
