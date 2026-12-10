/**
 * A gig's Prep state, stored in `gigs.prep` (jsonb, Phase 1's migration):
 * which hard transitions the DJ acknowledged, which tracks the last library
 * scan found, and the last export downloaded. Plus the tracks Prep looks
 * at: the gig's linked set when it has one (none while it fails to load),
 * else its pool, merged so a set track that's also in the pool keeps the
 * pool's confidence and preview.
 * Pure; client and server.
 *
 * `PATCH /api/gigs/[id]` takes `{ prep: GigPrepPatch }` and merges it into
 * the stored value key by key (`mergePrep`), so the export dialog and the
 * checklist can save without overwriting each other; acknowledgements go as
 * `acknowledge` / `unacknowledge` deltas.
 *
 * Key exports: `GigPrep`, `gigPrepPatchSchema`,
 * `GigPrepPatch`, `readPrep`, `mergePrep`, `transitionKey`, `PrepTrack`,
 * `PrepSubject`, `prepSubject`, `EXPORT_FORMATS`.
 */
import { z } from "zod";
import type { PoolTrack } from "@/lib/dig/model";
import type { SetlistTrack } from "@/lib/setlist";
import { normalizeTrack, trackKey, type Track } from "@/lib/track";

/** Every file the export dialog can download (`lib/export/`). */
export const EXPORT_FORMATS = ["rekordbox", "m3u8", "csv", "buylist-html", "buylist-csv"] as const;

const id = z.string().trim().min(1).max(300);
const when = z.iso.datetime({ offset: true });

const fields = {
  /** Hard transitions the DJ has looked at and is fine with, as `transitionKey`s. */
  acknowledged: z.array(id).max(300),
  /** `trackKey`s the last library scan found in the DJ's folder. */
  owned: z.array(id).max(1000),
  /** The last library scan: folder name, when, and what it found. */
  scanned: z.object({ folder: z.string().max(300), at: when, owned: z.int().min(0), total: z.int().min(0) }).nullable(),
  /** The last export downloaded. */
  exported: z.object({ format: z.enum(EXPORT_FORMATS), at: when }).nullable(),
};

export type GigPrep = { [K in keyof typeof fields]: z.infer<(typeof fields)[K]> };

/**
 * A partial update; `PATCH /api/gigs/[id]` merges it key by key. `acknowledge`
 * / `unacknowledge` add or remove transition keys on the stored list, so two
 * quick acknowledgements can't overwrite each other the way two full lists would.
 */
export const gigPrepPatchSchema = z
  .object({ ...fields, acknowledge: fields.acknowledged, unacknowledge: fields.acknowledged })
  .partial()
  .strict();
export type GigPrepPatch = z.infer<typeof gigPrepPatchSchema>;

const EMPTY_PREP: GigPrep = { acknowledged: [], owned: [], scanned: null, exported: null };
const MAX_ACKNOWLEDGED = 300;

/** A stored `gigs.prep` value; unreadable keys fall back to empty, never fail. */
export function readPrep(value: unknown): GigPrep {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const read = <K extends keyof GigPrep>(key: K): GigPrep[K] => {
    const parsed = fields[key].safeParse(raw[key]);
    return parsed.success ? (parsed.data as GigPrep[K]) : EMPTY_PREP[key];
  };
  return { acknowledged: read("acknowledged"), owned: read("owned"), scanned: read("scanned"), exported: read("exported") };
}

export function mergePrep(current: unknown, { acknowledge, unacknowledge, ...patch }: GigPrepPatch): GigPrep {
  const merged = { ...readPrep(current), ...patch };
  if (!acknowledge && !unacknowledge) return merged;
  const drop = new Set(unacknowledge);
  // The newest keys win when the list is full (an over-long list would read back as empty).
  const acknowledged = [...new Set([...merged.acknowledged, ...(acknowledge ?? [])])].filter((key) => !drop.has(key)).slice(-MAX_ACKNOWLEDGED);
  return { ...merged, acknowledged };
}

/** One transition, from the track before into the one after. */
export const transitionKey = (from: Pick<Track, "spotify_id" | "artist" | "title" | "mix">, to: Pick<Track, "spotify_id" | "artist" | "title" | "mix">) =>
  `${trackKey(from)}>${trackKey(to)}`;

export interface PrepTrack extends Track {
  /** `trackKey`: what ownership and acknowledgements refer to. */
  key: string;
  /** The pool row's id when the track is in the gig's pool (for saving a BPM/key fix). */
  poolRowId: string | null;
  inSet: boolean;
  inPool: boolean;
  /** Pool rows know whether a preview exists; set rows don't, so they're worth a try. */
  previewProvider: string | null;
}

export interface PrepSubject {
  /** What the checklist checks: the set when one is linked and has tracks, else the pool. */
  kind: "set" | "pool";
  /** In play order. */
  tracks: PrepTrack[];
  /** Set ∪ pool, set first: what the library match and the buy list cover. */
  all: PrepTrack[];
}

function fromPool(row: PoolTrack, inSet: boolean): PrepTrack {
  const { id: rowId, ...track } = row;
  return { ...track, key: trackKey(row), poolRowId: rowId, inSet, inPool: true, previewProvider: row.preview_provider ?? (row.preview_url ? "spotify" : null) };
}

function fromSet(row: SetlistTrack): PrepTrack | null {
  const track = normalizeTrack(row);
  return track ? { ...track, key: trackKey(track), poolRowId: null, inSet: true, inPool: false, previewProvider: null } : null;
}

/**
 * The gig's Prep tracks from its linked set (null when none) and pool. A set
 * that's linked but didn't load (`"failed"`) has no tracks to check: the
 * pool doesn't stand in for it, or the checklist could read as ready for
 * tracks that aren't in the set.
 */
export function prepSubject(set: readonly SetlistTrack[] | "failed" | null, pool: readonly PoolTrack[]): PrepSubject {
  if (set === "failed") return { kind: "set", tracks: [], all: pool.map((row) => fromPool(row, false)) };
  const poolById = new Map(pool.filter((t) => t.spotify_id).map((t) => [t.spotify_id!, t]));
  const setTracks = (set ?? []).flatMap((row) => {
    const inPool = row.spotify_id ? poolById.get(row.spotify_id) : undefined;
    if (!inPool) return fromSet(row) ?? [];
    const merged = fromPool(inPool, true);
    // The set's reading comes from the cache, the pool's from research; keep the pool's unless it has none.
    return { ...merged, bpm: merged.bpm ?? row.bpm, camelot: merged.camelot ?? row.camelot_label, musical_key: merged.musical_key ?? row.musical_key };
  });
  const inSet = new Set(setTracks.map((t) => t.key));
  const poolTracks = pool.map((row) => fromPool(row, false)).filter((t) => !inSet.has(t.key));
  return setTracks.length > 0
    ? { kind: "set", tracks: setTracks, all: [...setTracks, ...poolTracks] }
    : { kind: "pool", tracks: poolTracks, all: poolTracks };
}
