/**
 * One round: grow the artist frontier from the cache's own artists, genre
 * playlists and tags, then take artists lane by lane (60/25/15 mix) and stage
 * the best releases from each catalogue — filtered, deduplicated, analysed by
 * every free source plus Essentia, tie-broken by paid ones within the caps.
 * Resumable: state is saved after every artist and a round picks up where it
 * stopped.
 */
import { createLimiter } from "@/lib/recs/limiter";
import { cleanTitle, foldText, primaryArtist } from "@/lib/recs/normalize";
import { RecordingIndex, titleKey } from "./dedupe";
import { ESSENTIA_PROFILE } from "./essentia";
import { laneQuotas, LANES, type LaneName } from "./lanes";
import { canonicalVersion, consensus, foldBpm, rejectReason, type Consensus, type RejectReason, type Vote, type VoteSource } from "./quality";
import { hasBpmKey, type SourceReadings } from "./schema";
import {
  acousticBrainzVote,
  artistCatalog,
  artistGenres,
  audioFeatures,
  deezerByIsrc,
  deezerPlaylistArtists,
  deezerPlaylists,
  findArtist,
  getSongBpmVote,
  has,
  lastFmTagArtists,
  lastFmTagTrackArtists,
  similarArtists,
  soundNetVote,
  spotifyPlaylistArtists,
  tracksById,
  type CatalogTrack,
  type Features,
} from "./sources";
import { takeSoundNet, type BuilderState, type Caps, type RoundRecord, type SeedArtist, type StagedTrack } from "./state";

export interface BuildOptions {
  dryRun: boolean;
  roundSize: number;
  lanes: LaneName[];
  /** Stop starting new artists after this long (the round resumes next run). */
  deadline: number;
  caps: Caps;
  analyze: (previewUrl: string) => Promise<{ bpm: number; camelot: string } | null>;
  log: (line: string) => void;
  /** Persist state (called after every artist). */
  save: () => void;
}

const MAX_CATALOG_PAGES = Number(process.env.CACHE_BUILDER_CATALOG_PAGES) || 6;
const ARTIST_CONCURRENCY = 3;
/** AcousticBrainz stopped taking submissions in 2022. */
const ACOUSTICBRAINZ_LAST_YEAR = 2022;

const LANE_PATTERNS: Array<[LaneName, RegExp]> = [
  ["afro house", /afro ?(?:house|tech)|\bafro\b/],
  ["amapiano", /amapiano|gqom|kwaito/],
  ["uk garage", /garage|\bukg\b|2.?step|bassline|speed garage/],
  ["bass house", /bass house|\bfuture house/],
  ["tech house", /tech.?house/],
  ["melodic house", /melodic|progressive|organic house|indie dance/],
  ["disco", /disco|french house|\bfunk/],
  ["house", /house/],
  ["crowd", /\bpop\b|hip.?hop|\brap\b|r&b|rnb|\bsoul\b|reggaeton|dancehall|trap/],
];

/** The lane an artist's tags point to; the discovery lane when the tags agree with it or say nothing. */
export function laneFor(tags: string[], fallback: LaneName): LaneName {
  const lanes = tags.flatMap((tag) => LANE_PATTERNS.filter(([, p]) => p.test(tag)).map(([lane]) => lane));
  return lanes.length === 0 || lanes.includes(fallback) ? fallback : lanes[0];
}

/** Valid `tracks_cache.source` value for the reading that won. */
function appSource(c: Consensus): string | null {
  const source = c.keySources[0] ?? c.bpmSources[0];
  return source && source !== "deezer" ? source : null;
}

function readings(votes: Vote[]): SourceReadings {
  return Object.fromEntries(votes.map((v) => [v.source, { bpm: v.bpm ?? null, camelot: v.camelot ?? null }]));
}

/**
 * `Promise.all` that lets every task finish before rethrowing the first failure, so no sibling keeps
 * staging rows or holding an Essentia worker after the caller has moved on (or the pool has closed).
 */
async function settleAll<T>(tasks: Array<Promise<T>>): Promise<T[]> {
  const results = await Promise.allSettled(tasks);
  const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed) throw failed.reason;
  return results.map((r) => (r as PromiseFulfilledResult<T>).value);
}

