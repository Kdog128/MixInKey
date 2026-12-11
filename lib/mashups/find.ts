/**
 * The mashup finder (server): the other half of a mashup for a picked track.
 *
 * 1. Candidates from the recommendation engine: `recommendNextTracks`
 *    (tracks that mix out of the pick, verified on Spotify) plus the engine's
 *    cache pool, which adds tracks in a key one Phase 11 shift away. The
 *    engine leaves those out because they clash as a transition, but a
 *    pitched vocal fixes them. Cache tracks are held to the engine's own
 *    bar: real releases only (`isNonRelease`, `detectMixSegment`) and the
 *    seed's style (`styleMatch` ≥ `MIN_STYLE`), so radio rips, untagged
 *    uploads and other genres stay out. That check can ask Last.fm for an
 *    untagged track's genres, so it runs only on cache rows already within
 *    tempo and key, at most 4 at a time.
 * 2. Kept when within ±3 BPM and the vocal fits the instrumental's key, as
 *    is or shifted (`lib/mashups/rank.ts`).
 * 3. Energy, instrumentalness and genres for each (`traits`), and versions
 *    for the best 8 (one Spotify search each): acapellas and vocal mixes when
 *    looking for vocals, instrumentals, tools and dubs for the reverse.
 * 4. Ranked by key fit, BPM, genre and energy; ties go to ready-made parts.
 *
 * When looking for vocals, a known instrumental with no vocal version is left
 * out (there's no vocal to take). When looking for instrumentals, every
 * track stays: the Studio splits stems from any track.
 *
 * Used by `app/api/mashups/route.ts`. Key exports: `findMashups`,
 * `MATCH_LIMIT`.
 */
import { parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";
import type { FindInput, FindResult, MashupMatch, MashupTrack, Part, Version } from "@/lib/mashups/model";
import type { MashupProviders } from "@/lib/mashups/providers";
import { MAX_BPM_GAP, scoreMatch, sharedGenres, vocalKeyFit } from "@/lib/mashups/rank";
import { WANTED_VERSIONS, beatportSearch, sameSong } from "@/lib/mashups/versions";
import { createLimiter } from "@/lib/recs/limiter";
import { detectMixSegment } from "@/lib/recs/mix-segment";
import { MIN_STYLE, recommendNextTracks } from "@/lib/recs/next-track";
import { isNonRelease, primaryArtist } from "@/lib/recs/normalize";
import type { Defer } from "@/lib/recs/providers";
import { styleMatch, type StyleProfile } from "@/lib/recs/style";

export const MATCH_LIMIT = 10;
const ENGINE_PICKS = 12;
const VERSION_LOOKUPS = 8;
const INSTRUMENTAL = 0.5;
const SIMILAR_ARTISTS = 20;
/** Last.fm genre lookups for untagged cache tracks, at most this many at once. */
const STYLE_LOOKUPS = 4;

interface Candidate extends MashupTrack {
  key: CamelotKey;
  bpm: number;
  genres: string[];
  from: MashupMatch["from"];
  reason: string;
}

const READINESS: Array<Part | null> = ["acapella", "instrumental", "tool", "vocal_mix", "dub", "vocal_track", "instrumental_track", null];

function partOf(versions: Version[], instrumentalness: number | null, want: FindInput["want"]): Part | null {
  const ready = WANTED_VERSIONS[want].find((kind) => versions.some((v) => v.kind === kind));
  if (ready) return ready;
  if (instrumentalness == null) return null;
  const instrumental = instrumentalness >= INSTRUMENTAL;
  return want === "vocals" ? (instrumental ? null : "vocal_track") : instrumental ? "instrumental_track" : null;
}

export async function findMashups(
  { want, seed }: FindInput,
  {
    providers,
    userToken = null,
    defer,
  }: {
    providers: MashupProviders;
    userToken?: string | null;
    /** Runs the engine's slow web research after the response (the route passes `after`). */
    defer?: Defer;
  }
): Promise<FindResult> {
  const seedKey = parseMusicalKeyString(seed.camelot);
  if (!seedKey) throw new Error(`Invalid Camelot key: ${seed.camelot}`);
  const lead = primaryArtist(seed.artist);

  const [outcome, pool, profileGenres, similar] = await Promise.all([
    recommendNextTracks(
      { spotify_id: seed.spotify_id, camelot: seed.camelot, bpm: seed.bpm, name: seed.title, artist: seed.artist },
      { providers: providers.recs, count: ENGINE_PICKS, exclude: [seed.spotify_id], userToken, defer }
    ),
    providers.recs.cachePool().catch(() => []),
    seed.genres?.length ? seed.genres : providers.recs.artistGenres(lead).catch(() => [] as string[]),
    providers.recs.similarArtists(lead, SIMILAR_ARTISTS).catch(() => []),
  ]);
  const profile: StyleProfile = {
    title: seed.title,
    artists: seed.artist.split(/\s*,\s*/),
    genres: profileGenres,
    similar: similar.map((a) => ({ ...a, seed: lead })),
  };
  /** The engine's bar for its own cache picks: a real release in the seed's style. */
  const fitsStyle = async (title: string, artist: string, genres: string[]) => {
    if (isNonRelease(title) || detectMixSegment({ name: title, artist, album: "" }).lowConfidence) return false;
    const tags = genres.length ? genres : await providers.recs.artistGenres(primaryArtist(artist)).catch(() => []);
    return styleMatch(profile, { artist, genres: tags }).score >= MIN_STYLE;
  };

  const candidates = new Map<string, Candidate>();
  const add = (c: Omit<Candidate, "key"> & { camelot: string | null }) => {
    const key = c.camelot ? parseMusicalKeyString(c.camelot) : null;
    if (!key || !c.spotify_id || candidates.has(c.spotify_id) || Math.abs(c.bpm - seed.bpm) > MAX_BPM_GAP) return;
    if (c.spotify_id === seed.spotify_id || sameSong(seed, c)) return;
    candidates.set(c.spotify_id, { ...c, camelot: key.label, key });
  };
  for (const p of outcome.tracks) {
    add({ spotify_id: p.spotify_id, title: p.name, artist: p.artist, bpm: p.bpm, camelot: p.camelot, image: p.image, genres: [], from: "recs", reason: p.reason });
  }
  // A recs pick that's also in the cache takes the cache row's genres (the engine's picks carry none).
  for (const row of pool) {
    const pick = candidates.get(row.spotify_id);
    if (pick && pick.genres.length === 0 && row.genres?.length) pick.genres = row.genres;
  }
  /** A cache row's key: its Camelot label, else its musical key ("Am"). */
  const rowKey = (row: (typeof pool)[number]) => parseMusicalKeyString(row.camelot_label || row.musical_key || "");
  /** How the vocal sits on the instrumental, either way round; null when no ±3 shift fits. */
  const keyFit = (key: CamelotKey, bpm: number) => (want === "vocals" ? vocalKeyFit(seedKey, key, bpm) : vocalKeyFit(key, seedKey, seed.bpm));

  // The style check can ask Last.fm for an untagged track's genres, so it only runs on cache rows
  // that could otherwise match (tempo, key, not already a candidate), a few at a time.
  const eligible = pool.filter((row) => {
    if (!row.title || !row.artist || row.bpm == null || !row.spotify_id || row.spotify_id === seed.spotify_id) return false;
    if (candidates.has(row.spotify_id) || Math.abs(row.bpm - seed.bpm) > MAX_BPM_GAP) return false;
    const key = rowKey(row);
    return key != null && keyFit(key, row.bpm) != null;
  });
  const lookup = createLimiter(STYLE_LOOKUPS);
  const styled = await Promise.all(eligible.map((row) => lookup(async () => ((await fitsStyle(row.title!, row.artist!, row.genres ?? [])) ? row : null))));
  for (const row of styled) {
    if (!row?.title || !row.artist || row.bpm == null) continue;
    add({
      spotify_id: row.spotify_id,
      title: row.title,
      artist: row.artist,
      bpm: row.bpm,
      camelot: rowKey(row)?.label ?? null,
      image: row.artwork_url,
      genres: row.genres ?? [],
      from: "cache",
      reason: "From your cache",
    });
  }

  const fits = [...candidates.values()].flatMap((c) => {
    const key = keyFit(c.key, c.bpm);
    return key ? [{ c, key }] : [];
  });

  const traits = await providers.traits([seed.spotify_id, ...fits.map(({ c }) => c.spotify_id!)]).catch(() => new Map());
  const seedTraits = traits.get(seed.spotify_id);
  const seedGenres = profileGenres.length ? profileGenres : (seedTraits?.genres ?? []);
  const seedEnergy: number | null = seedTraits?.energy ?? null;

  const scored = fits.map(({ c, key }) => {
    const t = traits.get(c.spotify_id!);
    const genres = c.genres.length ? c.genres : (t?.genres ?? []);
    const energy: number | null = t?.energy ?? null;
    const shared = seedGenres.length && genres.length ? sharedGenres(seedGenres, genres) : null;
    return {
      c,
      key,
      energy,
      instrumentalness: (t?.instrumentalness ?? null) as number | null,
      shared,
      score: scoreMatch({ key, bpmGap: c.bpm - seed.bpm, genres: shared, energy: seedEnergy != null && energy != null ? [seedEnergy, energy] : null }),
    };
  });
  scored.sort((a, b) => b.score - a.score);

  const top = scored.slice(0, VERSION_LOOKUPS);
  const versions = await Promise.all(top.map(({ c }) => providers.versions(c).catch(() => [] as Version[])));

  const matches: MashupMatch[] = scored.flatMap((s, i) => {
    const found = (versions[i] ?? []).filter((v) => WANTED_VERSIONS[want].includes(v.kind));
    const part = partOf(found, s.instrumentalness, want);
    if (want === "vocals" && part == null && s.instrumentalness != null) return [];
    const { spotify_id, title, artist, bpm, camelot, image, from, reason } = s.c;
    return [
      {
        track: { spotify_id, title, artist, bpm, camelot, image },
        part,
        versions: found,
        beatport: beatportSearch(s.c, want),
        key: s.key,
        bpm_gap: s.c.bpm - seed.bpm,
        genres: s.shared ?? [],
        energy: s.energy,
        score: s.score,
        from,
        reason,
      },
    ];
  });
  matches.sort((a, b) => b.score - a.score || READINESS.indexOf(a.part) - READINESS.indexOf(b.part) || Math.abs(a.bpm_gap) - Math.abs(b.bpm_gap));

  const notes = [...outcome.notes];
  if (matches.length === 0) {
    notes.unshift(
      outcome.empty?.message ??
        `Nothing within ${MAX_BPM_GAP} BPM fits this key${want === "vocals" ? " with a vocal to take" : ""}, even one key shift away.`
    );
  }

  return {
    want,
    seed: {
      spotify_id: seed.spotify_id,
      title: seed.title,
      artist: seed.artist,
      bpm: seed.bpm,
      camelot: seedKey.label,
      image: seed.image ?? null,
      energy: seedEnergy,
      genres: seedGenres,
    },
    matches: matches.slice(0, MATCH_LIMIT),
    notes,
  };
}
