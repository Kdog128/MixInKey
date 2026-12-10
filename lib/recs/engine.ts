/**
 * One entry point for every recommendation in MixInKey.
 *
 * ```ts
 * const { tracks, sourcesUsed, notes } = await getRecommendations({
 *   seeds: [{ spotify_id, name, artist, camelot: "8A", bpm: 126 }],
 *   context: { energy: "up", popularity: 40, pairedWith },
 *   mode: "next",
 *   count: 3,
 * });
 * ```
 *
 * Modes:
 * - `next`: tracks that mix out of the last seed (What's Next): one per
 *   artist, 2 safe picks and a labelled wildcard per 3 (`variety.ts`).
 *   Neither the pair nor the set so far comes back in any release: they're
 *   left out by song as well as by Spotify id.
 * - `bridge`: tracks that mix out of `seeds[0]` and into `seeds[1]` (Bridge tracks).
 * - `set`: the next track for a set; `context.setSoFar` is excluded and the
 *   previous seed is treated as the paired track.
 * - `bench`: backups for a set, mixing with any of the last 3 seeds; a track
 *   that fits several seeds ranks higher.
 *
 * Every source runs in parallel inside `budgetMs` (`next-track.ts`), and
 * every pick is verified (on Spotify, a real release, a BPM and key that mix,
 * the seed's style) and ranked by one blended score (`blendScore`: style, key,
 * BPM fit and energy direction, the sources' evidence, the popularity slider).
 * With `context.personal`, the DJ's 🔥/🧊 lift picks after the bar and drop
 * 🧊'd songs (`personal.ts`), AI picks included, by song, artist and style. AI picks (`agent/`) join the blend from cache for free; a fresh agent run
 * happens only when `sources` includes `"agent"`, and counts against its caps.
 */
import { agentRecommend, cachedAgentPicks, type AgentRequest } from "@/lib/recs/agent/run";
import {
  inBlocked,
  recommendNextTracks,
  sameRecording,
  songsIn,
  SOURCE_BUDGET_MS,
  SOURCE_PRIORITY,
  styleTags,
  type BlendContext,
  type NextTrackOutcome,
  type NextTrackPick,
  type NextTrackSeed,
  type NextTrackSource,
  type PairedTrack,
} from "@/lib/recs/next-track";
import { trackKey } from "@/lib/recs/normalize";
import { hasSignals, personalLift, type PersonalSignals } from "@/lib/recs/personal";
import { onePerArtist, varied } from "@/lib/recs/variety";
import type { Defer, RecsProviders } from "@/lib/recs/providers";

export type RecsMode = "next" | "bridge" | "set" | "bench";
export type RecsSource = NextTrackSource;

export interface RecsContext extends BlendContext {
  /** Tracks already played, in order (set and bench modes exclude them). */
  setSoFar?: Array<{ spotify_id: string; name?: string; artist?: string }>;
  /** Genres or artists the DJ leans towards (passed to AI picks). */
  taste?: string[];
  /** The other track of a comparison: never suggested, nor any song mashed into it. */
  pairedWith?: PairedTrack | null;
  exclude?: string[];
  /** Re-roll: look wider (more Last.fm breadth, looser BPM). */
  widen?: boolean;
  /** A signed-in DJ's Spotify token, for their own playlists. */
  userToken?: string | null;
  /** Who's asking, for AI-pick caps (an IP or client id). */
  visitorKey?: string;
  /** The DJ's 🔥/🧊 and learned taste (`personal.ts`): reorders verified picks, drops 🧊'd songs. */
  personal?: PersonalSignals | null;
}

export interface RecsRequest {
  seeds: NextTrackSeed[];
  context?: RecsContext;
  mode: RecsMode;
  count?: number;
  /** Only these sources; `"agent"` also allows a fresh (capped) AI run. */
  sources?: RecsSource[];
}

export interface RankedTrack extends NextTrackPick {
  score: number;
  sources: RecsSource[];
  /** The list's wildcard: found by a source the safe picks don't use (`variety.ts`). */
  wildcard?: boolean;
}