export interface Run {
  state: BuilderState;
  opts: BuildOptions;
  record: RoundRecord;
  known: RecordingIndex<string>;
  /** Artists taken this run (in flight or failed): still in the frontier, so an interrupted round resumes them. */
  claimed: Set<string>;
}

function reject(run: Run, reason: RejectReason, track?: { spotifyId: string; title: string; artist: string }) {
  run.record.rejected[reason] = (run.record.rejected[reason] ?? 0) + 1;
  // Title rules are cheap to re-run; only remember tracks that cost an analysis.
  if (track && (reason === "no_bpm_key" || reason === "bpm_out_of_range")) {
    run.state.rejected[track.spotifyId] = { title: track.title, artist: track.artist, reason, round: run.record.round };
  }
}

/** Tie-breakers in pipeline order, only while the result is still low confidence: AcousticBrainz (pre-2022), GetSongBPM, SoundNet (paid, capped). Adds their votes to `votes`. */
export async function tieBreak(run: Run, track: CatalogTrack, votes: Vote[], lane: LaneName, year: number, tried: Set<VoteSource>): Promise<Consensus> {
  const artist = track.artists.join(", ");
  // [source, can it run now (SoundNet: takes one call from today's cap), lookup]
  const tieBreakers: Array<[VoteSource, () => boolean, () => Promise<Vote | null>]> = [
    ["musicbrainz", () => Boolean(track.isrc && year && year <= ACOUSTICBRAINZ_LAST_YEAR), () => acousticBrainzVote(track.isrc!)],
    ["getsongbpm", has.getsongbpm, () => getSongBpmVote(track.title, artist)],
    [
      "soundnet",
      () => {
        if (run.opts.dryRun || !has.soundnet() || !takeSoundNet(run.state, run.opts.caps, `${track.title} — ${artist}`)) return false;
        // Persist the reservation before the paid call, so a crash mid-request can't lose it and overrun the cap.
        run.opts.save();
        return true;
      },
      () => soundNetVote(track.spotifyId),
    ],
  ];
  let c = consensus(votes, lane);
  for (const [source, available, lookup] of tieBreakers) {
    if (c.confidence === "high") break;
    // Only a lookup that ran counts as tried: a missing key, dry-run or today's cap can change later.
    if (tried.has(source) || !available()) continue;
    tried.add(source);
    const vote = await lookup().catch(() => null);
    if (vote) {
      votes.push(vote);
      c = consensus(votes, lane);
    }
  }
  return c;
}

/** Every free reading, then paid/slow tie-breakers only while the result is still low confidence. */
async function analyzeTrack(
  run: Run,
  track: CatalogTrack,
  features: Features | undefined,
  lane: LaneName
): Promise<{ c: Consensus; votes: Vote[]; tried: VoteSource[]; deezer: Awaited<ReturnType<typeof deezerByIsrc>> }> {
  const votes: Vote[] = [];
  if (features?.bpm || features?.camelot) votes.push({ source: "reccobeats", bpm: features.bpm, camelot: features.camelot });
  const deezer = track.isrc ? await deezerByIsrc(track.isrc) : null;
  if (deezer?.bpm) votes.push({ source: "deezer", bpm: deezer.bpm });
  const essentia = deezer?.preview ? await run.opts.analyze(deezer.preview).catch(() => null) : null;
  if (essentia) votes.push({ source: "essentia", bpm: essentia.bpm, camelot: essentia.camelot });

  const tried = new Set<VoteSource>(["reccobeats", "deezer", "essentia"]);
  const c = await tieBreak(run, track, votes, lane, Number(deezer?.releaseDate?.slice(0, 4)), tried);
  return { c, votes, tried: [...tried], deezer };
}

/**
 * The artist's own records: lead artist, or remixer named in the title.
 * Catalogues also list every feature and sample credit ("Holidays (feat. Earth, Wind & Fire)").
 */
export function ownRecord(track: { title: string; artists: string[] }, artist: string): boolean {
  const name = foldText(artist);
  // Whole words only: "Despair" isn't an "Air" remix.
  return foldText(track.artists[0] ?? "") === name || ` ${foldText(cleanTitle(track.title))} `.includes(` ${name} `);
}

