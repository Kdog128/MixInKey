/**
 * "What's Next" recommendations: tracks that mix well out of a seed.
 *
 * Sources run as a fallback chain, each consulted only while fewer than
 * `count` verified picks are found:
 *   1. The signed-in DJ's own Spotify playlists (co-occurrence with the seed)
 *   2. User-made public playlists (co-occurrence; Spotify if allowed, else Deezer)
 *   3. Last.fm track.getSimilar (on the original songs for DJ-mix segments and mashups)
 *   4. Last.fm artist.getSimilar → those artists' top tracks
 *   5. The `tracks_cache` pool
 * Within a step, picks rank by key/BPM fit plus the step's own signal strength
 * (co-occurrence strength or Last.fm match).
 * A candidate is only returned once it exists on Spotify and has a known BPM
 * and Camelot key that mix from the seed. When nothing passes, `empty` says
 * why, so the UI never shows a bare "no suggestions".
 */
import {
  getBpmCompatibility,
  getKeyCompatibility,
  parseMusicalKeyString,
  type CamelotKey,
  type KeyCompatibility,
} from "@/lib/camelot";
import type { LastFmSimilarTrack } from "@/lib/lastfm";
import { rankNextTracksFromCacheRows } from "@/lib/next-track-cache";
import { detectMixSegment, type MixSegmentInfo } from "@/lib/recs/mix-segment";
import {
  playlistQueries,
  rankCooccurrence,
  type CooccurringTrack,
  type ScannedPlaylist,
} from "@/lib/recs/playlists";
import { cleanTitle, primaryArtist, splitArtists, titleVariants, trackKey } from "@/lib/recs/normalize";
import type { RecsProviders, TrackAnalysis } from "@/lib/recs/providers";
import type { SpotifyTrackResult } from "@/lib/spotify-track";

export type NextTrackSource = "own_playlists" | "playlists" | "lastfm_track" | "lastfm_artist" | "cache";

export interface NextTrackSeed {
  spotify_id: string;
  camelot: string;
  bpm: number;
  name?: string;
  artist?: string;
  album?: string | null;
  release_date?: string | null;
}

export interface NextTrackPick {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number;
  camelot: string;
  compatibility: KeyCompatibility;
  source: NextTrackSource;
  /** One line on why this track was picked. */
  reason: string;
  /** BPM/key may describe a DJ-mix edit rather than the original. */
  low_confidence?: true;
}

export type EmptyReasonCode =
  | "new_release"
  | "no_similar_data"
  | "no_compatible"
  | "rate_limited"
  | "missing_metadata";

export interface NextTrackOutcome {
  tracks: NextTrackPick[];
  sources_used: NextTrackSource[];
  empty: { code: EmptyReasonCode; message: string } | null;
  seed: {
    mix_segment: boolean;
    mashup: boolean;
    low_confidence: boolean;
    /** Original songs looked up instead of the segment, as "Title — Artist". */
    originals: string[];
  };
  /** Things the DJ can do to get better results, e.g. reconnect Spotify. */
  notes: string[];
}

export interface NextTrackOptions {
  providers: RecsProviders;
  count?: number;
  /** Spotify ids not to suggest (already shown, already in the set). */
  exclude?: Iterable<string>;
  /** Re-roll: more Last.fm breadth, looser BPM, and cache picks outside the seed's genres. */
  widen?: boolean;
  /** Signed-in DJ's Spotify token, to use their own playlists. */
  userToken?: string | null;
  now?: number;
}

/** How much a source's own signal (0–1) adds to a pick's key/BPM score (0–100). */
const SIGNAL_WEIGHT = 40;
/** Fewer public playlists than this from song searches → also search by artist + genre. */
const MIN_SONG_PLAYLISTS = 3;

/** Upper bound on Spotify searches one request may spend. */
export const MAX_SEARCHES_PER_REQUEST = 30;
/** Pitch range a DJ can cover: ±10% (±16% on a re-roll), or half/double time. */
export const MAX_BPM_GAP = 0.1;
const MAX_BPM_GAP_WIDE = 0.16;
/** Spotify searches per verification round. */
const SEARCH_CHUNK = 8;
const ANALYSIS_BATCH = 3;
const NEW_RELEASE_DAYS = 365;

