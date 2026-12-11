/**
 * Festival Match on the server: what the DJ's data says (taste profile,
 * played sets, never/always lists, favorites), what Last.fm says about the
 * lineup's artists, and festival pages researched through Perplexity.
 *
 * - `loadFestivalTaste` reads every source it can and treats a missing
 *   table (production before the cycle migrations) as empty, so a pasted
 *   lineup always scores against whatever exists — favorites at least.
 * - `artistFacts` asks Last.fm (`lib/lastfm.ts`, read-only) for each
 *   artist's tags and similar artists: the first `MAX_LOOKUPS` (60) distinct
 *   names, `CONCURRENCY` (6) at a time, cached in memory for a day — an
 *   empty answer only for `EMPTY_FACTS_TTL_MS` (10 min), since Last.fm's
 *   helpers can't tell an unknown artist from an outage. No
 *   `LASTFM_API_KEY` → no lookups (`lastfm: false`).
 * - `lookupFestival` reads a festival page's lineup: a succeeded lookup of
 *   the same page (`checkFestivalUrl`'s key, any visitor) from the last
 *   `DIG_CACHE_TTL_HOURS` is reused for free; otherwise the Dig caps must
 *   allow it (`digStatus`; lookups count against them, `lib/dig/caps.ts`).
 *   The spend is reserved before the search — a ledger row
 *   (`festival_lookups`, `searches: 1`) — and the caps re-checked with it
 *   counted, so concurrent lookups can't overspend; a reservation that can't
 *   be written stops the lookup. The row then records the outcome
 *   (failures included). It's removed when nothing went out: no key, or an
 *   open circuit refused the call locally. Without the ledger table it
 *   refuses (`needs_migration`): uncounted research would bypass the caps.
 * - `researchStatus` is the page's up-front read of the same rules.
 *
 * Used by `app/api/festival/**`. Key exports: `loadFestivalTaste`,
 * `artistFacts`, `factNames`, `lookupFestival`, `researchStatus`,
 * `clearArtistFacts`, `MAX_LOOKUPS`, `EMPTY_FACTS_TTL_MS`.
 */
import { createHash } from "node:crypto";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { digLimits, digStatus, researchUsage } from "@/lib/dig/caps";
import { PerplexityError, searchPerplexity } from "@/lib/dig/perplexity";
import { DigError, getTaste, type Db } from "@/lib/dig/store";
import { emptyLearned } from "@/lib/dig/taste";
import { foldText } from "@/lib/dig/text";
import type { FestivalTaste } from "@/lib/festival/affinity";
import { FESTIVAL_ERRORS, FestivalError, type FestivalErrorCode, type ResearchStatus } from "@/lib/festival/copy";
import { ampersandSides, type LineupAct } from "@/lib/festival/lineup";
import type { ArtistFacts } from "@/lib/festival/match";
import { festivalSearch, readFestivalAnswer, type FestivalPage } from "@/lib/festival/research";
import { GigStoreError } from "@/lib/gigs/store";
import { emptyGraveyard } from "@/lib/graveyard/model";
import { loadGraveyard } from "@/lib/graveyard/store";
import { providerAvailable } from "@/lib/http/backoff";
import { fetchLastFmArtistGenres, fetchLastFmSimilarArtists } from "@/lib/lastfm";
import { playedSets } from "@/lib/review/patterns-store";

export const MAX_LOOKUPS = 60;
const CONCURRENCY = 6;
const SIMILAR_LIMIT = 30;
const FACTS_TTL_MS = 24 * 60 * 60 * 1000;
const FACTS_CACHE_MAX = 2000;
const MAX_FAVORITES = 1000;

const missing = (err: unknown) => (err instanceof DigError || err instanceof GigStoreError) && err.code === "needs_migration";

async function orEmpty<T>(load: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await load();
  } catch (err) {
    if (missing(err)) return empty;
    throw err;
  }
}

async function favorites(db: Db, clientId: string): Promise<FestivalTaste["favorites"]> {
  const { data, error } = await db.from("favorites").select("artist, name").eq("client_id", clientId).limit(MAX_FAVORITES);
  if (error) {
    // Very old databases have no favorites.client_id; either way there's nothing to read.
    if (isMissingSchemaError(error)) return [];
    console.error("[festival] load favorites failed:", error.message);
    return [];
  }
  return ((data ?? []) as { artist: unknown; name: unknown }[]).flatMap((row) =>
    typeof row.artist === "string" && row.artist ? [{ artist: row.artist, name: typeof row.name === "string" ? row.name : null }] : []
  );
}

