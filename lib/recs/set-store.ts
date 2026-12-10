/**
 * DJ-set tracklists, stored once and found by any track in them. Rows live in
 * `dj_sets` (migration `20261209030000_recs_research.sql`), keyed by source
 * URL with a GIN-indexed `track_keys` array (`songKeys` of every track), so
 * "which sets contain this song" is one indexed query. Researched sets expire
 * after 30 days; pasted ones are kept. Without the table, or in mock mode,
 * sets live in memory for the instance.
 */
import { isMockMode } from "@/lib/recs/mock/providers";
import { songKeys, type DjSet } from "@/lib/recs/sets";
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
  for (const set of sets) memory.set(set.url, { ...set, keys: keysOf(set) });
  const rows = table();
  if (!rows) return;
  const now = Date.now();
  const { error } = await rows.upsert(
    sets.map((set) => ({
      url: set.url,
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
  const local = [...memory.values()].filter((set) => set.keys.some((k) => keys.includes(k)));
  const rows = table();
  if (!rows) return local.map(({ keys: _keys, ...set }) => set);

  const { data, error } = await rows
    .select("url, title, dj, played_on, notability, origin, tracks")
    .overlaps("track_keys", keys)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .limit(50);
  if (error) {
    noteError(error.message);
    return local.map(({ keys: _keys, ...set }) => set);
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
  return [...new Map([...local.map(({ keys: _keys, ...set }) => set), ...stored].map((s) => [s.url, s])).values()];
}