export interface RecsResult {
  tracks: RankedTrack[];
  /** Every source that found a returned track (not just each one's strongest), in priority order. */
  sourcesUsed: RecsSource[];
  notes: string[];
  /** Why there are no tracks, when there are none. */
  empty: NextTrackOutcome["empty"];
  /** What the engine made of the (last) seed: DJ-mix segment, mashup, originals. */
  seed: NextTrackOutcome["seed"] | null;
}

export interface RecsOptions {
  providers: RecsProviders;
  /** How long sources may take (ms); slower ones are left out. */
  budgetMs?: number;
  defer?: Defer;
  now?: number;
}

/** AI picks are always asked for (and cached) in threes, whatever the list length. */
const AI_COUNT = 3;
/** A track that fits more than one seed of the bench ranks this much higher per extra seed. */
const BENCH_MULTI_SEED_BONUS = 0.05;
const BENCH_SEEDS = 3;

/**
 * A pick's own source first (its reason is about that one), then the rest strongest first, so
 * What's Next's two badges are its best evidence.
 */
const credit = (source: RecsSource, sources: readonly RecsSource[]): RecsSource[] => [
  source,
  ...SOURCE_PRIORITY.filter((s) => s !== source && sources.includes(s)),
];

const ranked = (pick: NextTrackPick): RankedTrack => ({
  ...pick,
  score: pick.score ?? 0,
  sources: credit(pick.source, pick.sources ?? []),
});

/**
 * Merge picks of the same song (by Spotify id or `trackKey`, so two releases
 * count once), keeping the best and crediting every source, and rank by score.
 */
function merge(lists: RankedTrack[][], bonusPerRepeat = 0): RankedTrack[] {
  const merged: Array<RankedTrack & { repeats: number }> = [];
  const index = new Map<string, number>();
  for (const pick of lists.flat()) {
    const keys = [`id:${pick.spotify_id}`, `song:${trackKey(pick.name, pick.artist)}`];
    const at = keys.map((k) => index.get(k)).find((i) => i !== undefined) ?? merged.length;
    const known = merged[at];
    if (known) {
      const best = pick.score > known.score ? pick : known;
      const other = best === pick ? known : pick;
      // The winner's fields, plus evidence only the other had: its tracklist (sets match by song), and its
      // Beatport page and label only if it's the same recording (an Extended Mix's page isn't a remix's).
      const same = best.spotify_id === other.spotify_id || sameRecording(best.name, other.name);
      const tracklist = other.links?.tracklist;
      const links = { ...(same ? other.links : tracklist ? { tracklist } : {}), ...best.links };
      merged[at] = {
        ...best,
        ...(Object.keys(links).length > 0 ? { links } : {}),
        ...(best.label == null && same && other.label ? { label: other.label } : {}),
        // "New this week" is about a release: it carries over only from a copy of the same Spotify release.
        ...(other.new_this_week && best.spotify_id === other.spotify_id ? { new_this_week: true } : {}),
        sources: credit(best.source, [...known.sources, ...pick.sources]),
        repeats: known.repeats + 1,
      };
    } else {
      merged.push({ ...pick, repeats: 0 });
    }
    for (const k of keys) index.set(k, at);
  }
  return merged
    .map(({ repeats, ...pick }) => ({ ...pick, score: Math.min(1, pick.score + bonusPerRepeat * repeats) }))
    .sort((a, b) => b.score - a.score);
}

function sourcesOf(tracks: RankedTrack[]): RecsSource[] {
  const used = new Set(tracks.flatMap((t) => t.sources));
  return SOURCE_PRIORITY.filter((s) => used.has(s));
}

/**
 * AI picks for the seed: from cache always, from a fresh run only when asked
 * for, with the run's message when it didn't succeed (capped, off, timed out).
 */
