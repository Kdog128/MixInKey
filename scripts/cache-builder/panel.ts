/**
 * The fixed recommendation panel: 25 seeds (one a pair) scored the same way
 * every round, so rounds compare on the cache alone.
 *
 * What's Next runs the real engine (`recommendNextTracks`) and Bridge the real
 * path search (`findBridgePath`) over the cache as it would be after this
 * round. External answers the engine needs (similar artists, playlists,
 * searches, BPM lookups) are recorded the first time and replayed after that.
 * Without Last.fm/Spotify keys they come from keyless stand-ins: Deezer related
 * artists and top tracks, Deezer playlists, ReccoBeats search and features.
 *
 * Each pick earns a point per rule: genre fits the seed, clean title, not the
 * seed/pair (or a song inside it), first track by its artist, key and BPM mix.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { findBridgePath, type BridgeGraphNode } from "@/lib/bridge-path";
import { getKeyCompatibility, parseMusicalKeyString } from "@/lib/camelot";
import { fetchLastFmArtistTopTracks, fetchLastFmSimilarTracks } from "@/lib/lastfm";
import { detectMixSegment } from "@/lib/recs/mix-segment";
import { bpmGap, recommendNextTracks } from "@/lib/recs/next-track";
import { foldText, primaryArtist, splitArtists } from "@/lib/recs/normalize";
import { scanPublicPlaylists } from "@/lib/recs/playlists";
import type { RecsProviders } from "@/lib/recs/providers";
import { styleMatch, type StyleProfile } from "@/lib/recs/style";
import type { SpotifyTrackResult } from "@/lib/spotify-track";
import type { TracksCacheRow } from "@/lib/tracks-cache";
import { artistTokens, RecordingIndex, sameRecording, titleKey } from "./dedupe";
import { canonicalVersion, consensus, rejectReason, type Vote } from "./quality";
import { hasBpmKey, type CacheRow } from "./schema";
import {
  artistCatalog,
  artistGenres,
  audioFeatures,
  deezerByIsrc,
  deezerSearch,
  deezerTopTracks,
  findArtist,
  has,
  searchTracksByTitle,
  similarArtists,
  tracksById,
} from "./sources";
import type { BuilderState } from "./state";

export const PANEL_PATH = "scripts/cache-builder/panel.json";

/** The panel as chosen; `panel --init` resolves it to Spotify ids, BPM and key in panel.json. */
const PANEL_SEEDS: Array<{
  title: string;
  artist: string;
  after?: { title: string; artist: string };
  /** As production has it (tracks_cache, read 2026-12-09). */
  known?: Pick<PanelTrack, "spotify_id" | "name" | "artist" | "bpm" | "camelot">;
  /** The seed's genre as a DJ would file it, added to its artist's tags. */
  genre: string;
  note: string;
}> = [
  {
    title: "DON'T BELIEVE IT",
    artist: "John Summit",
    known: { spotify_id: "5TbTOkgK8UAjtjIuIVPAjE", name: "DON'T BELIEVE IT", artist: "John Summit, Absolutely", bpm: 128, camelot: "4B" },
    genre: "tech house", note: "the production failure",
  },
  {
    title: "Witch Doctor (Hot Since 82 Remix) / U Won't C Me",
    artist: "John Summit",
    after: { title: "Edge Of The World", artist: "MEDUZA" },
    genre: "tech house", note: "pair: Edge Of The World → DJ-mix mashup",
  },
  { title: "Cola", artist: "CamelPhat", genre: "tech house", note: "tech house" },
  { title: "Losing It", artist: "FISHER", genre: "tech house", note: "tech house" },
  { title: "Piece Of Your Heart", artist: "MEDUZA", genre: "house", note: "house" },
  { title: "Turn Off The Lights", artist: "Chris Lake", genre: "tech house", note: "tech house" },
  { title: "Where You Are", artist: "John Summit", genre: "house", note: "house" },
  { title: "Show Me Love", artist: "Robin S", genre: "house", note: "classic house" },
  { title: "Hey Hey", artist: "Dennis Ferrer", genre: "deep house", note: "deep house" },
  { title: "Gecko (Overdrive)", artist: "Oliver Heldens", genre: "future house", note: "future house" },
  { title: "Music Sounds Better With You", artist: "Stardust", genre: "french house", note: "French house / disco" },
  { title: "Flowers", artist: "Sweet Female Attitude", genre: "uk garage", note: "UK garage" },
  { title: "Re-Rewind (The Crowd Say Bo Selecta)", artist: "Artful Dodger", genre: "uk garage", note: "UK garage" },
  { title: "B.O.T.A. (Baddest Of Them All)", artist: "Eliza Rose", genre: "uk garage", note: "UK garage / house" },
  { title: "Sweet Like Chocolate", artist: "Shanks & Bigfoot", genre: "uk garage", note: "UK garage" },
  { title: "Gotta Get Thru This", artist: "Daniel Bedingfield", genre: "uk garage", note: "UK garage" },
  { title: "Jerusalema", artist: "Master KG", genre: "afro house", note: "Afro house" },
  { title: "Mwaki", artist: "Zerb", genre: "afro house", note: "Afro house" },
  { title: "Drive", artist: "Black Coffee", genre: "afro house", note: "Afro house" },
  { title: "Move", artist: "Adam Port", genre: "afro house", note: "Afro house" },
  { title: "Water", artist: "Tyla", genre: "amapiano", note: "amapiano" },
  { title: "Lady (Hear Me Tonight)", artist: "Modjo", genre: "french house", note: "French house / disco" },
  { title: "Padam Padam", artist: "Kylie Minogue", genre: "dance pop", note: "crowd-pleaser" },
  { title: "l0st the pl0t", artist: "Becky Hill", genre: "house", note: "new release (2026-10-30)" },
  { title: "Say Something", artist: "Sonny Fodera", genre: "tech house", note: "new release (2026-08-21)" },
];

