/**
 * "What's Next" recommendations: tracks that mix well out of a seed.
 *
 * Sources run as a fallback chain, each consulted only while fewer than
 * `count` verified picks are found:
 *   1. DJ sets: tracks played next to the seed in real tracklists (strongest signal)
 *   2. Beatport charts (DJ and genre) that include the seed
 *   3. The signed-in DJ's own Spotify playlists (co-occurrence with the seed)
 *   4. User-made public playlists (co-occurrence; Spotify if allowed, else Deezer)
 *   5. Last.fm track.getSimilar (on the original songs for DJ-mix segments and mashups)
 *   6. Last.fm artist.getSimilar → those artists' top tracks
 *   7. The `tracks_cache` pool
 * A track sharing a Beatport chart with the seed gets a boost whatever its
 * source, and every pick is matched to its canonical Beatport release (title
 * with mix, label, BPM, key, link) when one is known.
 * A candidate is only returned once it exists on Spotify, is a real release
 * (not a radio rip, stream upload or DJ-mix cut), isn't either track of the
 * pair or part of a mashup in it, has a known BPM and Camelot key that mix
 * from the seed, and matches the seed's style (`style.ts`). Picks rank by
 * style first, then key, then BPM, then the source's own signal, and must
 * clear a minimum quality score: fewer picks beat filler. When nothing
 * passes, `empty` says why, so the UI never shows a bare "no suggestions".
 *
 * `gradeTracks` holds tracks found elsewhere (the Claude agent's verified
 * picks) to the same bar.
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
import {
  cleanTitle,
  displayTitle,
  foldText,
  isNonRelease,
  primaryArtist,
  splitArtists,
  titleVariants,
  trackKey,
} from "@/lib/recs/normalize";
import {
  beatportKey,
  chartLabel,
  chartReason,
  rankChartNeighbours,
  releaseTitle,
  type BeatportRelease,
  type ChartNeighbour,
} from "@/lib/recs/beatport";
import type { Defer, RecsProviders, TrackAnalysis } from "@/lib/recs/providers";
import { rankSetCooccurrence, setReason, type DjSet, type SetTrack } from "@/lib/recs/sets";
import { styleMatch, type StyleMatch, type StyleProfile } from "@/lib/recs/style";
import type { SpotifyTrackResult } from "@/lib/spotify-track";

export type NextTrackSource =
  | "sets"
  | "beatport_chart"
  | "own_playlists"
  | "playlists"
  | "lastfm_track"
  | "lastfm_artist"
  | "cache"
  | "agent";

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
  /** Source tracklist (Played in sets) and Beatport page (buy list). */
  links?: { tracklist?: string; beatport?: string };
  /** Record label, from Beatport. */
  label?: string | null;
}

export type EmptyReasonCode =
  | "low_quality"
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

/** The other track of the pair being compared: never suggested, nor any song mashed into it. */
export interface PairedTrack {
  spotify_id: string;
  name?: string;
  artist?: string;
  album?: string | null;
}

export interface NextTrackOptions {
  providers: RecsProviders;
  pairedWith?: PairedTrack | null;
  count?: number;
  /** Spotify ids not to suggest (already shown, already in the set). */
  exclude?: Iterable<string>;
  /** Re-roll: more Last.fm breadth, looser BPM, and cache picks outside the seed's genres. */
  widen?: boolean;
  /** Signed-in DJ's Spotify token, to use their own playlists. */
  userToken?: string | null;
  /** Runs slow web research after the response (the route passes `after`). */
  defer?: Defer;
  now?: number;
}

/**
 * Quality score weights (sum 1): style first, then key, then BPM, then the
 * source's own signal (co-occurrence strength, Last.fm match).
 */
export const QUALITY_WEIGHTS = { style: 0.45, key: 0.25, bpm: 0.15, signal: 0.15 } as const;
/**
 * DJ sets and the DJ's own playlists rank by their own signal first: "played
 * right after it in real sets" outranks a slightly better key match.
 */
const SIGNAL_LED = { style: 0.25, key: 0.2, bpm: 0.1, signal: 0.45 } as const;
const SOURCE_WEIGHTS: Partial<Record<NextTrackSource, typeof QUALITY_WEIGHTS | typeof SIGNAL_LED>> = {
  sets: SIGNAL_LED,
  own_playlists: SIGNAL_LED,
};
/** Below this a pick is filler and isn't shown. */
export const MIN_QUALITY = 0.55;
/** Minimum style evidence for any pick. */
export const MIN_STYLE = 0.4;
/**
 * Co-occurrence by people who chose the tracks counts as style evidence:
 * DJ's own playlists and Last.fm listeners. Public playlists and the cache
 * need real genre or artist evidence.
 */