interface Candidate {
  name: string;
  artist: string;
  reason: string;
  /** The source's own signal, 0–1 (co-occurrence strength, Last.fm match). */
  weight?: number;
  /** Already resolved on Spotify (Spotify playlists), so no search is needed. */
  track?: SpotifyTrackResult;
}

interface Run {
  providers: RecsProviders;
  seedKey: CamelotKey;
  seedBpm: number;
  count: number;
  widen: boolean;
  seenIds: Set<string>;
  seenKeys: Set<string>;
  picks: NextTrackPick[];
  searchesLeft: number;
  /** Similar tracks Last.fm returned, before verification. */
  similarFound: number;
}

function mixScore(keyScore: number, bpmScore: number): number {
  return keyScore * 0.65 + bpmScore * 0.35;
}

/**
 * How far apart two tempos are as a fraction, counting half/double time as a
 * match. (`getBpmCompatibility` scores every ratio under 2.1 as half-time, so
 * it can't be used as a filter.)
 */
export function bpmGap(a: number, b: number): number {
  const ratio = Math.max(a, b) / Math.min(a, b);
  return Math.min(ratio - 1, Math.abs(ratio / 2 - 1));
}

function isRecent(releaseDate: string | null | undefined, now: number): boolean {
  const released = releaseDate ? Date.parse(releaseDate) : Number.NaN;
  return Number.isFinite(released) && now - released < NEW_RELEASE_DAYS * 86_400_000;
}

/** Verified pick, or null when BPM/key is unknown or doesn't mix from the seed. */
function toPick(
  run: Run,
  track: Pick<SpotifyTrackResult, "id" | "name" | "artist" | "image" | "album">,
  analysis: TrackAnalysis,
  source: NextTrackSource,
  reason: string,
  weight = 0
): (NextTrackPick & { score: number }) | null {
  if (!analysis.camelot || analysis.bpm == null) return null;
  const compatibility = getKeyCompatibility(run.seedKey, analysis.camelot);
  if (compatibility.type === "incompatible") return null;
  if (run.seedBpm > 0 && bpmGap(run.seedBpm, analysis.bpm) > (run.widen ? MAX_BPM_GAP_WIDE : MAX_BPM_GAP)) {
    return null;
  }
  const bpmScore = run.seedBpm > 0 ? getBpmCompatibility(run.seedBpm, analysis.bpm) : 50;

  return {
    spotify_id: track.id,
    name: track.name,
    artist: track.artist,
    image: track.image,
    bpm: analysis.bpm,
    camelot: analysis.camelot.label,
    compatibility,
    source,
    reason,
    ...(detectMixSegment(track).lowConfidence ? { low_confidence: true as const } : {}),
    score: mixScore(compatibility.score, bpmScore) + SIGNAL_WEIGHT * weight,
  };
}

function claim(run: Run, id: string, name: string, artist: string): boolean {
  const key = trackKey(name, artist);
  if (run.seenIds.has(id) || run.seenKeys.has(key)) return false;
  run.seenIds.add(id);
  run.seenKeys.add(key);
  return true;
}

/**
 * Search, verify BPM/key, and add up to the remaining count, in chunks so a
 * request stops spending Spotify searches once it has enough. Returns how many
 * were added.
 */