export interface PanelTrack {
  spotify_id: string;
  name: string;
  artist: string;
  album: string;
  bpm: number;
  camelot: string;
  genres: string[];
}

export interface PanelSeed {
  note: string;
  track: PanelTrack;
  /** Track 1 of a pair (What's Next runs for `track`, paired with this). */
  paired: PanelTrack | null;
  /** Bridge target: Track 2 for a pair, else the next panel seed whose key doesn't mix with this one. */
  bridgeTo: string;
}

type Analyze = (previewUrl: string) => Promise<{ bpm: number; camelot: string } | null>;

/**
 * A seed as the app would see it: the production cache row if there is one,
 * else the canonical version from the artist's ReccoBeats catalogue, else
 * Deezer (songs ReccoBeats doesn't have yet; id `deezer:<id>`). BPM/key by
 * the same consensus as the builder.
 */
async function resolve(title: string, artist: string, pool: CacheRow[], analyze: Analyze): Promise<PanelTrack | null> {
  const want = { title, artist };
  const genres = (await artistGenres(primaryArtist(artist))) ?? [];
  const cached = pool.find((r) => r.title && r.artist && hasBpmKey(r) && sameRecording(want, { title: r.title, artist: r.artist }));
  // Rows may carry only `musical_key` ("A minor"); the panel stores Camelot labels.
  const cachedKey = cached ? parseMusicalKeyString(cached.camelot_label ?? cached.musical_key ?? "") : null;
  if (cached && cachedKey) {
    return { spotify_id: cached.spotify_id, name: cached.title!, artist: cached.artist!, album: "", bpm: cached.bpm!, camelot: cachedKey.label, genres };
  }
  const found = await findArtist(primaryArtist(artist));
  const versions = found ? (await artistCatalog(found.id, 10)).filter((t) => titleKey(t.title) === titleKey(title) && !rejectReason({ title: t.title, artist: t.artists.join(", ") })) : [];
  const votes: Vote[] = [];
  let track: Omit<PanelTrack, "bpm" | "camelot"> | null = null;
  let preview: string | null = null;
  if (versions.length) {
    const pick = canonicalVersion(versions);
    track = { spotify_id: pick.spotifyId, name: pick.title, artist: pick.artists.join(", "), album: "", genres };
    const f = (await audioFeatures([pick.spotifyId])).get(pick.spotifyId);
    if (f) votes.push({ source: "reccobeats", bpm: f.bpm, camelot: f.camelot });
    const dz = pick.isrc ? await deezerByIsrc(pick.isrc) : null;
    if (dz?.bpm) votes.push({ source: "deezer", bpm: dz.bpm });
    preview = dz?.preview ?? null;
  } else {
    const dz = (await deezerSearch(title, primaryArtist(artist))).find((t) => titleKey(t.title) === titleKey(title));
    if (dz) {
      track = { spotify_id: `deezer:${dz.id}`, name: dz.title, artist: dz.artist, album: "", genres };
      preview = dz.preview;
    }
  }
  if (!track) return null;
  const essentia = preview ? await analyze(preview) : null;
  if (essentia) votes.push({ source: "essentia", ...essentia });
  const c = consensus(votes, "crowd");
  return c.bpm && c.camelot ? { ...track, bpm: c.bpm, camelot: c.camelot.label } : null;
}

