/**
 * Duplicate detection and merging for `tracks_cache`.
 *
 * Two rows are the same recording when they share an ISRC, or when their
 * titles match once versions are stripped ("Extended Mix", "Radio Edit",
 * "feat." credits; remixes stay distinct) and they share a credited artist.
 * A merge keeps the best row, fills its gaps from the others, and points the
 * others at it with `canonical_id`. Rows are never deleted: other tables may
 * reference them.
 */
import { cleanTitle, foldText, straightenQuotes, versionRank } from "@/lib/recs/normalize";
import { hasBpmKey, isSpotifyId, type CacheRow } from "./schema";

/** VIP and dub mixes are different records to a DJ, though `cleanTitle` strips them like edit names. */
const DISTINCT_MIXES = ["vip", "dub"];

const words = (text: string, word: string) => text.split(" ").filter((w) => w === word).length;

/**
 * Title with versions and feat. credits stripped, folded for comparison. A VIP
 * or dub qualifier that `cleanTitle` stripped is kept as a tag, so "X (VIP)"
 * stays apart from "X"; the same word in the song's own name ("Dub Be Good To
 * Me") isn't a qualifier.
 */
export function titleKey(title: string): string {
  const clean = foldText(cleanTitle(title));
  const raw = foldText(title);
  const mixes = DISTINCT_MIXES.filter((mix) => words(raw, mix) > words(clean, mix));
  return mixes.length ? `${clean} [${mixes.join(" ")}]` : clean;
}

/** Every credited name, split on commas, "&", " x ", feat./with. */
export function artistTokens(artist: string): Set<string> {
  return new Set(
    straightenQuotes(artist)
      .split(/\s*,\s*|\s+(?:&|and|x|vs\.?|feat\.?|ft\.?|featuring|with)\s+/i)
      .map(foldText)
      .filter(Boolean)
  );
}

/**
 * Same ISRC, or the same title (versions stripped) with a credited artist in
 * common. Different ISRCs don't keep two rows apart: the radio edit and the
 * extended mix of one song have different ISRCs, and the cache keeps one
 * canonical version per song.
 */
export function sameRecording(
  a: { title: string; artist: string; isrc?: string | null },
  b: { title: string; artist: string; isrc?: string | null }
): boolean {
  if (a.isrc && b.isrc && a.isrc.toUpperCase() === b.isrc.toUpperCase()) return true;
  if (titleKey(a.title) !== titleKey(b.title)) return false;
  const theirs = artistTokens(b.artist);
  return [...artistTokens(a.artist)].some((name) => theirs.has(name));
}

/** Lookup of known recordings by ISRC and by title + any shared artist. */
export class RecordingIndex<T> {
  private byIsrc = new Map<string, T>();
  private byTitle = new Map<string, Array<{ artists: Set<string>; value: T }>>();

  add(track: { title: string; artist: string; isrc?: string | null }, value: T): void {
    if (track.isrc) this.byIsrc.set(track.isrc.toUpperCase(), value);
    const key = titleKey(track.title);
    const list = this.byTitle.get(key) ?? [];
    list.push({ artists: artistTokens(track.artist), value });
    this.byTitle.set(key, list);
  }

  find(track: { title: string; artist: string; isrc?: string | null }): T | undefined {
    const byIsrc = track.isrc ? this.byIsrc.get(track.isrc.toUpperCase()) : undefined;
    if (byIsrc !== undefined) return byIsrc;
    const artists = artistTokens(track.artist);
    return this.byTitle.get(titleKey(track.title))?.find((entry) => [...entry.artists].some((a) => artists.has(a)))?.value;
  }
}

/** Higher is the better row to keep. */
export function rowScore(row: CacheRow): number {
  return (
    (hasBpmKey(row) ? 8 : 0) +
    (isSpotifyId(row.spotify_id) ? 4 : 0) +
    (row.confidence === "high" ? 2 : 0) +
    (row.genres?.length ? 1 : 0) +
    (row.artwork_url ? 1 : 0) +
    (row.release_date ? 0.5 : 0) -
    0.5 * versionRank(row.title ?? "") +
    (row.popularity ?? 0) / 1000
  );
}

const label = (row: CacheRow) => ({ title: row.title ?? "", artist: row.artist ?? "", isrc: row.isrc });

/** Groups of two or more rows that are the same recording, ignoring rows already merged. */
export function duplicateGroups(rows: CacheRow[]): CacheRow[][] {
  const live = rows.filter((row) => !row.canonical_id && row.title && row.artist);
  const parent = live.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const byTitle = new Map<string, number[]>();
  const byIsrc = new Map<string, number>();
  live.forEach((row, i) => {
    const isrc = row.isrc?.toUpperCase();
    if (isrc) {
      const seen = byIsrc.get(isrc);
      if (seen != null) parent[root(i)] = root(seen);
      else byIsrc.set(isrc, i);
    }
    const key = titleKey(row.title!);
    for (const j of byTitle.get(key) ?? []) {
      if (sameRecording(label(row), label(live[j]))) parent[root(i)] = root(j);
    }
    byTitle.set(key, [...(byTitle.get(key) ?? []), i]);
  });
  const groups = new Map<number, CacheRow[]>();
  live.forEach((row, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), row]));
  return [...groups.values()].filter((group) => group.length > 1);
}

export interface MergePlan {
  keep: string;
  /** Rows to point at `keep` with `canonical_id`. */
  duplicates: string[];
  /** Gaps in the kept row filled from the duplicates. */
  patch: Partial<CacheRow>;
}

/** Facts about the song, fine to take from any version. */
const SONG_FIELDS = ["artwork_url", "release_date", "popularity", "label"] as const;
/** Facts about one version (an extended mix's ISRC, length and Deezer copy aren't the radio edit's). */
const VERSION_FIELDS = ["isrc", "deezer_id", "duration_ms"] as const;

/** Same version: the same title as credited once quotes, case and punctuation are folded ("DON’T" = "DON'T"). */
const sameVersion = (a: CacheRow, b: CacheRow) => foldText(a.title ?? "") === foldText(b.title ?? "");

export function planMerge(group: CacheRow[]): MergePlan {
  // BPM/key first, whatever else the other rows have: the patch never copies BPM/key, and a kept row
  // without them would take the recording out of the pool.
  const [keep, ...rest] = [...group].sort((a, b) => Number(hasBpmKey(b)) - Number(hasBpmKey(a)) || rowScore(b) - rowScore(a));
  const patch: Partial<CacheRow> = {};
  for (const field of [...SONG_FIELDS, ...VERSION_FIELDS]) {
    if (keep[field] != null && keep[field] !== "") continue;
    const versionOnly = (VERSION_FIELDS as readonly string[]).includes(field);
    const donor = rest.find((row) => row[field] != null && row[field] !== "" && (!versionOnly || sameVersion(keep, row)));
    if (donor) Object.assign(patch, { [field]: donor[field] });
  }
  if (!keep.genres?.length) {
    const genres = [...new Set(rest.flatMap((row) => row.genres ?? []))];
    if (genres.length) patch.genres = genres;
  }
  return { keep: keep.spotify_id, duplicates: rest.map((row) => row.spotify_id), patch };
}