/** Everything Festival Match reads about the visitor; missing tables read as empty. */
export async function loadFestivalTaste(db: Db, clientId: string): Promise<FestivalTaste> {
  const [taste, sets, lists, favs] = await Promise.all([
    orEmpty(() => getTaste(db, clientId), { answers: {}, learned: emptyLearned(), quiz_completed_at: null }),
    orEmpty(async () => (await playedSets(db, clientId)).sets, []),
    orEmpty(() => loadGraveyard(db, clientId), emptyGraveyard()),
    favorites(db, clientId),
  ]);
  return { answers: taste.answers, learned: taste.learned, sets, lists, favorites: favs };
}

/** Artist names to look up, most useful first: every billed artist, then the sides of "&" billings. */
export function factNames(acts: readonly LineupAct[]): string[] {
  const names = new Map<string, string>();
  const add = (name: string) => {
    const key = foldText(name);
    if (key && !names.has(key)) names.set(key, name);
  };
  acts.forEach((act) => act.artists.forEach(add));
  acts.forEach((act) => act.artists.flatMap(ampersandSides).forEach(add));
  return [...names.values()];
}

/**
 * How long an empty answer (no tags, no similar artists) is trusted. Last.fm's
 * helpers (`lib/lastfm.ts`) answer [] for an unknown artist and for an outage
 * alike, so an empty answer is asked again after minutes, not a day.
 */
export const EMPTY_FACTS_TTL_MS = 10 * 60 * 1000;

const factsCache = new Map<string, { at: number; facts: ArtistFacts }>();

async function lookUp(name: string, now: number): Promise<ArtistFacts> {
  const key = foldText(name);
  const hit = factsCache.get(key);
  const empty = hit && hit.facts.genres.length === 0 && hit.facts.similar.length === 0;
  if (hit && now - hit.at < (empty ? EMPTY_FACTS_TTL_MS : FACTS_TTL_MS)) return hit.facts;
  // Last.fm is cooling down after a 429 (`lib/http/backoff.ts`): nothing known this time, and nothing cached.
  if (!providerAvailable("lastfm")) return { genres: [], similar: [] };
  const [genres, similar] = await Promise.all([fetchLastFmArtistGenres(name), fetchLastFmSimilarArtists(name, SIMILAR_LIMIT)]);
  const facts: ArtistFacts = { genres, similar };
  if (factsCache.size >= FACTS_CACHE_MAX) factsCache.delete(factsCache.keys().next().value!);
  factsCache.set(key, { at: now, facts });
  return facts;
}

/** Last.fm tags and similar artists for the first `MAX_LOOKUPS` names, keyed by folded name. */
export async function artistFacts(names: readonly string[], now = Date.now()): Promise<{ facts: Map<string, ArtistFacts>; lastfm: boolean }> {
  const facts = new Map<string, ArtistFacts>();
  if (!process.env.LASTFM_API_KEY?.trim()) return { facts, lastfm: false };
  const queue = names.slice(0, MAX_LOOKUPS);
  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const name = queue[next++];
      facts.set(foldText(name), await lookUp(name, now));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  return { facts, lastfm: true };
}

/** For tests: forget cached Last.fm facts. */
export const clearArtistFacts = () => factsCache.clear();

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** Throws `needs_migration` for a missing ledger, logs and throws anything else. */
function ledgerFail(error: { message?: string; code?: string }, context: string): never {
  if (isMissingSchemaError(error)) {
    warnMissingSchemaOnce("festival", error);
    throw new FestivalError("needs_migration");
  }
  console.error(`[festival] ${context} failed:`, error.message);
  throw new Error(`${context}: ${error.message}`);
}

/** A succeeded lookup of the page within the cache TTL (any visitor), or null. */
async function cachedPage(db: Db, hash: string, now: number): Promise<FestivalPage | null> {
  const ttl = digLimits().cacheTtlHours;
  const since = new Date(now - ttl * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("festival_lookups")
    .select("festival, created_at")
    .eq("url_hash", hash)
    .eq("status", "succeeded")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) ledgerFail(error, "festival cache");
  if (ttl === 0) return null;
  for (const row of (data ?? []) as { festival: Record<string, unknown> }[]) {
    const page = readFestivalAnswer(row.festival, Array.isArray(row.festival?.sources) ? (row.festival.sources as string[]) : []);
    if (page.acts.length > 0) return page;
  }
  return null;
}

/** Marks the spend before the search: a ledger row counted against the caps (`searches: 1`), or a thrown error. */
async function reserve(db: Db, row: { client_id: string; url: string; url_hash: string }): Promise<string> {
  const { data, error } = await db
    .from("festival_lookups")
    .insert({ ...row, status: "failed", error_code: "in_progress", searches: 1 })
    .select("id")
    .single();
  if (error) ledgerFail(error, "festival lookup reservation");
  return (data as { id: string }).id;
}