/** Resolve the seeds to Spotify ids with BPM/key and freeze them in panel.json. */
export async function initPanel(pool: CacheRow[], analyze: Analyze, log: (line: string) => void): Promise<PanelSeed[]> {
  const resolved: Array<{ note: string; track: PanelTrack; paired: PanelTrack | null }> = [];
  for (const seed of PANEL_SEEDS) {
    const track = seed.known
      ? { ...seed.known, album: "", genres: (await artistGenres(primaryArtist(seed.artist))) ?? [] }
      : await resolve(seed.title, seed.artist, pool, analyze);
    const paired = seed.after ? await resolve(seed.after.title, seed.after.artist, pool, analyze) : null;
    if (track) track.genres = [...new Set([seed.genre, ...track.genres])];
    if (!track || (seed.after && !paired)) {
      log(`  panel: could not resolve "${seed.title}" — ${seed.artist}`);
      continue;
    }
    log(`  panel: ${track.name} — ${track.artist} (${track.spotify_id}, ${track.bpm} BPM, ${track.camelot})`);
    resolved.push({ note: seed.note, track, paired });
  }
  const seeds = assignBridgeTargets(resolved.map((s) => ({ ...s, bridgeTo: "" })));
  savePanel(seeds);
  return seeds;
}

/** Steps around the Camelot wheel, plus one for a minor/major switch. */
function wheelDistance(a: string, b: string): number {
  const [na, nb] = [parseInt(a, 10), parseInt(b, 10)];
  const around = Math.min((na - nb + 12) % 12, (nb - na + 12) % 12);
  return around + (a.slice(-1) === b.slice(-1) ? 0 : 1);
}

/**
 * Bridge target for each single seed: the next seed (in panel order) whose key
 * doesn't mix with it but is 2–4 steps away and within 10 % BPM, so a path of
 * at most `MAX_INTERMEDIATE_HOPS` can exist. A pair bridges Track 1 → Track 2.
 */
export function assignBridgeTargets(seeds: PanelSeed[]): PanelSeed[] {
  return seeds.map((s, i) => {
    if (s.paired) return { ...s, bridgeTo: s.track.spotify_id };
    const key = parseMusicalKeyString(s.track.camelot)!;
    const others = [...seeds.slice(i + 1), ...seeds.slice(0, i)].filter((o) => !o.paired);
    const clashes = others.filter((o) => getKeyCompatibility(key, parseMusicalKeyString(o.track.camelot)!).type === "incompatible");
    const reachable = clashes.filter((o) => wheelDistance(s.track.camelot, o.track.camelot) <= 4);
    const target = reachable.find((o) => bpmGap(s.track.bpm, o.track.bpm) <= 0.1) ?? reachable[0] ?? clashes[0] ?? others[0];
    if (!target) throw new Error(`No bridge target for "${s.track.name}": no other single seed resolved`);
    return { ...s, bridgeTo: target.track.spotify_id };
  });
}

export function savePanel(seeds: PanelSeed[]): void {
  writeFileSync(PANEL_PATH, `${JSON.stringify(seeds, null, 2)}\n`);
}

export const loadPanel = (): PanelSeed[] => JSON.parse(readFileSync(PANEL_PATH, "utf8")) as PanelSeed[];