const STYLE_FLOOR: Partial<Record<NextTrackSource, number>> = {
  sets: 0.7,
  beatport_chart: 0.7,
  own_playlists: 0.7,
  lastfm_track: 0.6,
};
/** Extra source signal for sharing a Beatport chart with the seed. */
const CHART_BOOST = 0.25;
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
  /** Why the source suggested it (co-occurrence, similarity); style evidence is added on top. */
  reason: string;
  links?: NextTrackPick["links"];
  /** Known up front for cache rows, so no lookups are needed. */
  analysis?: TrackAnalysis;
  genres?: string[];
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
  profile: StyleProfile;
  /** Songs never to suggest: the pair and the parts of any mashup in it. */
  blocked: Array<{ title: string; artists: string[] }>;
  /** Candidates that mixed but failed the style or quality bar. */
  rejected: number;
  /** Tracks sharing a Beatport chart with the seed → the chart they share. */
  chartBoost: Map<string, string>;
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

const songTitle = (title: string) => foldText(cleanTitle(title, { dropRemix: true }));

/** The pair's tracks and the songs inside their mashups. */
function isBlocked(run: Run, name: string, artist: string): boolean {
  const title = songTitle(name);
  const credits = new Set(splitArtists(artist).map(foldText));
  return run.blocked.some((b) => b.title === title && b.artists.some((a) => credits.has(foldText(a))));
}

/** Why it fits: the source's own evidence, or style evidence where the source has none to offer. */
function fitReason(source: NextTrackSource, candidate: Candidate, style: StyleMatch): string {
  if (source === "cache" || source === "lastfm_artist") return style.evidence ?? candidate.reason;
  if (source === "playlists" && style.label) return `${candidate.reason} · ${style.label}`;
  return candidate.reason;
}

interface Graded extends NextTrackPick {
  quality: number;
}

type TrackRef = Pick<SpotifyTrackResult, "id" | "name" | "artist" | "image"> & { album: string | null };

/** A pick with its quality score, or why it was dropped: it doesn't mix, isn't a release, or doesn't fit the style. */
async function grade(
  run: Run,
  source: NextTrackSource,
  candidate: Candidate,
  track: TrackRef,
  analysis: TrackAnalysis
): Promise<Graded | string> {
  if (!analysis.camelot || analysis.bpm == null) return "no BPM and key";
  if (isNonRelease(track.name, track.album) || detectMixSegment(track).lowConfidence) {
    return "not a release (radio rip, stream upload or DJ-mix cut)";
  }
  const compatibility = getKeyCompatibility(run.seedKey, analysis.camelot);
  if (compatibility.type === "incompatible") return `key ${analysis.camelot.label} clashes with ${run.seedKey.label}`;
  if (run.seedBpm > 0 && bpmGap(run.seedBpm, analysis.bpm) > (run.widen ? MAX_BPM_GAP_WIDE : MAX_BPM_GAP)) {
    return `${analysis.bpm} BPM is too far from ${run.seedBpm}`;
  }

  const genres = candidate.genres ?? (await run.providers.trackGenres([track.id])).get(track.id) ?? [];
  const tags = genres.length > 0 ? genres : await run.providers.artistGenres(primaryArtist(track.artist)).catch(() => []);
  const match = styleMatch(run.profile, { artist: track.artist, genres: tags });
  const style = Math.max(match.score, STYLE_FLOOR[source] ?? 0);
  const chart = source === "beatport_chart" ? undefined : run.chartBoost.get(trackKey(track.name, track.artist));
  const bpmScore = run.seedBpm > 0 ? getBpmCompatibility(run.seedBpm, analysis.bpm) / 100 : 0.5;
  const weights = SOURCE_WEIGHTS[source] ?? QUALITY_WEIGHTS;
  const quality =
    weights.style * style +
    weights.key * (compatibility.score / 100) +
    weights.bpm * bpmScore +
    weights.signal * Math.min(1, (candidate.weight ?? 0) + (chart ? CHART_BOOST : 0));
  if (style < MIN_STYLE || quality < MIN_QUALITY) {
    run.rejected++;
    return style < MIN_STYLE ? "doesn't match the seed's style" : "below the quality bar";
  }

  return {
    spotify_id: track.id,
    name: displayTitle(track.name),
    artist: track.artist,
    image: track.image,
    bpm: analysis.bpm,
    camelot: analysis.camelot.label,
    compatibility,
    source,
    reason: chart ? `${fitReason(source, candidate, match)} · on ${chart}` : fitReason(source, candidate, match),
    ...(candidate.links ? { links: candidate.links } : {}),
    quality,
  };
}