async function verify(run: Run, candidates: Candidate[], source: NextTrackSource): Promise<number> {
  const needed = run.count - run.picks.length;
  const queue = candidates.filter((c) => !run.seenKeys.has(trackKey(c.name, c.artist)));
  const passing: Array<NextTrackPick & { score: number }> = [];
  const consider = (candidate: Candidate, track: SpotifyTrackResult, analysis: TrackAnalysis) => {
    const pick = toPick(run, track, analysis, source, candidate.reason, candidate.weight);
    if (pick) passing.push(pick);
  };

  for (let i = 0; i < queue.length && passing.length < needed && run.searchesLeft > 0; ) {
    const chunk = queue.slice(i, i + Math.min(SEARCH_CHUNK, run.searchesLeft));
    i += chunk.length;
    run.searchesLeft -= chunk.filter((c) => !c.track).length;

    const found = await Promise.all(chunk.map((c) => c.track ?? run.providers.searchTrack(c.name, c.artist)));
    const resolved = chunk.flatMap((candidate, j) => {
      const track = found[j];
      return track && claim(run, track.id, track.name, track.artist) ? [{ candidate, track }] : [];
    });

    const cached = await run.providers.cachedAnalysis(resolved.map(({ track }) => track.id));
    const pending = resolved.filter(({ candidate, track }) => {
      const analysis = cached.get(track.id);
      if (!analysis?.camelot) return true;
      consider(candidate, track, analysis);
      return false;
    });

    for (let j = 0; j < pending.length && passing.length < needed; j += ANALYSIS_BATCH) {
      const slice = pending.slice(j, j + ANALYSIS_BATCH);
      const analyses = await Promise.all(slice.map(({ track }) => run.providers.lookupAnalysis(track.id)));
      slice.forEach(({ candidate, track }, k) => consider(candidate, track, analyses[k]));
    }
  }

  const added = passing
    .sort((a, b) => b.score - a.score)
    .slice(0, needed)
    .map(({ score: _score, ...pick }) => pick);
  run.picks.push(...added);
  return added.length;
}

/** First non-empty getSimilar across title variants (as credited, then without the remix). */
async function similarFor(run: Run, title: string, artist: string): Promise<LastFmSimilarTrack[]> {
  for (const variant of titleVariants(title)) {
    const similar = await run.providers.similarTracks(variant, artist, run.widen ? 50 : 30);
    if (similar.length > 0) return similar;
  }
  return [];
}

/** Spotify versions of a mashup's original songs, trying the named remixer first. */
async function resolveOriginals(
  run: Run,
  segment: MixSegmentInfo
): Promise<Array<{ title: string; artist: string }>> {
  const found = await Promise.all(
    segment.originals.map(async ({ title, remixer }) => {
      const credits = [...new Set([remixer, ...segment.artists].filter((a): a is string => Boolean(a)))];
      for (const artist of credits.slice(0, 4)) {
        if (run.searchesLeft <= 0) break;
        run.searchesLeft--;
        const track = await run.providers.searchTrack(title, artist);
        if (track) return { title: track.name, artist: track.artist, id: track.id };
      }
      return null;
    })
  );
  return found.flatMap((original) => {
    if (!original) return [];
    run.seenIds.add(original.id);
    run.seenKeys.add(trackKey(original.title, original.artist));
    return [{ title: original.title, artist: original.artist }];
  });
}

function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((list) => i < list.length); i++) {
    for (const list of lists) if (i < list.length) out.push(list[i]);
  }
  return out;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function playlistReason(track: CooccurringTrack, seedTitle: string, own: boolean, artist: string): string {
  if (own) {
    return track.playlists === 1
      ? `Next to “${seedTitle}” in your playlist “${track.example}”`
      : `Next to “${seedTitle}” in ${track.playlists} of your playlists`;
  }
  if (track.anchor === "artist") return `In ${plural(track.playlists, "public playlist")} alongside ${artist}`;
  return track.after > 0
    ? `Played right after “${seedTitle}” in ${plural(track.after, "public playlist")}`
    : `Next to “${seedTitle}” in ${plural(track.playlists, "public playlist")}`;
}

async function fromPlaylists(
  run: Run,
  playlists: ScannedPlaylist[],
  seeds: Array<{ title: string; artist: string; spotify_id?: string }>,
  seedTitle: string,
  source: "own_playlists" | "playlists",
  anchorArtists: string[]
): Promise<number> {
  const unique = [...new Map(playlists.map((p) => [`${p.source}:${p.id}`, p])).values()];
  const ranked = rankCooccurrence(unique, seeds, { anchorArtists });
  run.similarFound += ranked.length;
  const own = source === "own_playlists";
  return verify(
    run,
    ranked.slice(0, 40).map((t) => ({
      name: t.title,
      artist: t.artist,
      track: t.spotify,
      weight: t.strength,
      reason: playlistReason(t, seedTitle, own, primaryArtist(anchorArtists[0] ?? t.artist)),
    })),
    source
  );
}