// ── Providers: the cache under test plus frozen external answers ────────────

function remember<T>(state: BuilderState, key: string, fetch: () => Promise<T>): Promise<T> {
  if (key in state.panelMemo) return Promise.resolve(state.panelMemo[key] as T);
  return fetch().then((value) => {
    state.panelMemo[key] = value ?? null;
    return value;
  });
}

const toResult = (row: { spotify_id: string; title: string; artist: string; artwork_url?: string | null; release_date?: string | null; isrc?: string | null }): SpotifyTrackResult => ({
  id: row.spotify_id,
  name: row.title,
  artist: row.artist,
  artist_id: null,
  album: "",
  image: row.artwork_url ?? null,
  preview_url: null,
  duration_ms: 0,
  popularity: 0,
  explicit: false,
  release_date: row.release_date ?? null,
  isrc: row.isrc ?? null,
});

export function panelProviders(state: BuilderState, pool: CacheRow[]): RecsProviders {
  // Merged duplicates (`canonical_id`) are out of production's pool, so out of the panel's too.
  const usable = pool.filter((row) => hasBpmKey(row) && !row.canonical_id);
  const byId = new Map(pool.map((row) => [row.spotify_id, row]));
  const index = new RecordingIndex<CacheRow>();
  for (const row of usable) index.add({ title: row.title ?? "", artist: row.artist ?? "", isrc: row.isrc }, row);

  return {
    async trackMetadata(id) {
      const row = byId.get(id);
      if (row?.title && row.artist) return { name: row.title, artist: row.artist, album: "", release_date: row.release_date, image: row.artwork_url };
      const meta = await remember(state, `meta:${id}`, async () => (await tracksById([id]))[0] ?? null);
      return meta ? { name: meta.title, artist: meta.artists.join(", "), album: "", release_date: null, image: null } : null;
    },
    similarTracks: (title, artist, limit) =>
      remember(state, `similarTracks:${foldText(title)}:${foldText(artist)}`, async () =>
        has.lastfm() ? fetchLastFmSimilarTracks(title, artist, limit).catch(() => []) : []
      ),
    similarArtists: (artist, limit) => remember(state, `similarArtists:${foldText(artist)}:${limit}`, () => similarArtists(artist, limit)),
    artistTopTracks: (artist, limit) =>
      remember(state, `topTracks:${foldText(artist)}:${limit}`, async () =>
        has.lastfm() ? fetchLastFmArtistTopTracks(artist, limit).catch(() => []) : deezerTopTracks(artist, limit)
      ),
    artistGenres: (artist) => {
      const known = state.artistGenres[foldText(artist)];
      return known ? Promise.resolve(known) : remember(state, `genres:${foldText(artist)}`, async () => (await artistGenres(artist)) ?? []);
    },
    async trackGenres(ids) {
      return new Map(ids.flatMap((id) => (byId.get(id)?.genres?.length ? [[id, byId.get(id)!.genres!] as const] : [])));
    },
    publicPlaylists: (query) => remember(state, `playlists:${foldText(query)}`, () => scanPublicPlaylists(query).catch(() => [])),
    // Sources the panel doesn't model: they need live research or Spotify's catalogue, not the cache.
    ownPlaylists: async () => null,
    djSets: async () => [],
    beatportCharts: async () => null,
    beatportReleases: async () => new Map(),
    labelTracks: async () => [],
    remixesBy: async () => [],
    newReleases: async () => [],
    // Panel requests carry no vibe, so the engine never asks for audio energy.
    energies: async () => new Map(),
    async searchTrack(title, artist) {
      const cached = index.find({ title, artist });
      if (cached?.title && cached.artist) return toResult({ ...cached, title: cached.title, artist: cached.artist });
      return remember(state, `search:${titleKey(title)}:${foldText(primaryArtist(artist))}`, async () => {
        const credits = artistTokens(artist);
        const hit = (await searchTracksByTitle(title, 1))
          .filter((t) => titleKey(t.title) === titleKey(title) && t.artists.some((a) => credits.has(foldText(a))))
          .sort((a, b) => b.popularity - a.popularity)[0];
        return hit ? toResult({ spotify_id: hit.spotifyId, title: hit.title, artist: hit.artists.join(", "), isrc: hit.isrc }) : null;
      });
    },
    async cachedAnalysis(ids) {
      return new Map(
        ids.flatMap((id) => {
          const row = byId.get(id);
          const camelot = row && hasBpmKey(row) ? parseMusicalKeyString(row.camelot_label ?? row.musical_key ?? "") : null;
          return row && camelot ? [[id, { bpm: row.bpm, camelot }] as const] : [];
        })
      );
    },
    async lookupAnalysis(id) {
      // A failed lookup isn't remembered (remember only stores answers) and counts as no analysis.
      const f = await remember(state, `features:${id}`, async () => (await audioFeatures([id])).get(id) ?? null).catch(() => null);
      return { bpm: f?.bpm ?? null, camelot: f?.camelot ? parseMusicalKeyString(f.camelot) : null };
    },
    cachePool: async () => usable as TracksCacheRow[],
    rateLimited: () => false,
  };
}

