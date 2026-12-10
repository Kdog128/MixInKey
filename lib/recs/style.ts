/**
 * Style matching: does a candidate sound like it belongs next to the seed?
 *
 * Evidence, strongest first: the same credited artist; an artist Last.fm
 * calls similar to the seed's artists; a shared specific genre tag ("tech
 * house"); a shared genre family (house, techno, garage…). Broad tags such as
 * "electronic" or "dance" never count, so Radiohead can't sneak in next to a
 * tech house record because both are tagged "electronic".
 */
import { foldText, splitArtists } from "@/lib/recs/normalize";

/** Tags too broad to say anything about a club record's style. */
const BROAD = new Set([
  "electronic",
  "electronica",
  "electro",
  "dance",
  "edm",
  "club",
  "club music",
  "music",
  "vocal",
  "vocals",
  "instrumental",
  "female vocalists",
  "male vocalists",
  "experimental",
  "alternative",
  "indie",
  "underground",
  "remix",
  "dj",
  "producer",
  "seen live",
]);

const FAMILIES: Array<[string, RegExp]> = [
  ["house", /\bhouse\b|\bchicago\b/],
  ["techno", /techno|\bminimal\b/],
  ["garage", /garage(?! rock| punk)|\bukg\b|2[ -]?step|bassline/],
  ["afro", /\bafro/],
  ["disco", /disco|\bfunk/],
  ["trance", /trance/],
  ["dnb", /drum (?:and|n|&) bass|\bdnb\b|jungle/],
  ["bass", /dubstep|\bbass music\b|riddim|\bbreaks?\b|breakbeat/],
  ["hiphop", /hip ?hop|\brap\b|\btrap\b|grime|drill/],
  ["rock", /rock|punk|metal|grunge|shoegaze/],
  ["pop", /\bpop\b|synthpop/],
  ["soul", /\br ?(?:and|&|n) ?b\b|\bsoul\b/],
  ["latin", /latin|reggaeton|dembow|cumbia|salsa|bachata/],
  ["ambient", /ambient|downtempo|chill ?out|lo ?fi/],
];

export function normalizeGenre(tag: string): string {
  return foldText(tag).replace(/-/g, " ");
}

const specific = (tags: string[]) => new Set(tags.map(normalizeGenre).filter((t) => t && !BROAD.has(t)));
const families = (tags: Set<string>) =>
  new Set(FAMILIES.flatMap(([family, pattern]) => ([...tags].some((t) => pattern.test(t)) ? [family] : [])));

export interface StyleProfile {
  title: string;
  /** Seed's credited artists, as written. */
  artists: string[];
  genres: string[];
  /** Last.fm similar artists of the seed's artists, with match 0–1. */
  similar: Array<{ name: string; match?: number; seed: string }>;
}

export interface StyleMatch {
  /** 0–1. */
  score: number;
  /** Why it fits, as a sentence for the reason line; null when there's no evidence. */
  evidence: string | null;
  /** The same, as a short tag to append to another reason ("tech house"). */
  label: string | null;
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

export function styleMatch(profile: StyleProfile, candidate: { artist: string; genres: string[] }): StyleMatch {
  const seedArtists = new Set(profile.artists.map(foldText));
  const credits = splitArtists(candidate.artist);
  const lead = credits[0] ?? candidate.artist;

  const shared = credits.find((a) => seedArtists.has(foldText(a)));
  if (shared) return { score: 1, evidence: `Also by ${shared}`, label: `also by ${shared}` };

  const similar = profile.similar
    .filter((s) => credits.some((a) => foldText(a) === foldText(s.name)))
    .reduce<StyleProfile["similar"][number] | undefined>((best, s) => (!best || (s.match ?? 0.5) > (best.match ?? 0.5) ? s : best), undefined);
  const artistScore = similar ? 0.5 + 0.5 * (similar.match ?? 0.5) : 0;

  const seedTags = specific(profile.genres);
  const candTags = specific(candidate.genres);
  const exact = [...candTags].filter((t) => seedTags.has(t));
  const familyHit = exact.length === 0 && [...families(candTags)].some((f) => families(seedTags).has(f));
  const genreScore = exact.length > 0 ? Math.min(1, 0.6 + 0.2 * (exact.length - 1)) : familyHit ? 0.45 : 0;

  if (artistScore >= genreScore && similar) {
    return { score: artistScore, evidence: `${lead} is close to ${similar.seed}'s sound`, label: `close to ${similar.seed}` };
  }
  if (exact.length > 0) {
    return { score: genreScore, evidence: `${titleCase(exact[0])}, like “${profile.title}”`, label: exact[0] };
  }
  if (familyHit) {
    const family = [...families(candTags)].find((f) => families(seedTags).has(f))!;
    return { score: genreScore, evidence: `Same ${family} lane as “${profile.title}”`, label: family };
  }
  return { score: 0, evidence: null, label: null };
}
