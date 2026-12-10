/**
 * Moving tracks between a gig's pool and bench, and the two invariants the
 * reaction routes and the research worker share: the pool stays at 50
 * (`topUpPool` fills it from the top of the bench) and the bench stays
 * ranked by Dig's preferences (`rankBench`). Server only.
 *
 * Key exports: `rankBench`, `topUpPool`, `moveToPool`, `moveToBench`,
 * `renumber`, `check`, `RankFields`.
 */
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { readBriefSettings } from "@/lib/dig/brief";
import { POOL_SIZE } from "@/lib/dig/model";
import { rankContext, rankTracks, type RankContext } from "@/lib/dig/rank";
import { benchRows, fail, getTaste, loadGig, poolRows, type Db } from "@/lib/dig/store";
import { loadGraveyard } from "@/lib/graveyard/store";

type Row = Record<string, unknown>;

/** Columns a row keeps when it moves between pool and bench. */
const SHARED = [
  "spotify_id", "isrc", "title", "artist", "mix", "album", "bpm", "musical_key", "camelot", "energy", "danceability",
  "genres", "year", "release_date", "duration_ms", "popularity", "artwork_url", "preview_url", "preview_provider",
  "sources", "provider_data", "confidence", "confidence_score", "reason", "note", "is_wildcard",
];
const shared = (row: Row) => Object.fromEntries(SHARED.map((column) => [column, row[column] ?? null]));

export async function check<T>(promise: PromiseLike<{ data: T; error: { code?: string; message: string } | null }>, context: string): Promise<T> {
  const { data, error } = await promise;
  if (error) fail(error, context);
  return data;
}

/** What a reorder may write besides `position`: the bench's ranking. */
export type RankFields = { rank_score?: unknown; rank_reason?: unknown };

/**
 * Gives `rows` positions 0…n−1 in the given order, writing only `position`
 * (and `ranks`' fields), so a lock, reading or removal that landed after the
 * rows were read isn't undone and a removed row isn't re-inserted. One
 * statement (`dig_renumber`), so overlapping reorders end as one of them;
 * before that migration, one update per moved row.
 */
export async function renumber(db: Db, table: "gig_pool_tracks" | "gig_bench_tracks", clientId: string, rows: Row[], ranks: (row: Row) => RankFields = () => ({})) {
  if (rows.length === 0) return;
  const order = rows.map((row, position) => ({ id: String(row.id), position, ...ranks(row) }));
  const { error } = await db.rpc("dig_renumber", { p_table: table, p_client_id: clientId, p_rows: order });
  if (!error) return;
  if (!isMissingSchemaError(error)) fail(error, `reorder ${table}`);
  warnMissingSchemaOnce("dig_renumber", error);
  const moved = order.filter((entry, i) => rows[i].position !== entry.position || "rank_score" in entry || "rank_reason" in entry);
  await Promise.all(moved.map(({ id, ...patch }) => check(db.from(table).update(patch).eq("id", id).eq("client_id", clientId), `reorder ${table}`)));
}

/** Re-ranks the bench with the gig's current taste and brief; returns its size. */
export async function rankBench(db: Db, clientId: string, gigId: string, ctx?: RankContext): Promise<number> {
  const rows = await benchRows(db, clientId, gigId);
  if (rows.length === 0) return 0;
  let context = ctx;
  if (!context) {
    const [gig, taste, graveyard] = await Promise.all([loadGig(db, clientId, gigId), getTaste(db, clientId), loadGraveyard(db, clientId)]);
    context = rankContext(taste.answers, taste.learned, readBriefSettings(gig.brief_settings), graveyard);
  }
  const ranked = rankTracks(
    rows.map((row) => ({ ...row, artist: String(row.artist), genres: (row.genres as string[]) ?? [], popularity: row.popularity == null ? null : Number(row.popularity) })),
    context
  );
  await renumber(db, "gig_bench_tracks", clientId, ranked as Row[], (row) => ({ rank_score: row.rank_score, rank_reason: row.rank_reason }));
  return ranked.length;
}

export async function moveToPool(db: Db, clientId: string, gigId: string, bench: Row, position: number): Promise<Row> {
  await check(db.from("gig_bench_tracks").delete().eq("id", String(bench.id)).eq("client_id", clientId).select("id"), "take from bench");
  const inserted = await check(
    db.from("gig_pool_tracks").insert({ client_id: clientId, gig_id: gigId, ...shared(bench), position }).select("*").single(),
    "add to pool"
  );
  return inserted as Row;
}

export async function moveToBench(db: Db, clientId: string, gigId: string, pool: Row, origin: string): Promise<void> {
  await check(db.from("gig_pool_tracks").delete().eq("id", String(pool.id)).eq("client_id", clientId).select("id"), "take from pool");
  await check(
    db.from("gig_bench_tracks").insert({ client_id: clientId, gig_id: gigId, ...shared(pool), position: 0, origin, rank_score: null, rank_reason: "Moved from the pool" }),
    "add to bench"
  );
}

/** Fills the pool back to 50 from the top of the bench; returns how many moved. */
export async function topUpPool(db: Db, clientId: string, gigId: string): Promise<number> {
  const [pool, bench] = await Promise.all([poolRows(db, clientId, gigId), benchRows(db, clientId, gigId)]);
  const moves = bench.slice(0, Math.max(0, POOL_SIZE - pool.length));
  let position = pool.reduce((max, row) => Math.max(max, Number(row.position) + 1), 0);
  for (const row of moves) await moveToPool(db, clientId, gigId, row, position++);
  return moves.length;
}