// ── Scoring ─────────────────────────────────────────────────────────────────

export interface ScoredPick {
  name: string;
  artist: string;
  bpm: number;
  camelot: string;
  source?: string;
  /** Rules failed, empty when the pick is clean. */
  failed: string[];
}

export interface SeedResult {
  seed: string;
  whatsNext: ScoredPick[];
  bridge: { complete: boolean; hops: ScoredPick[] };
  /** 0–1. */
  score: number;
}

const WHATS_NEXT_SLOTS = 3;
const RULES = 5;
const MAX_MIX_GAP = 0.08;

interface Judge {
  profile: StyleProfile;
  /** Genre tags for a pick: its cache row's, else its lead artist's. */
  genres: (pick: { spotify_id: string; artist: string }) => Promise<string[]>;
}

/**
 * `alternatives` (What's Next): each pick must mix from the seed. `path` (Bridge): each hop must mix
 * from the one before it.
 */
async function scorePicks(
  seed: PanelSeed,
  judge: Judge,
  picks: Array<{ spotify_id: string; name: string; artist: string; bpm: number; camelot: string; source?: string }>,
  from: PanelTrack,
  mode: "alternatives" | "path"
): Promise<ScoredPick[]> {
  const { profile } = judge;
  const blocked = [seed.track, ...(seed.paired ? [seed.paired] : [])].flatMap((t) => [
    { title: t.name, artist: t.artist },
    ...detectMixSegment({ name: t.name, artist: t.artist }).originals.map((o) => ({ title: o.title, artist: t.artist })),
  ]);
  const usedArtists = new Set<string>();
  let previous = { bpm: from.bpm, camelot: from.camelot };
  const scored: ScoredPick[] = [];
  for (const pick of picks) {
    const failed: string[] = [];
    if (styleMatch(profile, { artist: pick.artist, genres: await judge.genres(pick) }).score < 0.45) failed.push("genre");
    if (rejectReason({ title: pick.name, artist: pick.artist })) failed.push("junk title");
    if (blocked.some((b) => sameRecording(b, { title: pick.name, artist: pick.artist }))) failed.push("repeats seed/pair");
    const lead = foldText(primaryArtist(pick.artist));
    if (usedArtists.has(lead)) failed.push("artist repeat");
    usedArtists.add(lead);
    if (!mixes(previous, pick)) failed.push("key/BPM");
    if (mode === "path") previous = { bpm: pick.bpm, camelot: pick.camelot };
    scored.push({ name: pick.name, artist: pick.artist, bpm: pick.bpm, camelot: pick.camelot, source: pick.source, failed });
  }
  return scored;
}
/** Compatible keys and BPM within `MAX_MIX_GAP` (half/double time counts). */
function mixes(from: { bpm: number; camelot: string }, to: { bpm: number; camelot: string }): boolean {
  const a = parseMusicalKeyString(from.camelot);
  const b = parseMusicalKeyString(to.camelot);
  return Boolean(a && b) && getKeyCompatibility(a!, b!).type !== "incompatible" && bpmGap(from.bpm, to.bpm) <= MAX_MIX_GAP;
}