async function stageArtistTracks(run: Run, seed: SeedArtist, lane: LaneName, tags: string[], catalog: CatalogTrack[]): Promise<number> {
  const groups = new Map<string, CatalogTrack[]>();
  for (const track of catalog) {
    const artist = track.artists.join(", ");
    if (run.state.staged[track.spotifyId] || run.state.rejected[track.spotifyId] || !ownRecord(track, seed.name)) continue;
    const reason = rejectReason({ title: track.title, artist, durationMs: track.durationMs });
    if (reason) {
      reject(run, reason);
      continue;
    }
    if (run.known.find({ title: track.title, artist, isrc: track.isrc })) {
      reject(run, "duplicate");
      continue;
    }
    const key = `${titleKey(track.title)}::${foldText(primaryArtist(artist))}`;
    groups.set(key, [...(groups.get(key) ?? []), track]);
  }

  const songs = [...groups.values()]
    .map((versions) => ({ ...canonicalVersion(versions), popularity: Math.max(...versions.map((v) => v.popularity)) }))
    .sort((a, b) => b.popularity - a.popularity)
    .slice(0, LANES[lane].perArtist);
  const features = await audioFeatures(songs.map((s) => s.spotifyId));
  const genres = [...new Set([...tags, LANES[lane].tag])];
  const now = new Date().toISOString();

  const staged = await settleAll(
    songs.map(async (song) => {
      const artist = song.artists.join(", ");
      // Another artist's catalogue may have staged this recording while we were analysing.
      if (run.known.find({ title: song.title, artist, isrc: song.isrc })) {
        reject(run, "duplicate");
        return 0;
      }
      const { c, votes, tried, deezer } = await analyzeTrack(run, song, features.get(song.spotifyId), lane);
      if (!c.bpm || !c.camelot) {
        const hadBpm = votes.some((v) => v.bpm);
        reject(run, hadBpm && !c.bpm ? "bpm_out_of_range" : "no_bpm_key", { spotifyId: song.spotifyId, title: song.title, artist });
        return 0;
      }
      const f = features.get(song.spotifyId);
      const row: StagedTrack = {
        spotify_id: song.spotifyId,
        artist,
        title: song.title,
        bpm: c.bpm,
        musical_key: c.camelot.musicalKey,
        camelot_label: c.camelot.label,
        source: appSource(c),
        popularity: song.popularity,
        genres,
        artwork_url: deezer?.cover ?? null,
        release_date: deezer?.releaseDate ?? null,
        cached_at: now,
        lookup_attempted_at: null,
        essentia_attempted_at: null,
        isrc: song.isrc,
        duration_ms: song.durationMs,
        energy: f?.energy ?? null,
        danceability: f?.danceability ?? null,
        instrumental: f?.instrumentalness != null ? f.instrumentalness >= 0.5 : null,
        label: null,
        deezer_id: deezer?.id ?? null,
        confidence: c.confidence,
        sources: readings(votes),
        tried,
        canonical_id: null,
        checked_at: now,
        lane,
        via: seed.via,
        round: run.record.round,
        written: false,
        preview_url: deezer?.preview ?? null,
        essentia_profile: ESSENTIA_PROFILE,
      };
      if (run.known.find({ title: row.title!, artist, isrc: row.isrc })) {
        reject(run, "duplicate");
        return 0;
      }
      // Staged row and round counters change together, so any save sees them consistent.
      run.state.staged[row.spotify_id] = row;
      run.known.add({ title: row.title!, artist, isrc: row.isrc }, row.spotify_id);
      run.record.byLane[lane] = (run.record.byLane[lane] ?? 0) + 1;
      run.record.pulled[seed.lane] = (run.record.pulled[seed.lane] ?? 0) + 1;
      run.record.added += 1;
      return 1;
    })
  );
  return staged.reduce<number>((sum, n) => sum + n, 0);
}

