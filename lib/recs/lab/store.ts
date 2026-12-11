/**
 * The golden set, its ratings and score history: `recs_golden_seeds`,
 * `recs_golden_ratings` and `recs_golden_runs` (migration
 * `20261210010000_recs_golden.sql`). Without the tables the seeds come from
 * `GOLDEN_SEEDS` and ratings and runs live in memory for the instance. Mock
 * mode uses the fixture seeds and starts from `MOCK_GOLDEN_RATINGS`.
 */
import {
  GOLDEN_SEEDS,
  MOCK_GOLDEN_RATINGS,
  MOCK_GOLDEN_SEEDS,
  type GoldenRating,
  type GoldenScore,
  type GoldenSeed,
} from "@/lib/recs/lab/golden";
import { isMockMode } from "@/lib/recs/mock/providers";
import { createSupabaseServerClient } from "@/lib/supabase";

export interface GoldenRun {
  engine: string;
  score: number;
  liked: number;
  disliked: number;
  unrated: number;
  seeds: number;
  ran_at: string;
}

const memory = { ratings: new Map<string, GoldenRating>(), runs: [] as GoldenRun[], seeded: false };
let tablesMissing = false;

export function resetGoldenStore(): void {
  memory.ratings.clear();
  memory.runs.length = 0;
  memory.seeded = false;
  tablesMissing = false;
}

const keyOf = (r: Pick<GoldenRating, "seed_id" | "pick_key">) => `${r.seed_id}::${r.pick_key}`;

function db() {
  if (tablesMissing || isMockMode()) return null;
  return createSupabaseServerClient();
}

/** Whether a Supabase error means the lab tables aren't there yet (then memory stands in); logs it either way. */
function tablesAreMissing(message: string): boolean {
  if (/does not exist|schema cache|relation/i.test(message)) {
    tablesMissing = true;
    console.warn("[recs/lab] Golden-set tables missing; keeping ratings in memory until the migration is applied");
    return true;
  }
  console.warn("[recs/lab] Supabase error:", message);
  return false;
}

/**
 * A read or write that failed for any reason but missing tables: an error the
 * caller must see. Memory only stands in for tables that don't exist yet; it
 * never holds what the tables hold, so it can't answer for a failed read.
 */
export class GoldenStoreError extends Error {}

function checkWrite(error: { message: string } | null, what: string): void {
  if (error && !tablesAreMissing(error.message)) throw new GoldenStoreError(`Couldn't save the ${what}.`);
}

function checkRead(error: { message: string }, what: string): void {
  if (!tablesAreMissing(error.message)) throw new GoldenStoreError(`Couldn't load the ${what}.`);
}

function seedMemory(): void {
  if (memory.seeded) return;
  memory.seeded = true;
  if (isMockMode()) for (const r of MOCK_GOLDEN_RATINGS) memory.ratings.set(keyOf(r), r);
}

/**
 * The golden seeds in lab order: the table's rows, or `GOLDEN_SEEDS` until it
 * exists (or while it's empty). Throws `GoldenStoreError` if it can't be read:
 * seeds the owner added to it would be missing, and scoring would drop them.
 */
export async function listSeeds(): Promise<GoldenSeed[]> {
  if (isMockMode()) return MOCK_GOLDEN_SEEDS;
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase
      .from("recs_golden_seeds")
      .select("id, title, artist, genre, spotify_id, paired_with")
      .order("position");
    if (!error && data?.length) {
      return data.map(({ spotify_id, paired_with, ...seed }) => ({
        ...seed,
        ...(spotify_id ? { spotify_id } : {}),
        ...(paired_with ? { paired_with } : {}),
      })) as GoldenSeed[];
    }
    if (error) checkRead(error, "golden seeds");
  }
  return GOLDEN_SEEDS;
}

/** Every 👍/👎. Throws `GoldenStoreError` if the database can't be read (scoring without them would save a wrong score). */
export async function listRatings(): Promise<GoldenRating[]> {
  seedMemory();
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase
      .from("recs_golden_ratings")
      .select("seed_id, pick_key, pick_spotify_id, pick_name, pick_artist, rating");
    if (!error) return (data ?? []) as GoldenRating[];
    checkRead(error, "ratings");
  }
  return [...memory.ratings.values()];
}

/** Save a 👍/👎, or clear it with `rating: 0`. Throws `GoldenStoreError` if the database refuses it. */
export async function saveRating(rating: Omit<GoldenRating, "rating"> & { rating: 1 | -1 | 0 }): Promise<void> {
  seedMemory();
  if (rating.rating === 0) memory.ratings.delete(keyOf(rating));
  else memory.ratings.set(keyOf(rating), rating as GoldenRating);
  const supabase = db();
  if (!supabase) return;
  const table = supabase.from("recs_golden_ratings");
  const { error } =
    rating.rating === 0
      ? await table.delete().eq("seed_id", rating.seed_id).eq("pick_key", rating.pick_key)
      : await table.upsert({ ...rating, rated_at: new Date().toISOString() }, { onConflict: "seed_id,pick_key" });
  checkWrite(error, "rating");
}

export async function saveRun(engine: string, score: GoldenScore): Promise<GoldenRun> {
  const run: GoldenRun = {
    engine,
    score: score.score,
    liked: score.liked,
    disliked: score.disliked,
    unrated: score.unrated,
    seeds: score.seeds,
    ran_at: new Date().toISOString(),
  };
  memory.runs.unshift(run);
  const supabase = db();
  if (supabase) {
    const { error } = await supabase.from("recs_golden_runs").insert({ ...run, details: score.perSeed });
    checkWrite(error, "score");
  }
  return run;
}

/** The latest scores, newest first. Throws `GoldenStoreError` if the database can't be read. */
export async function listRuns(limit = 10): Promise<GoldenRun[]> {
  const supabase = db();
  if (supabase) {
    const { data, error } = await supabase
      .from("recs_golden_runs")
      .select("engine, score, liked, disliked, unrated, seeds, ran_at")
      .order("ran_at", { ascending: false })
      .limit(limit);
    if (!error) return (data ?? []) as GoldenRun[];
    checkRead(error, "scores");
  }
  return memory.runs.slice(0, limit);
}
