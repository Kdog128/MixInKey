/**
 * Which of a gig's tracks the DJ already owns: matches the files of a
 * scanned library (`scan.ts`) to target tracks (a set, a pool) by title,
 * artist and version credit. Pure; runs in the browser over the library
 * index, nothing is uploaded. Used by the gig page's "You own 32 of 50; 18 to
 * buy" library check.
 *
 * Rules (the same base-title-and-artist-word idea as `pickMatch` in
 * `lib/rekordbox/enrich.ts`, plus versions):
 * - Text is folded with `foldText` (case, accents, "&" = "and",
 *   punctuation); titles without Latin letters ("東京") fold to their
 *   lowercased letters instead of nothing.
 * - Titles split into a base and a version credit (`splitTitle`, or the
 *   `mix` field). "feat./ft./featuring X" and "(with X)" leave the base and
 *   count as artists.
 * - Base titles must be equal, ignoring a leading "the", or one must be the
 *   other plus trailing words when the shorter has at least two words; those
 *   trailing words then count as the longer one's version credit ("Move
 *   Your Body Extended Mix" is the main version, "Overtime Remix" never
 *   matches "Overtime").
 * - Artists must share a word (",", "&", "x", "and", "vs", "feat." lists all
 *   reduce to words; "DJ", "The", "Various Artists", "Unknown Artist" don't
 *   count), unless one side has no artist.
 * - Versions: `exact` when the folded credits are equal; `equivalent` when
 *   both are the main version (no credit, Original/Extended/Club/Main Mix,
 *   Album Version, a remaster) or the same named version with filler words
 *   aside ("Black Coffee Extended Remix" = "Remix by Black Coffee"); else
 *   `different` ("Radio Edit", "Dub", another remixer): you have another
 *   version, which doesn't count as owned.
 * - A target's best file: exact > equivalent > different, then titles from
 *   tags over filenames, then a BPM within 1 (or half/double) when both have
 *   one, then library order.
 *
 * Files are indexed by the first word of their base title, so 10 000 files ×
 * 100 targets costs one pass over the files plus a few comparisons per
 * target.
 *
 * Key exports: `matchLibrary`, `isOwned`, `MatchTarget`, `LibraryMatch`,
 * `VersionMatch`.
 */
import { foldText } from "@/lib/dig/text";
import { splitTitle } from "@/lib/library/filename";
import type { LibraryFile } from "@/lib/library/scan";

export interface MatchTarget {
  /** The track's id; opaque, the key of the result. */
  key: string;
  title: string;
  artist: string;
  /** Version credit when it's kept apart from the title (Rekordbox's Mix). */
  mix?: string | null;
  bpm?: number | null;
}

export type VersionMatch = "exact" | "equivalent" | "different";

export interface LibraryMatch {
  file: LibraryFile;
  version: VersionMatch;
}

const fold = (value: string) => foldText(value) || value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const FEATURING = /\s*[([](?:feat\.?|ft\.?|featuring|with)\s+([^()[\]]*)[)\]]|\s+(?:feat\.?|ft\.?|featuring)\s+(.*)$/gi;
const NOT_ARTISTS = new Set(["and", "feat", "ft", "featuring", "vs", "with", "the", "dj", "mc", "presents", "pres", "various", "artists", "unknown", "artist"]);
const VERSION_FILLER = new Set(["mix", "version", "original", "extended", "club", "main", "album", "remaster", "remastered", "by"]);

interface Entry {
  /** Base title words, a leading "the" dropped. */
  words: string[];
  /** Folded version credit, "" for none. */
  credit: string;
  artists: Set<string>;
}

function entry(title: string, artist: string, mix: string | null | undefined): Entry {
  const split = splitTitle(title);
  const featured: string[] = [];
  const base = split.title.replace(FEATURING, (_, grouped?: string, trailing?: string) => {
    featured.push(grouped ?? trailing ?? "");
    return "";
  });
  const words = fold(base).split(" ").filter(Boolean);
  if (words[0] === "the" && words.length > 1) words.shift();
  const artists = fold([artist, ...featured].join(" ")).split(" ").filter((w) => w.length > 1 && !NOT_ARTISTS.has(w));
  return { words, credit: fold(mix || split.mix || ""), artists: new Set(artists) };
}

/** A credit's identity: "" for the main version, else its distinctive words sorted ("remix" only when nothing else names it). */
function versionKey(credit: string): string {
  const words = credit
    .split(" ")
    .filter((w) => w && !VERSION_FILLER.has(w) && !/^\d{4}$/.test(w) && !/^[a-z]$/.test(w))
    .map((w) => (w === "rmx" ? "remix" : w));
  const named = words.filter((w) => w !== "remix");
  return [...new Set(named.length ? named : words)].sort().join(" ");
}

function compare(target: Entry, file: Entry): VersionMatch | null {
  if (target.artists.size && file.artists.size && ![...target.artists].some((w) => file.artists.has(w))) return null;
  const targetLonger = target.words.length > file.words.length;
  const [short, long] = targetLonger ? [file.words, target.words] : [target.words, file.words];
  if (!short.length || (short.length < long.length && short.length < 2) || short.some((w, i) => w !== long[i])) return null;
  const rest = long.slice(short.length).join(" ");
  const credit = (own: Entry, longer: boolean) => [longer ? rest : "", own.credit].filter(Boolean).join(" ");
  const a = credit(target, targetLonger);
  const b = credit(file, !targetLonger);
  if (a === b) return "exact";
  return versionKey(a) === versionKey(b) ? "equivalent" : "different";
}

const VERSION_RANK: Record<VersionMatch, number> = { exact: 0, equivalent: 1, different: 2 };

function bpmRank(a: number | null | undefined, b: number | null) {
  if (a == null || b == null) return 1;
  return [b, b * 2, b / 2].some((x) => Math.abs(a - x) <= 1) ? 0 : 2;
}

/** Each target's best file, or null when none matches; every target key is in the map. */
export function matchLibrary(targets: readonly MatchTarget[], files: readonly LibraryFile[]): Map<string, LibraryMatch | null> {
  const index = new Map<string, { file: LibraryFile; entry: Entry }[]>();
  for (const file of files) {
    const e = entry(file.title, file.artist, file.mix);
    const bucket = index.get(e.words[0]);
    if (bucket) bucket.push({ file, entry: e });
    else if (e.words.length) index.set(e.words[0], [{ file, entry: e }]);
  }
  const result = new Map<string, LibraryMatch | null>();
  for (const target of targets) {
    const t = entry(target.title, target.artist, target.mix);
    let best: { match: LibraryMatch; rank: number } | null = null;
    for (const { file, entry: f } of index.get(t.words[0]) ?? []) {
      const version = compare(t, f);
      if (!version) continue;
      const rank = VERSION_RANK[version] * 10 + (file.source === "tags" ? 0 : 3) + bpmRank(target.bpm, file.bpm);
      if (!best || rank < best.rank) best = { match: { file, version }, rank };
    }
    result.set(target.key, best?.match ?? null);
  }
  return result;
}

/** Owned: the exact version or an equivalent one ("you have another version" isn't). */
export const isOwned = (match: LibraryMatch | null | undefined) => match != null && match.version !== "different";