async function aiPicks(
  seeds: NextTrackSeed[],
  context: RecsContext,
  run: boolean,
  { providers, defer }: RecsOptions
): Promise<{ picks: RankedTrack[]; message?: string }> {
  if (!seeds.every((s) => s.name && s.artist)) return { picks: [] };
  // A fresh run steers clear of what was shown or played, and is cached under that list. So a cache read
  // looks for the run this request would make first, then for the plain answer. The caller filters either.
  const exclude = [...(context.exclude ?? []), ...(context.setSoFar ?? []).map((t) => t.spotify_id)];
  const request = (exclude: string[]): AgentRequest => ({
    seeds: seeds.map((s) => ({ spotify_id: s.spotify_id, name: s.name!, artist: s.artist!, camelot: s.camelot, bpm: s.bpm })),
    paired_with: context.pairedWith ?? null,
    count: AI_COUNT,
    ...(exclude.length > 0 ? { exclude } : {}),
    ...(context.energy || context.popularity != null || context.taste
      ? { context: { energy: context.energy, popularity: context.popularity, taste: context.taste } }
      : {}),
  });
  const outcome = run
    ? await agentRecommend(request(exclude), { visitorKey: context.visitorKey ?? "anonymous", providers, defer })
    : ((await cachedAgentPicks(request(exclude))) ?? (exclude.length > 0 ? await cachedAgentPicks(request([])) : null));
  return { picks: (outcome?.picks ?? []).map(ranked), ...(outcome?.message && outcome.status !== "ok" ? { message: outcome.message } : {}) };
}

/**
 * The DJ's taste moves AI picks as it moves the engine's, on copies (the AI cache is shared), so an AI
 * pick can't outrank a demoted engine pick of the same song, artist or style, and a 🔥 lifts it too.
 * Cached picks don't keep their style tags, so they're read again when the DJ has learned styles.
 */
async function withTaste(picks: RankedTrack[], personal: PersonalSignals | null | undefined, providers: RecsProviders): Promise<RankedTrack[]> {
  if (!hasSignals(personal)) return picks;
  const tags =
    Object.keys(personal.styles).length > 0
      ? await Promise.all(picks.map((p) => styleTags(providers, { id: p.spotify_id, artist: p.artist }).catch(() => [])))
      : [];
  return picks.flatMap((p, i) => {
    const taste = personalLift(personal, { id: p.spotify_id, name: p.name, artist: p.artist, genres: tags[i] ?? [] });
    if (taste === "iced") return [];
    const score = Math.round(Math.max(0, Math.min(1, p.score + taste.lift)) * 1000) / 1000;
    return [{ ...p, score, ...(taste.reason ? { reason: `${p.reason} · ${taste.reason}` } : {}) }];
  });
}

/**
 * `next` and `set`: picks out of the last seed, blended with AI picks, one
 * per artist. `vary: false` returns the plain ranking, for bench to merge
 * across seeds before it picks one per artist.
 */