function claim(run: Run, id: string, name: string, artist: string): boolean {
  const key = trackKey(name, artist);
  if (run.seenIds.has(id) || run.seenKeys.has(key) || isBlocked(run, name, artist)) return false;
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
  const passing: Graded[] = [];
  const consider = async (items: Array<{ candidate: Candidate; track: SpotifyTrackResult; analysis: TrackAnalysis }>) => {
    const graded = await Promise.all(items.map((i) => grade(run, source, i.candidate, i.track, i.analysis)));
    passing.push(...graded.filter((g): g is Graded => typeof g !== "string"));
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

    // Analyse in rank order and stop once there are enough picks, so a cached
    // lower-ranked track can't crowd out a stronger one that needs a lookup.
    const cached = await run.providers.cachedAnalysis(resolved.filter((r) => !r.candidate.analysis).map((r) => r.track.id));
    for (let k = 0; k < resolved.length && passing.length < needed; ) {
      const batch = resolved.slice(k, k + ANALYSIS_BATCH);
      k += batch.length;
      const analyses = await Promise.all(
        batch.map((r) => {
          const known = r.candidate.analysis ?? cached.get(r.track.id);
          return known?.camelot ? known : run.providers.lookupAnalysis(r.track.id);
        })
      );
      await consider(batch.map((r, j) => ({ ...r, analysis: analyses[j] })));
    }
  }

  const added = passing
    .sort((a, b) => b.quality - a.quality)
    .slice(0, needed)
    .map(({ quality: _quality, ...pick }) => pick);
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

/** Pasted text has no page to link back to. */
const linkTo = (url: string | undefined) => (url ? { links: { tracklist: url } } : {});

async function fromSets(run: Run, sets: DjSet[], seeds: SetTrack[], now: number): Promise<number> {
  const ranked = rankSetCooccurrence(sets, seeds, now);
  run.similarFound += ranked.length;
  return verify(
    run,
    ranked.slice(0, 30).map((n) => ({
      name: n.title,
      artist: n.artist,
      weight: n.strength,
      reason: setReason(n),
      ...linkTo(n.sets.find((set) => /^https?:\/\//.test(set.url))?.url),
    })),
    "sets"
  );
}

async function fromCharts(run: Run, neighbours: ChartNeighbour[]): Promise<number> {
  run.similarFound += neighbours.length;
  return verify(
    run,
    neighbours.slice(0, 30).map((n) => ({ name: n.title, artist: n.artist, weight: n.strength, reason: chartReason(n) })),
    "beatport_chart"
  );
}

/**
 * Swap each pick for its canonical Beatport release when known: title with
 * mix, label, link, and Beatport's BPM/key — dropping a pick whose Beatport
 * key no longer mixes.
 */
async function applyBeatportReleases(run: Run, notes: string[], defer?: Defer): Promise<void> {
  if (run.picks.length === 0) return;
  const releases = await run.providers
    .beatportReleases(run.picks.map((p) => ({ title: p.name, artist: p.artist })), { defer })
    .catch(() => new Map<string, BeatportRelease>());
  run.picks = run.picks.flatMap((pick) => {
    const release = releases.get(trackKey(pick.name, pick.artist));
    if (!release) return [pick];
    const key = beatportKey(release.key);
    const bpm = release.bpm ?? pick.bpm;
    const compatibility = key ? getKeyCompatibility(run.seedKey, key) : pick.compatibility;
    if (compatibility.type === "incompatible" || (run.seedBpm > 0 && bpmGap(run.seedBpm, bpm) > MAX_BPM_GAP_WIDE)) {
      notes.push(`Left out “${pick.name}”: Beatport lists it at ${bpm} BPM in ${key?.label ?? pick.camelot}.`);
      return [];
    }
    return [
      {
        ...pick,
        name: releaseTitle(release),
        artist: release.artists.join(", "),
        bpm,
        camelot: key?.label ?? pick.camelot,
        compatibility,
        label: release.label,
        links: { ...pick.links, beatport: release.url },
      },
    ];
  });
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

/** Cache rows that mix from the seed, held to the same style and quality bar as every other source. */
async function fromCachePool(run: Run, seed: NextTrackSeed): Promise<number> {
  const rows = await run.providers.cachePool();
  const byId = new Map(rows.map((row) => [row.spotify_id, row]));
  const ranked = rankNextTracksFromCacheRows(
    { spotify_id: seed.spotify_id, camelot: run.seedKey.label, bpm: run.seedBpm },
    run.seedKey,
    rows,
    run.seenIds,
    rows.length,
    { relaxGenres: true }
  );
  return verify(
    run,
    ranked.flatMap((t) => {
      const key = parseMusicalKeyString(t.camelot);
      if (t.bpm == null || !key) return [];
      return [
        {
          name: t.name,
          artist: t.artist,
          reason: "Already analysed in MixInKey",
          track: { id: t.spotify_id, name: t.name, artist: t.artist, image: t.image, album: "" } as SpotifyTrackResult,
          analysis: { bpm: t.bpm, camelot: key },
          genres: byId.get(t.spotify_id)?.genres ?? [],
        },
      ];
    }),
    "cache"
  );
}

function emptyReason(
  run: Run,
  seedTitle: string,
  releaseDate: string | null | undefined,
  now: number
): NonNullable<NextTrackOutcome["empty"]> {
  const cacheNote = `nothing in the cache mixes from ${run.seedKey.label}`;
  if (seedTitle && run.rejected > 0) {
    return {
      code: "low_quality",
      message: `Nothing that mixes from ${run.seedKey.label} matched the style of “${cleanTitle(seedTitle)}” closely enough, so there are no filler picks. Roll the dice to look wider.`,
    };
  }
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

/** The seed's genres (cache + every credited artist's tags) and Last.fm's similar artists. */
async function styleProfile(
  providers: RecsProviders,
  spotifyId: string,
  title: string,
  artists: string[]
): Promise<StyleProfile> {
  const [cached, tags, similar] = await Promise.all([
    providers.trackGenres([spotifyId]).then((m) => m.get(spotifyId) ?? []).catch(() => []),
    Promise.all(artists.slice(0, 3).map((a) => providers.artistGenres(a).catch(() => []))),
    Promise.all(
      artists.slice(0, 2).map(async (a) => (await providers.similarArtists(a, 15).catch(() => [])).map((s) => ({ ...s, seed: a })))
    ),
  ]);
  return { title, artists, genres: [...cached, ...tags.flat()], similar: similar.flat() };
}

/** Picks without cover art get it from track metadata (at most one lookup per pick). */
async function fillArtwork(run: Run): Promise<void> {
  await Promise.all(
    run.picks.map(async (pick, i) => {
      if (pick.image) return;
      const meta = await run.providers.trackMetadata(pick.spotify_id).catch(() => null);
      if (meta?.image) run.picks[i] = { ...pick, image: meta.image };
    })
  );
}

/** The seed as the engine sees it (names from metadata, mix-segment info) and an empty run for it. */
async function newRun(
  seed: NextTrackSeed,
  { providers, pairedWith = null, count = 3, exclude = [], widen = false }: NextTrackOptions
) {
  const seedKey = parseMusicalKeyString(seed.camelot);
  if (!seedKey) throw new Error(`Invalid Camelot key: ${seed.camelot}`);

  const needsMeta = !seed.name || !seed.artist || seed.album == null || seed.release_date == null;
  const meta = needsMeta ? await providers.trackMetadata(seed.spotify_id).catch(() => null) : null;
  const name = seed.name || meta?.name || "";
  const artist = seed.artist || meta?.artist || "";
  const album = seed.album ?? meta?.album ?? null;
  const releaseDate = seed.release_date ?? meta?.release_date ?? null;
  const segment = detectMixSegment({ name, artist, album });
  const songsIn = (track: { name: string; artist: string; album?: string | null }) => {
    const info = detectMixSegment(track);
    const artists = splitArtists(track.artist);
    return [track.name, ...info.originals.map((o) => o.title)].map((title) => ({ title: songTitle(title), artists }));
  };

  const run: Run = {
    providers,
    seedKey,
    seedBpm: seed.bpm,
    count,
    widen,
    seenIds: new Set([seed.spotify_id, ...(pairedWith ? [pairedWith.spotify_id] : []), ...exclude]),
    seenKeys: new Set(name && artist ? [trackKey(name, artist)] : []),
    picks: [],
    searchesLeft: MAX_SEARCHES_PER_REQUEST,
    similarFound: 0,
    profile: { title: cleanTitle(name), artists: [], genres: [], similar: [] },
    blocked: [
      ...(name && artist ? songsIn({ name, artist, album }) : []),
      ...(pairedWith?.name && pairedWith.artist
        ? songsIn({ name: pairedWith.name, artist: pairedWith.artist, album: pairedWith.album })
        : []),
    ],
    rejected: 0,
    chartBoost: new Map(),
  };
  return { run, name, artist, album, releaseDate, segment };
}

export async function recommendNextTracks(
  seed: NextTrackSeed,
  options: NextTrackOptions
): Promise<NextTrackOutcome> {
  const { providers, count = 3, userToken = null, defer, now = Date.now() } = options;
  const { run, name, artist, releaseDate, segment } = await newRun(seed, options);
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
    const [profile, sets, beatport] = await Promise.all([
      styleProfile(providers, seed.spotify_id, seedTitle, artists),
      Promise.all(lookups.map((l) => providers.djSets(l.title, l.artist, { defer }).catch(() => []))).then((s) => s.flat()),
      Promise.all(lookups.map((l) => providers.beatportCharts(l.title, l.artist, { defer }).catch(() => null))),
    ]);
    run.profile = profile;
    const chartNeighbours = rankChartNeighbours(beatport.flatMap((b) => b?.charts ?? []), seeds);
    for (const n of chartNeighbours) run.chartBoost.set(trackKey(n.title, n.artist), chartLabel(n.charts[0]));

    await step("sets", () => fromSets(run, sets, seeds, now));
    await step("beatport_chart", () => fromCharts(run, chartNeighbours));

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
  await applyBeatportReleases(run, notes, defer);
  await fillArtwork(run);
  if (run.picks.length > 0 && run.picks.length < count && run.rejected > 0) {
    notes.push(`Only ${run.picks.length} track${run.picks.length === 1 ? "" : "s"} met the bar for style, key and BPM.`);
  }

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

/** A track found outside the engine, already resolved on Spotify with its BPM and key. */
export interface FoundTrack {
  track: TrackRef;
  analysis: TrackAnalysis;
  /** Why the finder picked it, shown as the reason line. */
  reason: string;
  /** The finder's confidence, 0–1; counts as the source signal. */
  weight?: number;
}

/**
 * Holds tracks found elsewhere (the Claude agent) to the engine's bar: a real
 * release, not either track of the pair or a song inside a mashup, mixing from
 * the seed, and matching its style. Returns the passing picks best first and
 * why each of the others was dropped.
 */
export async function gradeTracks(
  seed: NextTrackSeed,
  found: FoundTrack[],
  options: NextTrackOptions & { source: NextTrackSource }
): Promise<{ picks: NextTrackPick[]; dropped: Array<{ spotify_id: string; why: string }> }> {
  const { run, name, artist, segment } = await newRun(seed, options);
  const artists = segment.lowConfidence ? segment.artists : splitArtists(artist);
  run.profile = await styleProfile(options.providers, seed.spotify_id, cleanTitle(name), artists);

  const dropped: Array<{ spotify_id: string; why: string }> = [];
  const graded: Graded[] = [];
  for (const item of found) {
    const { track } = item;
    if (!claim(run, track.id, track.name, track.artist)) {
      dropped.push({ spotify_id: track.id, why: "the seed, the other track of the pair, a duplicate, or excluded" });
      continue;
    }
    const result = await grade(run, options.source, { name: track.name, artist: track.artist, reason: item.reason, weight: item.weight }, track, item.analysis);
    if (typeof result === "string") dropped.push({ spotify_id: track.id, why: result });
    else graded.push(result);
  }
  const picks = graded
    .sort((a, b) => b.quality - a.quality)
    .slice(0, run.count)
    .map(({ quality: _quality, ...pick }) => pick);
  return { picks, dropped };
}
