/**
 * Song versions by title (pure): which part a release gives ("Song
 * (Acapella)" → acapella), whether two titles are the same song, and Beatport
 * searches for the versions worth buying.
 *
 * Used by `lib/mashups/providers.ts` and `find.ts`. Key exports:
 * `versionKind`, `songTitle`, `sameSong`, `WANTED_VERSIONS`,
 * `BEATPORT_VERSIONS`, `beatportSearch`.
 */
import { cleanTitle, foldText, primaryArtist, splitArtists } from "@/lib/recs/normalize";
import { PART_LABEL, type BeatportLink, type VersionKind, type Want } from "@/lib/mashups/model";

const KINDS: Array<[VersionKind, RegExp]> = [
  ["acapella", /\b(?:a\s?c?capp?ell?a|acapela)\b/i],
  ["vocal_mix", /\bvocal\s+(?:mix|version|edit|dub|club mix)\b/i],
  ["tool", /\b(?:dj\s+)?tools?\b|\bbeats?\s+(?:mix|version)\b/i],
  ["instrumental", /\binstrumental\b/i],
  ["dub", /\bdub(?:\s+mix)?\b/i],
];

/** The version credit of a title: bracketed groups and what follows " - ". */
const credits = (title: string) => [...title.matchAll(/[([]([^)\]]+)[)\]]|\s[-–—]\s(.+)$/g)].map((m) => m[1] ?? m[2]);

/** The part a release gives, from its version credit; null for an ordinary mix. */
export function versionKind(title: string): VersionKind | null {
  for (const credit of credits(title)) {
    const hit = KINDS.find(([, pattern]) => pattern.test(credit));
    if (hit) return hit[0];
  }
  return null;
}

/** The song a title is a version of, folded for comparison. */
export function songTitle(title: string): string {
  const bare = title.replace(/\s*[([][^)\]]+[)\]]|\s[-–—]\s.+$/g, (credit) => (KINDS.some(([, p]) => p.test(credit)) ? "" : credit));
  return foldText(cleanTitle(bare, { dropRemix: true }));
}

export function sameSong(a: { title: string; artist: string }, b: { title: string; artist: string }): boolean {
  if (songTitle(a.title) !== songTitle(b.title)) return false;
  const artists = new Set(splitArtists(a.artist).map(foldText));
  return splitArtists(b.artist).some((name) => artists.has(foldText(name)));
}

/** Versions that give the half the DJ is looking for. */
export const WANTED_VERSIONS: Record<Want, VersionKind[]> = {
  vocals: ["acapella", "vocal_mix"],
  instrumentals: ["instrumental", "tool", "dub"],
};

/** What to search Beatport for (it sells acapellas, vocal mixes and DJ tools as their own releases). */
export const BEATPORT_VERSIONS: Record<Want, VersionKind[]> = {
  vocals: ["acapella", "vocal_mix"],
  instrumentals: ["tool", "instrumental"],
};

export function beatportSearch(track: { title: string; artist: string }, want: Want): BeatportLink[] {
  const song = cleanTitle(track.title, { dropRemix: true });
  return BEATPORT_VERSIONS[want].map((kind) => ({
    kind,
    url: `https://www.beatport.com/search/tracks?q=${encodeURIComponent(`${primaryArtist(track.artist)} ${song} ${PART_LABEL[kind]}`)}`,
  }));
}