export async function processArtist(run: Run, seed: SeedArtist): Promise<void> {
  const key = foldText(seed.name);
  const done = (lane: LaneName, added: number) => {
    run.state.artistsDone[key] = { lane, added, at: new Date().toISOString() };
    run.state.frontier = run.state.frontier.filter((s) => foldText(s.name) !== key);
  };
  const artist = await findArtist(seed.name);
  if (!artist) return done(seed.lane, 0);
  // Tags are recorded only from a lookup that answered; an outage leaves them to be asked next time.
  let tags = run.state.artistGenres[key];
  if (!tags) {
    const looked = await artistGenres(seed.name);
    if (looked) run.state.artistGenres[key] = looked;
    tags = looked ?? [];
  }
  const lane = laneFor(tags, seed.lane);
  // Tagged for a lane this run doesn't build (--genres): leave it in the frontier, under that lane, for a run that does.
  if (!run.opts.lanes.includes(lane)) {
    for (const s of run.state.frontier) if (foldText(s.name) === key) s.lane = lane;
    return;
  }
  const added = await stageArtistTracks(run, seed, lane, tags, await artistCatalog(artist.id, MAX_CATALOG_PAGES));
  done(lane, added);
  run.opts.log(`  ${seed.name} [${lane}] +${added} (${seed.via})`);
  if (added > 0) {
    for (const similar of await similarArtists(seed.name, 12)) {
      // Below artists seen in several genre playlists: related-artist lists drift (Deezer called Earth, Wind & Fire similar to RÜFÜS).
      enqueue(run, { name: similar.name, lane, via: `similar to ${seed.name}`, priority: Math.min(seed.priority, 6) * 0.5 + similar.match });
    }
  }
}

const NOT_AN_ARTIST = /^(?:various(?: artists)?|va|unknown(?: artist)?|anonymous)$/i;

function enqueue(run: Run, seed: SeedArtist): void {
  const key = foldText(seed.name);
  if (!key || run.state.artistsDone[key] || NOT_AN_ARTIST.test(seed.name.trim())) return;
  const existing = run.state.frontier.find((s) => foldText(s.name) === key);
  if (existing) existing.priority = Math.max(existing.priority, seed.priority) + 0.1;
  else run.state.frontier.push(seed);
}

/** Next discovery query for a lane: Deezer genre playlists, Last.fm tag charts and Spotify playlists. */
export async function discover(run: Run, lane: LaneName): Promise<boolean> {
  for (const query of LANES[lane].queries) {
    const id = `discover:${lane}:${query}`;
    if (run.state.scanned.includes(id)) continue;
    const counts = new Map<string, number>();
    const bump = (name: string, by: number) => counts.set(name, (counts.get(name) ?? 0) + by);
    try {
      for (const playlist of (await deezerPlaylists(query, 12)).filter((p) => p.size >= 20 && p.size <= 400).slice(0, 5)) {
        for (const [name, n] of await deezerPlaylistArtists(playlist.id)) bump(name, n);
      }
      for (const name of await lastFmTagArtists(query, 50)) bump(name, 2);
      for (const name of await lastFmTagTrackArtists(query, 100)) bump(name, 1);
      for (const name of await spotifyPlaylistArtists(query)) bump(name, 1);
    } catch (err) {
      // Not marked scanned: a later run asks again once the provider is back.
      run.opts.log(`  discovery for ${lane} ("${query}") failed: ${err instanceof Error ? err.message : err}`);
      return false;
    }
    run.state.scanned.push(id);
    for (const [name, n] of counts) enqueue(run, { name, lane, via: `${lane} playlists/tags ("${query}")`, priority: n });
    run.opts.log(`  discovered ${counts.size} artists for ${lane} ("${query}")`);
    return true;
  }
  return false;
}

/** The cache's own artists first: they say what this DJ already plays. */
function seedFromSnapshot(run: Run): void {
  for (const row of run.state.snapshot?.rows ?? []) {
    if (row.artist) enqueue(run, { name: primaryArtist(row.artist), lane: "house", via: "already in the cache", priority: 50 });
  }
}

export function nextArtist(run: Run, lane: LaneName): SeedArtist | null {
  const pick =
    run.state.frontier
      .filter((s) => s.lane === lane && !run.state.artistsDone[foldText(s.name)] && !run.claimed.has(foldText(s.name)))
      .sort((a, b) => b.priority - a.priority)[0] ?? null;
  if (pick) run.claimed.add(foldText(pick.name));
  return pick;
}