async function fromPublicPlaylists(
  run: Run,
  seeds: Array<{ title: string; artist: string; spotify_id?: string }>,
  lookups: Array<{ title: string; artist: string }>,
  artists: string[],
  seedTitle: string
): Promise<number> {
  const queries = playlistQueries(lookups.map((l) => ({ title: cleanTitle(l.title, { dropRemix: true }), artist: l.artist })), null);
  const playlists = (await Promise.all(queries.songs.map((q) => run.providers.publicPlaylists(q)))).flat();
  if (playlists.length < MIN_SONG_PLAYLISTS && artists[0]) {
    const genre = (await run.providers.artistGenres(artists[0]).catch(() => []))[0] ?? null;
    const { artist: artistQuery } = playlistQueries(lookups, genre);
    if (artistQuery) playlists.push(...(await run.providers.publicPlaylists(artistQuery)));
  }
  return fromPlaylists(run, playlists, seeds, seedTitle, "playlists", artists);
}

async function fromSimilarTracks(
  run: Run,
  lookups: Array<{ title: string; artist: string }>,
  seedTitle: string
): Promise<number> {
  const lists = await Promise.all(lookups.map(({ title, artist }) => similarFor(run, title, artist)));
  const similar = interleave(lists);
  run.similarFound += similar.length;
  return verify(
    run,
    similar.map((t) => ({ ...t, weight: t.match, reason: `Last.fm listeners pair it with “${seedTitle}”` })),
    "lastfm_track"
  );
}

async function fromSimilarArtists(run: Run, artists: string[]): Promise<number> {
  const perSeedArtist = await Promise.all(
    artists.slice(0, 2).map(async (artist) =>
      (await run.providers.similarArtists(artist, 10)).map((similar) => ({ ...similar, seed: artist }))
    )
  );
  const similarArtists = [...new Map(interleave(perSeedArtist).map((a) => [a.name.toLowerCase(), a])).values()]
    .filter((a) => !artists.some((seed) => seed.toLowerCase() === a.name.toLowerCase()))
    .slice(0, run.widen ? 10 : 6);

  const topTracks = await Promise.all(
    similarArtists.map(async (similar) =>
      (await run.providers.artistTopTracks(similar.name, 3)).map((t) => ({
        ...t,
        reason: `${similar.name} is similar to ${similar.seed} on Last.fm`,
      }))
    )
  );
  const candidates = interleave(topTracks);
  run.similarFound += candidates.length;
  return verify(run, candidates, "lastfm_artist");
}

async function fromCachePool(run: Run, seed: NextTrackSeed): Promise<number> {
  const rows = await run.providers.cachePool();
  const ranked = rankNextTracksFromCacheRows(
    { spotify_id: seed.spotify_id, camelot: run.seedKey.label, bpm: run.seedBpm },
    run.seedKey,
    rows,
    run.seenIds,
    rows.length,
    { relaxGenres: run.widen }
  );
  let added = 0;
  for (const track of ranked) {
    if (run.picks.length >= run.count) break;
    if (track.bpm == null || !claim(run, track.spotify_id, track.name, track.artist)) continue;
    run.picks.push({
      ...track,
      bpm: track.bpm,
      source: "cache",
      reason: "Already analysed in the MixInKey cache",
    });
    added++;
  }
  return added;
}

