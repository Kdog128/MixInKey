/**
 * DJ-set tracklists, stored once and found by any track in them. Rows live in
 * `dj_sets` (migration `20261209030000_recs_research.sql`), keyed by source
 * URL with a GIN-indexed `track_keys` array (`songKeys` of every track), so
 * "which sets contain this song" is one indexed query. Researched sets expire
 * after 30 days; pasted ones are kept. Without the table, or in mock mode,
 * sets live in memory for the instance.
 *
 * Research reads a window of a page (the song and a few tracks either side),
 * so each window gets its own row (`<url>#mixinkey-window=<digest>`): a window
 * never replaces another window of the same set, nor a tracklist someone
 * pasted from that page. Reads return one set per page under the page's own
 * URL: the pasted one when there is one, else the windows that hold the song
 * joined at it (the longer run before it, then the longer run after) when
 * they agree on the tracks around it; when they don't (a song played twice),
 * the window with more tracks after the song, intact.
 */
import { createHash } from "node:crypto";
import { isMockMode } from "@/lib/recs/mock/providers";
import { songKeys, type DjSet, type SetTrack } from "@/lib/recs/sets";
import { createSupabaseServerClient } from "@/lib/supabase";

const TABLE = "dj_sets";
const RESEARCH_TTL_MS = 30 * 86_400_000;

const memory = new Map<string, DjSet & { keys: string[] }>();
let tableMissing = false;

export function resetSetStore(): void {
  memory.clear();
  tableMissing = false;
}

const keysOf = (set: DjSet) => [...new Set(set.tracks.flatMap((t) => songKeys(t.title, t.artist)))];

const WINDOW = "#mixinkey-window=";

/** Where a set is stored: its URL, or for a researched window, the URL plus the window's digest. */
const storageKey = (set: DjSet) =>
  set.origin === "research" ? `${set.url}${WINDOW}${createHash("sha256").update(keysOf(set).join("\n")).digest("hex").slice(0, 12)}` : set.url;

/** Where the song (any of its `keys`) sits in `set`, or −1. */
const indexOf = (set: DjSet, keys: string[]) => set.tracks.findIndex((t) => songKeys(t.title, t.artist).some((k) => keys.includes(k)));

const sameSong = (x: SetTrack, y: SetTrack) => {
  const keys = songKeys(y.title, y.artist);
  return songKeys(x.title, x.artist).some((k) => keys.includes(k));
};

/** Whether `a` around `ia` and `b` around `ib` are the same stretch of the set: the same song there, and every track both windows have on either side matches. */
function agree(a: DjSet, ia: number, b: DjSet, ib: number): boolean {
  if (!sameSong(a.tracks[ia], b.tracks[ib])) return false;
  for (let d = 1; ia - d >= 0 && ib - d >= 0; d++) if (!sameSong(a.tracks[ia - d], b.tracks[ib - d])) return false;
  for (let d = 1; ia + d < a.tracks.length && ib + d < b.tracks.length; d++) if (!sameSong(a.tracks[ia + d], b.tracks[ib + d])) return false;
  return true;
}

/**
 * Two windows of one page that both hold the song, joined at it (the longer
 * run before it, then the longer run after) when they're the same stretch of
 * the set; otherwise the one with more tracks after the song, intact.
 */
function joinAt(a: DjSet, b: DjSet, keys: string[]): DjSet {
  const [ia, ib] = [indexOf(a, keys), indexOf(b, keys)];
  if (ia < 0 || ib < 0) return ia < 0 ? b : a;
  const [afterA, afterB] = [a.tracks.length - ia, b.tracks.length - ib];
  if (!agree(a, ia, b, ib)) return afterB > afterA ? b : a;
  const before = ia >= ib ? a.tracks.slice(0, ia) : b.tracks.slice(0, ib);
  const after = afterA >= afterB ? a.tracks.slice(ia) : b.tracks.slice(ib);
  return { ...a, tracks: [...before, ...after] };
}

/** One set per page, under the page's own URL: the pasted one over research windows, and windows joined at the song. */
function onePerPage(sets: DjSet[], keys: string[]): DjSet[] {
  const pages = new Map<string, DjSet>();
  for (const set of sets) {
    const url = set.url.split(WINDOW)[0];
    const seen = pages.get(url);
    if (!seen || (seen.origin === "research" && set.origin === "pasted")) pages.set(url, { ...set, url });
    else if (seen.origin === "research" && set.origin === "research") pages.set(url, joinAt(seen, { ...set, url }, keys));
  }
  return [...pages.values()];
}

function table() {
  if (tableMissing || isMockMode()) return null;
  return createSupabaseServerClient()?.from(TABLE) ?? null;
}

function noteError(message: string): void {
  if (/does not exist|schema cache|relation/i.test(message)) {
    tableMissing = true;
    console.warn(`[recs/sets] ${TABLE} is missing; keeping sets in memory until the migration is applied`);
  } else {
    console.warn("[recs/sets] Supabase error:", message);
  }
}

interface SetRow {
  url: string;
  title: string;
  dj: string | null;
  played_on: string | null;
  notability: number;
  origin: DjSet["origin"];
  tracks: DjSet["tracks"];
}

export async function saveSets(sets: DjSet[]): Promise<void> {
  if (sets.length === 0) return;
  for (const set of sets) memory.set(storageKey(set), { ...set, url: storageKey(set), keys: keysOf(set) });
  const rows = table();
  if (!rows) return;
  const now = Date.now();
  const { error } = await rows.upsert(
    sets.map((set) => ({
      url: storageKey(set),
      title: set.title,
      dj: set.dj,
      played_on: set.date,
      notability: set.notability,
      origin: set.origin,
      tracks: set.tracks,
      track_keys: keysOf(set),
      added_at: new Date(now).toISOString(),
      expires_at: set.origin === "research" ? new Date(now + RESEARCH_TTL_MS).toISOString() : null,
    })),
    { onConflict: "url" }
  );
  if (error) noteError(error.message);
}

/** Every stored set that contains the song. */
export async function findSetsWithSong(title: string, artist: string): Promise<DjSet[]> {
  const keys = songKeys(title, artist);
  if (keys.length === 0) return [];
  const local = [...memory.values()].filter((set) => set.keys.some((k) => keys.includes(k))).map(({ keys: _keys, ...set }) => set);
  const rows = table();
  if (!rows) return onePerPage(local, keys);

  const { data, error } = await rows
    .select("url, title, dj, played_on, notability, origin, tracks")
    .overlaps("track_keys", keys)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .limit(50);
  if (error) {
    noteError(error.message);
    return onePerPage(local, keys);
  }
  const stored = ((data ?? []) as SetRow[]).map((row) => ({
    url: row.url,
    title: row.title,
    dj: row.dj,
    date: row.played_on,
    notability: row.notability,
    origin: row.origin,
    tracks: row.tracks,
  }));
  return onePerPage([...stored, ...local], keys);
}