/** Re-analyse production rows (once) so they get a confidence and half/double-time fixes. */
async function recheckSnapshot(run: Run): Promise<void> {
  const rows = (run.state.snapshot?.rows ?? []).filter((r) => !run.state.staged[r.spotify_id] && r.title && r.artist);
  if (rows.length === 0) return;
  run.opts.log(`Re-checking ${rows.length} existing cache rows`);
  const meta = new Map((await tracksById(rows.map((r) => r.spotify_id))).map((t) => [t.spotifyId, t]));
  const features = await audioFeatures(rows.map((r) => r.spotify_id));
  await settleAll(
    rows.map(async (row) => {
      const track: CatalogTrack = meta.get(row.spotify_id) ?? {
        spotifyId: row.spotify_id,
        title: row.title!,
        artists: [row.artist!],
        isrc: row.isrc ?? null,
        durationMs: null,
        popularity: row.popularity ?? 0,
      };
      const tags = row.genres?.length ? row.genres : (run.state.artistGenres[foldText(primaryArtist(row.artist!))] ?? []);
      const lane = laneFor(tags, "house");
      const { c, votes, tried, deezer } = await analyzeTrack(run, track, features.get(row.spotify_id), lane);
      const f = features.get(row.spotify_id);
      const now = new Date().toISOString();
      run.state.staged[row.spotify_id] = {
        ...row,
        bpm: c.confidence === "high" ? c.bpm : (row.bpm != null ? (foldBpm(row.bpm, lane) ?? row.bpm) : c.bpm),
        camelot_label: c.confidence === "high" ? c.camelot!.label : (row.camelot_label ?? c.camelot?.label ?? null),
        musical_key: c.confidence === "high" ? c.camelot!.musicalKey : (row.musical_key ?? c.camelot?.musicalKey ?? null),
        source: c.confidence === "high" ? appSource(c) : row.source,
        artwork_url: row.artwork_url ?? deezer?.cover ?? null,
        release_date: row.release_date ?? deezer?.releaseDate ?? null,
        // A provider with no answer this time (outage, rate limit) mustn't erase what production already has.
        isrc: track.isrc ?? row.isrc ?? null,
        duration_ms: track.durationMs ?? row.duration_ms ?? null,
        energy: f?.energy ?? row.energy ?? null,
        danceability: f?.danceability ?? row.danceability ?? null,
        instrumental: f?.instrumentalness != null ? f.instrumentalness >= 0.5 : (row.instrumental ?? null),
        deezer_id: deezer?.id ?? row.deezer_id ?? null,
        confidence: c.confidence,
        sources: readings(votes),
        tried,
        checked_at: now,
        lane,
        via: "already in the cache",
        round: run.record.round,
        written: false,
        recheck: true,
        preview_url: deezer?.preview ?? null,
        essentia_profile: ESSENTIA_PROFILE,
      };
      run.record.rechecked++;
    })
  );
  run.opts.save();
}

/**
 * Re-check low-confidence rows when there's something new to ask: Essentia
 * with a different key profile, or a tie-breaker that wasn't available when
 * the row was analysed (AcousticBrainz, GetSongBPM once keyed, SoundNet live).
 */
export async function recheckLow(run: Run): Promise<void> {
  const rows = Object.values(run.state.staged).filter(
    (t) =>
      t.confidence === "low" &&
      (t.essentia_profile !== ESSENTIA_PROFILE ||
        (has.getsongbpm() && !t.tried?.includes("getsongbpm")) ||
        (!run.opts.dryRun && has.soundnet() && !t.tried?.includes("soundnet")))
  );
  if (rows.length === 0) return;
  run.opts.log(`Re-checking ${rows.length} low-confidence rows`);
  let raised = 0;
  // Bounded: once keys are set this can be over a thousand rows, each with a paced tie-breaker lookup.
  const limit = createLimiter(6);
  await settleAll(
    rows.map((row) => limit(async () => {
      let votes: Vote[] = Object.entries(row.sources ?? {}).map(([source, reading]) => ({ source: source as VoteSource, ...reading }));
      // A new key profile replaces the Essentia vote only if the new analysis succeeds; otherwise the old
      // vote and profile stay, and the next round tries again.
      let profile = row.essentia_profile;
      if (profile !== ESSENTIA_PROFILE && row.preview_url) {
        const essentia = await run.opts.analyze(row.preview_url).catch(() => null);
        if (essentia) {
          votes = [...votes.filter((v) => v.source !== "essentia"), { source: "essentia", bpm: essentia.bpm, camelot: essentia.camelot }];
          profile = ESSENTIA_PROFILE;
        }
      }
      // Rows from before `tried` was recorded: treat the sources that answered as tried.
      const tried = new Set<VoteSource>(row.tried ?? (Object.keys(row.sources ?? {}) as VoteSource[]));
      const track = { spotifyId: row.spotify_id, title: row.title!, artists: [row.artist!], isrc: row.isrc ?? null, durationMs: row.duration_ms ?? null, popularity: row.popularity ?? 0 };
      const c = await tieBreak(run, track, votes, row.lane, Number(row.release_date?.slice(0, 4)), tried);
      row.tried = [...tried];
      row.essentia_profile = profile;
      row.sources = readings(votes);
      row.checked_at = new Date().toISOString();
      // New readings and check time are worth writing even when BPM/key stay the same.
      row.written = false;
      if (!c.bpm || !c.camelot) return;
      if (c.confidence === "high") raised++;
      Object.assign(row, { bpm: c.bpm, musical_key: c.camelot.musicalKey, camelot_label: c.camelot.label, source: appSource(c), confidence: c.confidence });
    }))
  );
  run.record.raised = (run.record.raised ?? 0) + raised;
  run.opts.log(`  ${raised} of ${rows.length} now high confidence`);
  run.opts.save();
}