function emptyReason(
  run: Run,
  seedTitle: string,
  releaseDate: string | null | undefined,
  now: number
): NonNullable<NextTrackOutcome["empty"]> {
  const cacheNote = `nothing in the cache mixes from ${run.seedKey.label}`;
  if (!seedTitle) {
    return {
      code: "missing_metadata",
      message: `Couldn’t read this track’s title and artist, and ${cacheNote}.`,
    };
  }
  if (run.providers.rateLimited()) {
    return {
      code: "rate_limited",
      message: "Spotify is rate-limiting lookups right now. Try again in a minute.",
    };
  }
  if (run.similarFound > 0) {
    return {
      code: "no_compatible",
      message: `Found ${run.similarFound} similar tracks, but none with a verified BPM and key that mix from ${run.seedKey.label}.`,
    };
  }
  if (isRecent(releaseDate, now)) {
    return {
      code: "new_release",
      message: `Not enough data for this new release yet. Last.fm has no listening history for it, and ${cacheNote}.`,
    };
  }
  return {
    code: "no_similar_data",
    message: `Last.fm has no similar tracks or artists for this one, and ${cacheNote}.`,
  };
}

export async function recommendNextTracks(
  seed: NextTrackSeed,
  { providers, count = 3, exclude = [], widen = false, userToken = null, now = Date.now() }: NextTrackOptions
): Promise<NextTrackOutcome> {
  const seedKey = parseMusicalKeyString(seed.camelot);
  if (!seedKey) throw new Error(`Invalid Camelot key: ${seed.camelot}`);

  const needsMeta = !seed.name || !seed.artist || seed.album == null || seed.release_date == null;
  const meta = needsMeta ? await providers.trackMetadata(seed.spotify_id).catch(() => null) : null;
  const name = seed.name || meta?.name || "";
  const artist = seed.artist || meta?.artist || "";
  const album = seed.album ?? meta?.album ?? null;
  const releaseDate = seed.release_date ?? meta?.release_date ?? null;
  const segment = detectMixSegment({ name, artist, album });

  const run: Run = {
    providers,
    seedKey,
    seedBpm: seed.bpm,
    count,
    widen,
    seenIds: new Set([seed.spotify_id, ...exclude]),
    seenKeys: new Set(name && artist ? [trackKey(name, artist)] : []),
    picks: [],
    searchesLeft: MAX_SEARCHES_PER_REQUEST,
    similarFound: 0,
  };
  const used = new Set<NextTrackSource>();
  const notes: string[] = [];
  const step = async (source: NextTrackSource, fn: () => Promise<number>) => {
    if (run.picks.length >= count) return;
    if ((await fn()) > 0) used.add(source);
  };

  let originals: Array<{ title: string; artist: string }> = [];
  if (name && artist) {
    originals = segment.lowConfidence ? await resolveOriginals(run, segment) : [];
    const lookups = segment.lowConfidence
      ? originals.length > 0
        ? originals
        : segment.originals.map((o) => ({ title: o.title, artist: o.remixer ?? primaryArtist(artist) }))
      : [{ title: name, artist }];
    const seedTitle = segment.lowConfidence ? lookups.map((l) => cleanTitle(l.title)).join(" / ") : cleanTitle(name);
    const artists = segment.lowConfidence ? segment.artists : splitArtists(artist);
    const seeds = [{ title: name, artist, spotify_id: seed.spotify_id }, ...lookups];

    if (userToken) {
      const own = await providers.ownPlaylists(userToken).catch(() => null);
      if (own) await step("own_playlists", () => fromPlaylists(run, own, seeds, seedTitle, "own_playlists", []));
      else notes.push("Reconnect Spotify so What’s Next can use your own playlists.");
    }
    await step("playlists", () => fromPublicPlaylists(run, seeds, lookups, artists, seedTitle));
    await step("lastfm_track", () => fromSimilarTracks(run, lookups, seedTitle));
    await step("lastfm_artist", () => fromSimilarArtists(run, artists));
  }
  await step("cache", () => fromCachePool(run, seed));

  return {
    tracks: run.picks,
    sources_used: [...used],
    empty: run.picks.length > 0 ? null : emptyReason(run, name, releaseDate, now),
    seed: {
      mix_segment: segment.isMixSegment,
      mashup: segment.isMashup,
      low_confidence: segment.lowConfidence,
      originals: originals.map((o) => `${cleanTitle(o.title)} — ${primaryArtist(o.artist)}`),
    },
    notes,
  };
}