const points = (picks: ScoredPick[]) => picks.reduce((sum, p) => sum + RULES - p.failed.length, 0);

export async function runPanel(
  state: BuilderState,
  pool: CacheRow[],
  seeds: PanelSeed[],
  onSeed: (result: SeedResult) => void = () => {}
): Promise<{ score: number; results: SeedResult[] }> {
  const providers = panelProviders(state, pool);
  const byId = new Map(pool.map((row) => [row.spotify_id, row]));
  const nodes: BridgeGraphNode[] = pool.flatMap((row) => {
    const camelot = hasBpmKey(row) && !row.canonical_id ? parseMusicalKeyString(row.camelot_label ?? row.musical_key ?? "") : null;
    return camelot && row.bpm ? [{ id: row.spotify_id, name: row.title ?? "", artist: row.artist ?? "", image: null, bpm: row.bpm, camelot }] : [];
  });
  const tracks = new Map(seeds.flatMap((s) => [s.track, ...(s.paired ? [s.paired] : [])]).map((t) => [t.spotify_id, t]));
  const results: SeedResult[] = [];

  for (const seed of seeds) {
    const credits = splitArtists(seed.track.artist).slice(0, 2);
    const similar = (await Promise.all(credits.map(async (a) => (await providers.similarArtists(a, 15)).map((s) => ({ ...s, seed: a }))))).flat();
    const judge: Judge = {
      profile: { title: seed.track.name, artists: credits, genres: seed.track.genres, similar },
      // Like the engine: empty cached tags fall back to the artist's.
      genres: async (pick) => {
        const cached = byId.get(pick.spotify_id)?.genres;
        return cached?.length ? cached : providers.artistGenres(primaryArtist(pick.artist));
      },
    };
    const outcome = await recommendNextTracks(
      { spotify_id: seed.track.spotify_id, camelot: seed.track.camelot, bpm: seed.track.bpm, name: seed.track.name, artist: seed.track.artist },
      { providers, pairedWith: seed.paired ? { spotify_id: seed.paired.spotify_id, name: seed.paired.name, artist: seed.paired.artist } : null, now: Date.parse("2026-12-10") }
    );
    const whatsNext = await scorePicks(seed, judge, outcome.tracks, seed.track, "alternatives");

    const start = seed.paired ?? seed.track;
    const end = tracks.get(seed.bridgeTo)!;
    const graph = [
      ...nodes.filter((n) => n.id !== start.spotify_id && n.id !== end.spotify_id),
      ...[start, end].map((t) => ({ id: t.spotify_id, name: t.name, artist: t.artist, image: null, bpm: t.bpm, camelot: parseMusicalKeyString(t.camelot)! })),
    ];
    const path = findBridgePath(graph, start.spotify_id, end.spotify_id);
    const inner = (path?.nodes ?? []).slice(1, path?.complete ? -1 : undefined);
    const hops = await scorePicks(
      seed,
      judge,
      inner.map((n) => ({ spotify_id: n.id, name: n.name, artist: n.artist, bpm: n.bpm, camelot: n.camelot.label })),
      start,
      "path"
    );
    // The last edge (last hop, or the start for a direct path, into the target) is held to the same key/BPM rule.
    const last = inner.at(-1) ?? { bpm: start.bpm, camelot: parseMusicalKeyString(start.camelot)! };
    const lastEdgeMixes = Boolean(path?.complete) && mixes({ bpm: last.bpm, camelot: last.camelot.label }, end);
    const bridgeScore = !path?.complete ? 0 : (points(hops) + Number(lastEdgeMixes)) / (RULES * hops.length + 1);
    const score = 0.6 * (points(whatsNext) / (RULES * WHATS_NEXT_SLOTS)) + 0.4 * bridgeScore;
    const result = { seed: `${seed.track.name} — ${seed.track.artist}`, whatsNext, bridge: { complete: Boolean(path?.complete), hops }, score };
    results.push(result);
    onSeed(result);
  }
  const score = Math.round((1000 * results.reduce((sum, r) => sum + r.score, 0)) / Math.max(results.length, 1)) / 10;
  return { score, results };
}