/**
 * Recordings already covered: rows with BPM/key. A row without them (an iTunes fallback, a failed
 * lookup) doesn't block a better copy, which `applyStaged` then inserts and merges it into.
 */
export function knownRecordings(state: BuilderState): RecordingIndex<string> {
  const known = new RecordingIndex<string>();
  for (const row of [...(state.snapshot?.rows ?? []), ...Object.values(state.staged)]) {
    if (row.title && row.artist && !row.canonical_id && hasBpmKey(row)) known.add({ title: row.title, artist: row.artist, isrc: row.isrc }, row.spotify_id);
  }
  return known;
}

/** Run (or resume) a round. Returns its record; `finishedAt` stays null if it stopped early. */
export async function runRound(state: BuilderState, opts: BuildOptions): Promise<RoundRecord> {
  let record = state.rounds.at(-1);
  if (!record || record.finishedAt) {
    state.round += 1;
    record = { round: state.round, startedAt: new Date().toISOString(), finishedAt: null, dryRun: opts.dryRun, added: 0, rechecked: 0, byLane: {}, pulled: {}, rejected: {}, calls: {} };
    state.rounds.push(record);
  }
  const run: Run = { state, opts, record, known: knownRecordings(state), claimed: new Set() };
  opts.log(`Round ${record.round}: target ${opts.roundSize} tracks (${record.added} already added), lanes ${opts.lanes.join(", ")}`);

  await recheckSnapshot(run);
  await recheckLow(run);
  seedFromSnapshot(run);

  const quotas = laneQuotas(opts.roundSize, opts.lanes);
  // Quotas count tracks by the lane an artist was pulled for (its tracks may be filed under another lane by their tags).
  const pulled = (lane: LaneName) => record.pulled[lane] ?? 0;
  const exhausted = new Set<LaneName>();
  const inFlight = new Set<Promise<void>>();

  while (record.added < opts.roundSize && Date.now() < opts.deadline) {
    const open = opts.lanes.filter((lane) => quotas[lane] > 0 && !exhausted.has(lane));
    if (open.length === 0) break;
    // The lane furthest behind its share goes next; once every share is met, any open lane fills the rest.
    const behind = open.filter((lane) => pulled(lane) < quotas[lane]);
    const lane = (behind.length ? behind : open).sort((a, b) => pulled(a) / quotas[a] - pulled(b) / quotas[b])[0];
    const seed = nextArtist(run, lane);
    if (!seed) {
      if (!(await discover(run, lane))) {
        if (inFlight.size === 0) exhausted.add(lane);
        else await Promise.race(inFlight);
      }
      opts.save();
      continue;
    }
    const task: Promise<void> = processArtist(run, seed)
      .catch((err) => opts.log(`  ${seed.name} failed: ${err instanceof Error ? err.message : err}`))
      .finally(() => {
        inFlight.delete(task);
        opts.save();
      });
    inFlight.add(task);
    if (inFlight.size >= ARTIST_CONCURRENCY) await Promise.race(inFlight);
  }
  await Promise.all(inFlight);
  if (record.added >= opts.roundSize || opts.lanes.every((lane) => !quotas[lane] || exhausted.has(lane))) {
    record.finishedAt = new Date().toISOString();
  }
  opts.save();
  return record;
}