async function nextFor(
  seeds: NextTrackSeed[],
  context: RecsContext,
  count: number,
  sources: RecsSource[] | undefined,
  options: RecsOptions,
  { vary = true }: { vary?: boolean } = {}
): Promise<RecsResult> {
  const seed = seeds.at(-1)!;
  const previous = seeds.at(-2);
  const exclude = [...(context.exclude ?? []), ...(context.setSoFar ?? []).map((t) => t.spotify_id), ...seeds.map((s) => s.spotify_id)];
  const pairedWith = context.pairedWith ?? (previous ? { spotify_id: previous.spotify_id, name: previous.name, artist: previous.artist } : null);
  // The set so far (and in set mode, the seeds) stays out in every release, not just under the ids it was added with.
  const excludeSongs = [...(context.setSoFar ?? []), ...seeds].flatMap((t) => (t.name && t.artist ? [{ name: t.name, artist: t.artist }] : []));
  const excluded = new Set(exclude);
  // The same songs the engine keeps out, mashups' parts included, apply to AI picks.
  const blocked = excludeSongs.flatMap((song) => songsIn(song));
  const engineSources = sources?.filter((s) => s !== "agent");
  const [outcome, ai] = await Promise.all([
    !sources || engineSources!.length > 0
      ? recommendNextTracks(seed, {
          providers: options.providers,
          pairedWith,
          count,
          // Twice as many to choose from, already one per artist when this list keeps one per artist, so
          // a run of tracks by one artist can't leave it short, and the wildcard has alternatives.
          pool: count * 2,
          onePerArtist: vary,
          exclude,
          excludeSongs,
          widen: context.widen,
          userToken: context.userToken,
          context: { energy: context.energy, popularity: context.popularity },
          personal: context.personal,
          budgetMs: options.budgetMs,
          defer: options.defer,
          now: options.now,
          sources: engineSources,
        })
      : null,
    // Taste's tag lookups overlap the engine's gather.
    aiPicks([seed], { ...context, pairedWith }, Boolean(sources?.includes("agent")), options)
      .then(async ({ picks, message }) => ({
        picks: await withTaste(
          picks.filter((p) => !excluded.has(p.spotify_id) && !inBlocked(blocked, p.name, p.artist)),
          context.personal,
          options.providers
        ),
        message,
      }))
      .catch(() => ({ picks: [], message: undefined })),
  ]);
  const blended = merge([(outcome?.tracks ?? []).map(ranked), ai.picks]);
  const tracks = vary ? varied(blended, count) : blended.slice(0, count);
  return {
    tracks,
    sourcesUsed: sourcesOf(tracks),
    notes: [...(outcome?.notes ?? []), ...(ai.message ? [ai.message] : [])],
    empty:
      tracks.length > 0 ? null : (outcome?.empty ?? { code: "no_compatible", message: ai.message ?? "No AI picks for this track yet." }),
    seed: outcome?.seed ?? null,
  };
}

export async function getRecommendations(request: RecsRequest, options: RecsOptions): Promise<RecsResult> {
  const { seeds, mode, sources } = request;
  const context = request.context ?? {};
  const count = request.count ?? 3;
  if (seeds.length === 0) throw new Error("getRecommendations needs at least one seed");
  const budgetMs = options.budgetMs ?? SOURCE_BUDGET_MS;

  switch (mode) {
    case "next":
      return nextFor(seeds.slice(-1), context, count, sources, { ...options, budgetMs });
    case "set":
      return nextFor(seeds, context, count, sources, { ...options, budgetMs });
    case "bridge": {
      if (seeds.length < 2) throw new Error("Bridge mode needs two seeds: from and to");
      const [from, to] = seeds;
      const outcome = await recommendNextTracks(from, {
        providers: options.providers,
        target: to,
        count,
        exclude: context.exclude,
        context: { energy: context.energy, popularity: context.popularity },
        personal: context.personal,
        budgetMs,
        defer: options.defer,
        now: options.now,
        sources: sources?.filter((s) => s !== "agent"),
      });
      const tracks = outcome.tracks.map(ranked);
      return { tracks, sourcesUsed: sourcesOf(tracks), notes: outcome.notes, empty: outcome.empty, seed: outcome.seed };
    }
    case "bench": {
      const recent = seeds.slice(-BENCH_SEEDS);
      const exclude = [...(context.exclude ?? []), ...(context.setSoFar ?? []).map((t) => t.spotify_id), ...seeds.map((s) => s.spotify_id)];
      const results = await Promise.all(
        recent.map((seed) =>
          // Wider than `count` per seed, so a track that fits several seeds survives to get its bonus.
          // Every seed stays out by song (another release of one is still that track), not just by id.
          nextFor(
            [seed],
            { ...context, setSoFar: [...(context.setSoFar ?? []), ...seeds], exclude, pairedWith: context.pairedWith ?? null },
            count * recent.length,
            sources,
            { ...options, budgetMs },
            // Each seed's full ranking: one per artist comes after the merge, so a track that fits several seeds gets its bonus.
            { vary: false }
          )
        )
      );
      const tracks = onePerArtist(merge(results.map((r) => r.tracks), BENCH_MULTI_SEED_BONUS)).slice(0, count);
      return {
        tracks,
        sourcesUsed: sourcesOf(tracks),
        notes: [...new Set(results.flatMap((r) => r.notes))],
        empty: tracks.length > 0 ? null : (results.at(-1)?.empty ?? null),
        seed: results.at(-1)?.seed ?? null,
      };
    }
  }
}
