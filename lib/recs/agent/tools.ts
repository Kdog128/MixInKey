/**
 * The recommendation tools, shared by the Claude agent (`run.ts`) and the
 * MCP server (`lib/recs/mcp-server.ts`). Every tool is read-only and backed
 * by the engine's providers, so it runs the same live, in mock mode, and in
 * tests.
 *
 * A `ToolLedger` records what the tools actually returned — which Spotify ids
 * exist and their BPM/key — so the agent's final picks can be checked against
 * tool output rather than trusted.
 */
import { z } from "zod";
import { getKeyCompatibility, parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";
import { rankNextTracksFromCacheRows } from "@/lib/next-track-cache";
import { chartLabel, rankChartNeighbours } from "@/lib/recs/beatport";
import { bpmGap, MAX_BPM_GAP } from "@/lib/recs/next-track";
import { rankCooccurrence } from "@/lib/recs/playlists";
import type { Defer, RecsProviders, TrackAnalysis } from "@/lib/recs/providers";
import { rankSetCooccurrence } from "@/lib/recs/sets";

export interface LedgerTrack {
  spotify_id: string;
  name: string;
  artist: string;
  image: string | null;
  album: string | null;
  /** Spotify's 0–100, when the tool saw it: the popularity slider scores by it. */
  popularity?: number;
  /** Spotify's release date, when the tool saw it: "New this week" goes by it. */
  release_date?: string | null;
}

/** What the tools returned during one run. */
export class ToolLedger {
  readonly tracks = new Map<string, LedgerTrack>();
  readonly analyses = new Map<string, { bpm: number; camelot: CamelotKey }>();

  noteTrack(track: LedgerTrack): void {
    // A tool that didn't see the album, popularity or release date keeps what an earlier one did.
    const known = this.tracks.get(track.spotify_id);
    this.tracks.set(track.spotify_id, {
      ...track,
      album: track.album ?? known?.album ?? null,
      popularity: track.popularity ?? known?.popularity,
      release_date: track.release_date ?? known?.release_date,
    });
  }

  noteAnalysis(spotifyId: string, analysis: TrackAnalysis): void {
    if (analysis.bpm != null && analysis.camelot) {
      this.analyses.set(spotifyId, { bpm: analysis.bpm, camelot: analysis.camelot });
    }
  }
}

const title = z.string().trim().min(1).max(200);
const artist = z.string().trim().min(1).max(200);
const camelot = z.string().trim().min(2).max(12).describe('Camelot key such as "8A", or a musical key such as "A minor"');
const bpm = z.number().positive().max(300).describe("Tempo in BPM");
const spotifyId = z.string().trim().min(1).max(64);

export const toolSchemas = {
  search_tracks: z.object({
    tracks: z
      .array(z.object({ title, artist }))
      .min(1)
      .max(8)
      .describe("Title/artist pairs to look up on Spotify"),
  }),
  get_bpm_key: z.object({
    spotify_ids: z.array(spotifyId).min(1).max(8).describe("Spotify track ids from search_tracks"),
  }),
  check_compatibility: z.object({
    from: z.object({ camelot, bpm }).describe("The track being mixed out of"),
    candidates: z
      .array(z.object({ spotify_id: spotifyId.optional(), camelot, bpm }))
      .min(1)
      .max(12),
  }),
  lastfm_similar: z.object({
    title,
    artist,
    limit: z.number().int().min(1).max(30).optional().describe("Max similar tracks (default 15)"),
  }),
  playlist_cooccurrence: z.object({
    title,
    artist,
    limit: z.number().int().min(1).max(30).optional().describe("Max tracks (default 15)"),
  }),
  dj_sets: z.object({
    title,
    artist,
    limit: z.number().int().min(1).max(20).optional().describe("Max tracks (default 10)"),
  }),
  beatport_charts: z.object({
    title,
    artist,
    limit: z.number().int().min(1).max(20).optional().describe("Max tracks (default 10)"),
  }),
  cache_pool: z.object({
    camelot,
    bpm,
    limit: z.number().int().min(1).max(20).optional().describe("Max tracks (default 8)"),
    exclude_spotify_ids: z.array(spotifyId).max(50).optional(),
  }),
};

export type ToolName = keyof typeof toolSchemas;
type Input<T extends ToolName> = z.infer<(typeof toolSchemas)[T]>;

export const toolDescriptions: Record<ToolName, string> = {
  search_tracks:
    "Find tracks on Spotify by title and artist. Returns the Spotify id, exact title, credited artists and release date, or found: false.",
  get_bpm_key:
    "Get the BPM and Camelot key for Spotify track ids, from MixInKey's cache and BPM/key providers. null means no provider knows the track.",
  check_compatibility:
    "Check whether candidates mix out of a track: Camelot key relation, tempo gap (half/double time counts as a match), and a compatible yes/no.",
  lastfm_similar:
    "Tracks Last.fm listeners play alongside a track, plus similar artists. Often empty for brand-new releases.",
  playlist_cooccurrence:
    "Tracks placed near a track in user-made public playlists (people who played X also played Y), strongest first.",
  dj_sets:
    "Tracks DJs played right after, right before or near a track in public DJ-set tracklists, strongest first, with the sets and links.",
  beatport_charts:
    "Tracks on the same Beatport DJ or genre charts as a track, plus the track's Beatport release (mix name, label, BPM, key) when known.",
  cache_pool:
    "Tracks MixInKey has already analysed (verified BPM and key) that mix from a Camelot key and BPM.",
};

function compatibility(fromKey: CamelotKey, fromBpm: number, key: CamelotKey, tempo: number) {
  const relation = getKeyCompatibility(fromKey, key);
  const gap = bpmGap(fromBpm, tempo);
  return {
    key_relation: relation.label,
    key_score: relation.score,
    bpm_gap_pct: Math.round(gap * 1000) / 10,
    compatible: relation.type !== "incompatible" && gap <= MAX_BPM_GAP,
  };
}

/** A track's BPM and key: the cached values, with whatever the cache lacks filled in by a lookup. */
export async function completeAnalysis(providers: RecsProviders, spotifyId: string, cached?: TrackAnalysis): Promise<TrackAnalysis> {
  if (cached?.camelot && cached.bpm != null) return cached;
  const found = await providers.lookupAnalysis(spotifyId);
  return { bpm: cached?.bpm ?? found.bpm, camelot: cached?.camelot ?? found.camelot };
}

function parseKey(value: string): CamelotKey {
  const key = parseMusicalKeyString(value);
  if (!key) throw new Error(`Unrecognised key "${value}"`);
  return key;
}

/**
 * Tool implementations. Each returns plain JSON and records verified facts in
 * `ledger`. `defer` lets slow web research (DJ sets, Beatport) finish after
 * the response, as in the engine.
 */
export function createTools(providers: RecsProviders, { ledger = new ToolLedger(), defer }: { ledger?: ToolLedger; defer?: Defer } = {}) {
  return {
    ledger,

    async search_tracks({ tracks }: Input<"search_tracks">) {
      const found = await Promise.all(tracks.map((t) => providers.searchTrack(t.title, t.artist)));
      return {
        results: tracks.map((query, i) => {
          const track = found[i];
          if (!track) return { query, found: false };
          const { id, name, artist, image, album, popularity, release_date } = track;
          ledger.noteTrack({ spotify_id: id, name, artist, image, album, popularity, release_date });
          return {
            query,
            found: true,
            track: {
              spotify_id: track.id,
              name: track.name,
              artist: track.artist,
              album: track.album,
              release_date: track.release_date,
            },
          };
        }),
      };
    },

    async get_bpm_key({ spotify_ids }: Input<"get_bpm_key">) {
      const ids = [...new Set(spotify_ids)];
      const cached = await providers.cachedAnalysis(ids);
      const analyses = await Promise.all(ids.map((id) => completeAnalysis(providers, id, cached.get(id))));
      return {
        results: ids.map((id, i) => {
          ledger.noteAnalysis(id, analyses[i]);
          return { spotify_id: id, bpm: analyses[i].bpm, camelot: analyses[i].camelot?.label ?? null };
        }),
      };
    },

    async check_compatibility({ from, candidates }: Input<"check_compatibility">) {
      const fromKey = parseKey(from.camelot);
      return {
        from: `${fromKey.label} @ ${from.bpm} BPM`,
        results: candidates.map((c) => {
          const key = parseMusicalKeyString(c.camelot);
          if (!key) return { ...c, compatible: false, error: `Unrecognised key "${c.camelot}"` };
          return { spotify_id: c.spotify_id, camelot: key.label, bpm: c.bpm, ...compatibility(fromKey, from.bpm, key, c.bpm) };
        }),
      };
    },

    async lastfm_similar({ title, artist, limit = 15 }: Input<"lastfm_similar">) {
      const [tracks, artists] = await Promise.all([
        providers.similarTracks(title, artist, limit),
        providers.similarArtists(artist, 8),
      ]);
      return { similar_tracks: tracks, similar_artists: artists };
    },

    async playlist_cooccurrence({ title, artist, limit = 15 }: Input<"playlist_cooccurrence">) {
      const playlists = await providers.publicPlaylists(`${title} ${artist}`);
      const ranked = rankCooccurrence(playlists, [{ title, artist }]).slice(0, limit);
      for (const t of ranked) {
        if (t.spotify) {
          const { id, name, artist, image, album, popularity, release_date } = t.spotify;
          ledger.noteTrack({ spotify_id: id, name, artist, image, album, popularity, release_date });
        }
      }
      return {
        playlists_scanned: playlists.length,
        tracks: ranked.map((t) => ({
          title: t.title,
          artist: t.artist,
          spotify_id: t.spotify?.id ?? null,
          playlists: t.playlists,
          played_right_after: t.after,
          strength: Math.round(t.strength * 100) / 100,
        })),
      };
    },

    async dj_sets({ title, artist, limit = 10 }: Input<"dj_sets">) {
      const sets = await providers.djSets(title, artist, { defer });
      const ranked = rankSetCooccurrence(sets, [{ title, artist }]).slice(0, limit);
      return {
        sets_found: new Set(sets.map((s) => s.url)).size,
        tracks: ranked.map((t) => ({
          title: t.title,
          artist: t.artist,
          played_right_after: t.after,
          played_right_before: t.before,
          strength: Math.round(t.strength * 100) / 100,
          sets: t.sets.slice(0, 3).map((s) => ({ title: s.title, dj: s.dj, date: s.date, url: s.url, relation: s.relation })),
        })),
      };
    },

    async beatport_charts({ title, artist, limit = 10 }: Input<"beatport_charts">) {
      const found = await providers.beatportCharts(title, artist, { defer });
      const ranked = rankChartNeighbours(found?.charts ?? [], [{ title, artist }]).slice(0, limit);
      return {
        release: found?.release ?? null,
        tracks: ranked.map((t) => ({
          title: t.title,
          artist: t.artist,
          strength: Math.round(t.strength * 100) / 100,
          charts: t.charts.slice(0, 3).map(chartLabel),
        })),
      };
    },

    async cache_pool({ camelot, bpm, limit = 8, exclude_spotify_ids = [] }: Input<"cache_pool">) {
      const key = parseKey(camelot);
      // Off-tempo rows out first: ranked with the rest, a close key at the wrong BPM can fill the limit.
      const rows = (await providers.cachePool()).filter((row) => row.bpm != null && bpmGap(bpm, row.bpm) <= MAX_BPM_GAP);
      const ranked = rankNextTracksFromCacheRows(
        { spotify_id: "", camelot: key.label, bpm },
        key,
        rows,
        new Set(exclude_spotify_ids),
        limit
      );
      return {
        tracks: ranked.flatMap((t) => {
          if (t.bpm == null) return [];
          const trackKey = parseKey(t.camelot);
          ledger.noteTrack({ spotify_id: t.spotify_id, name: t.name, artist: t.artist, image: t.image, album: null });
          ledger.noteAnalysis(t.spotify_id, { bpm: t.bpm, camelot: trackKey });
          return [{ spotify_id: t.spotify_id, name: t.name, artist: t.artist, bpm: t.bpm, camelot: t.camelot, ...compatibility(key, bpm, trackKey, t.bpm) }];
        }),
      };
    },
  };
}

export type RecsTools = ReturnType<typeof createTools>;