async function release(db: Db, id: string) {
  const { error } = await db.from("festival_lookups").delete().eq("id", id);
  if (error) console.error("[festival] release of an unused reservation failed:", error.message);
}

/** The reservation's outcome. It already counts against the caps, so a failed update only loses detail. */
async function settle(db: Db, id: string, outcome: { status: "succeeded" | "failed"; festival?: unknown; error_code?: string | null }) {
  const { error } = await db.from("festival_lookups").update({ error_code: null, ...outcome }).eq("id", id);
  if (error) console.error("[festival] record lookup failed:", error.message);
}

/** Answer-shaped JSON for the ledger, read back by `readFestivalAnswer`. */
const stored = (page: FestivalPage) => ({
  festival: { name: page.name, dates: page.dates, location: page.location },
  acts: page.acts.map(({ name, day, stage }) => ({ name, day, stage })),
  notes: page.notes,
  sources: page.sources,
});

const PERPLEXITY_CODES: Record<PerplexityError["code"], FestivalErrorCode> = {
  no_key: "no_key",
  timeout: "provider_timeout",
  rate_limited: "rate_limited",
  bad_response: "bad_response",
};

function pausedBy(code: string | null): FestivalErrorCode | null {
  return code === "no_key" || code === "cap_visitor" || code === "cap_global" ? code : null;
}

/** A festival page's lineup: cached, or one Perplexity search within the Dig caps. Throws `FestivalError`. */
export async function lookupFestival(db: Db, clientId: string, page: { url: string; key: string }, now = Date.now()): Promise<{ page: FestivalPage; cached: boolean }> {
  const hash = sha256(page.key);
  const cached = await cachedPage(db, hash, now);
  if (cached) return { page: cached, cached: true };

  let status;
  try {
    status = await digStatus(db, clientId, now);
  } catch (err) {
    if (missing(err)) throw new FestivalError("needs_migration");
    throw err;
  }
  const paused = pausedBy(status.code);
  if (paused) throw new FestivalError(paused);

  // Reserve first, then check: two lookups racing for the last allowance both
  // reserve, and at least one sees itself over the cap and backs out, so the
  // caps can't be overspent (at worst both back out).
  const id = await reserve(db, { client_id: clientId, url: page.url, url_hash: hash });
  let usage;
  try {
    usage = await researchUsage(db, clientId, now);
  } catch (err) {
    // Nothing was searched: the reservation mustn't count against today's caps.
    await release(db, id);
    if (missing(err)) throw new FestivalError("needs_migration");
    throw err;
  }
  const over = usage.global > usage.limits.global ? "cap_global" : usage.visitor > usage.limits.perVisitor ? "cap_visitor" : null;
  if (over) {
    await release(db, id);
    throw new FestivalError(over);
  }

  let found: FestivalPage;
  try {
    const answer = await searchPerplexity(festivalSearch(page.url));
    found = readFestivalAnswer(answer.data, answer.citations);
  } catch (err) {
    if (!(err instanceof PerplexityError)) {
      await settle(db, id, { status: "failed", error_code: "error" });
      throw err;
    }
    const code = PERPLEXITY_CODES[err.code];
    // Nothing went out (no key, or an open circuit refused it locally): nothing spent.
    if (!err.sent || code === "no_key") await release(db, id);
    else await settle(db, id, { status: "failed", error_code: code });
    throw new FestivalError(code);
  }
  if (found.acts.length === 0) {
    await settle(db, id, { status: "failed", error_code: "not_found", festival: stored(found) });
    throw new FestivalError("not_found", found.notes ? `${FESTIVAL_ERRORS.not_found.message} (${found.notes})` : undefined);
  }
  await settle(db, id, { status: "succeeded", festival: stored(found) });
  return { page: found, cached: false };
}

/** Whether the festival-page field works right now, and why not. */
export async function researchStatus(db: Db, clientId: string | null): Promise<ResearchStatus> {
  const off = (code: FestivalErrorCode): ResearchStatus => ({ paused: true, code, reason: FESTIVAL_ERRORS[code].message });
  try {
    const [status, ledger] = await Promise.all([digStatus(db, clientId), db.from("festival_lookups").select("id", { count: "exact", head: true }).limit(1)]);
    if (ledger.error) {
      if (isMissingSchemaError(ledger.error)) return off("needs_migration");
      throw new Error(ledger.error.message);
    }
    const paused = pausedBy(status.code);
    return paused ? off(paused) : { paused: false, code: null, reason: null };
  } catch (err) {
    if (missing(err)) return off("needs_migration");
    throw err;
  }
}
