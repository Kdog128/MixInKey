/**
 * The demo seed's dug pool: "Blue Light Friday" (planned, so it went through
 * Dig) gets a finished research run, a 50-track pool and a 10-track bench
 * built from the catalog, the way a mock dig would have left them — web and
 * provider readings with confidence from `lib/dig/confidence.ts`, two 🔥
 * reactions, one locked track and three wildcards — so the gig page, Plan
 * and later phases have a pool without running research first.
 *
 * Used by `seed.ts` (`MOCK_SEED=demo`). Key exports: `seedDemoPool`,
 * `trackRow`.
 */
import { assessConfidence, providerLabel, type Reading } from "@/lib/dig/confidence";
import { trackLine } from "@/lib/dig/model";
import { mockArtworkUrl } from "@/lib/mock/artwork";
import { artistLine, baseTitle, MOCK_TRACKS, providerView, type MockTrack } from "@/lib/mock/catalog";
import { MOCK_TABLES, materializeRow, type MockTables, type Row } from "@/lib/mock/db/schema";
import { sources, webReading } from "@/lib/mock/providers/perplexity";

const STYLES = ["uk garage", "2-step", "speed garage", "bassline", "vocal house", "house", "afro house", "deep house", "soulful house", "uk funky"];
const WILDCARD_STYLES = ["nu disco", "disco house", "italo disco"];
const POOL = 50;
const BENCH = 10;

/** A pool/bench row for a catalog track, as a mock dig would verify it (shared with `seed-review.ts`). */
export function trackRow(track: MockTrack, wildcard: boolean) {
  const web = webReading(track);
  const readings: Reading[] = [
    // Like a real dig: the pipeline's reading (ReccoBeats first for these tracks) against the web's.
    ...(["reccobeats", "getsongbpm", "soundnet"] as const).flatMap((name) => {
      const view = providerView(track, name);
      return view ? [{ kind: "provider" as const, label: providerLabel(name), bpm: view.bpm, camelot: view.camelot.label }] : [];
    }).slice(0, 1),
    ...(web.bpm != null || web.key ? [{ kind: "web" as const, label: "Beatport", bpm: web.bpm, camelot: web.key }] : []),
  ];
  const confidence = assessConfidence(readings);
  const links = sources(track, "underground");
  return {
    spotify_id: track.id,
    isrc: track.isrc,
    title: track.title,
    artist: artistLine(track),
    mix: /\s+-\s+(.*)$/.exec(track.title)?.[1] ?? null,
    album: track.album.name,
    bpm: confidence.bpm,
    musical_key: track.camelot.musicalKey,
    camelot: confidence.camelot,
    energy: track.energy,
    danceability: track.danceability,
    genres: track.genres,
    year: Number(track.album.releaseDate.slice(0, 4)),
    release_date: track.album.releaseDate,
    duration_ms: track.durationMs,
    popularity: track.popularity,
    artwork_url: mockArtworkUrl(track.album.id, "300"),
    preview_url: null,
    preview_provider: "deezer",
    sources: [
      ...links.map((link) => ({ kind: "web", label: link.label, url: link.url, ...(link.label === "Beatport" && { bpm: web.bpm, camelot: web.key }) })),
      ...readings.filter((r) => r.kind === "provider").map((r) => ({ kind: "provider", label: r.label, bpm: r.bpm, camelot: r.camelot })),
    ],
    provider_data: {
      pipeline: readings[0]?.kind === "provider" ? { source: readings[0].label.toLowerCase(), bpm: readings[0].bpm, camelot: readings[0].camelot } : null,
      checks: confidence.checks, angles: ["underground"], label: `${track.artists[0].name.split(" ")[0]} Records`, energy_source: "reccobeats" },
    confidence: confidence.level,
    confidence_score: confidence.score,
    reason: wildcard
      ? `${track.genres[0]} curveball: outside the UKG lane, same swing.`
      : `${track.genres[0]} at ${track.bpm} that suits a Friday at The Blue Light.`,
    note: confidence.reason,
    is_wildcard: wildcard,
    log: `✓ ${trackLine({ artist: artistLine(track), title: baseTitle(track.title) })}: ${confidence.bpm} BPM, ${confidence.camelot} · ${confidence.level} confidence. ${confidence.reason}`,
  };
}

/** Pool, bench, run and reactions for one demo gig. */
export function seedDemoPool(tables: MockTables, clientId: string, gigId: string, createdMs: number): void {
  const push = (table: keyof typeof MOCK_TABLES, values: Row) => tables[table].push(materializeRow(MOCK_TABLES[table], values));
  // Tracks a dig would verify: on Deezer, with a BPM and key from a provider or the web
  // (tracks only the web knows come out low-confidence, as in a real dig).
  const known = MOCK_TRACKS.filter((t) => !t.missing.has("deezer")).filter((t) => {
    const row = trackRow(t, false);
    return row.bpm != null && row.camelot != null;
  });
  const fits = known.filter((t) => t.genres.some((g) => STYLES.includes(g)));
  const wild = known.filter((t) => t.genres.some((g) => WILDCARD_STYLES.includes(g))).slice(0, 3);
  const poolPicks = [...fits.slice(0, POOL - wild.length), ...wild];
  const benchPicks = [...fits, ...known].filter((t, i, list) => list.indexOf(t) === i && !poolPicks.includes(t)).slice(0, BENCH);
  const picks = [...poolPicks, ...benchPicks];
  const iso = (offsetMs: number) => new Date(createdMs + offsetMs).toISOString();

  const rows = picks.map((track) => trackRow(track, wild.includes(track)));
  const [pool, bench] = [rows.slice(0, POOL), rows.slice(POOL)];
  pool.forEach(({ log: _log, ...row }, position) =>
    push("gig_pool_tracks", { ...row, client_id: clientId, gig_id: gigId, position, locked: position === 0, created_at: iso(30_000 + position * 400) })
  );
  bench.forEach(({ log: _log, ...row }, position) =>
    push("gig_bench_tracks", { ...row, client_id: clientId, gig_id: gigId, position, origin: "research", rank_score: 1.2 - position * 0.05, rank_reason: "Matches the brief's genres", created_at: iso(52_000 + position * 400) })
  );
  for (const row of pool.slice(2, 4)) {
    push("track_reactions", { client_id: clientId, gig_id: gigId, context: "dig", reaction: "fire", spotify_id: row.spotify_id, title: row.title, artist: row.artist, created_at: iso(10 * 60_000) });
  }

  const line = (offsetMs: number, message: string, level = "info") => ({ at: iso(offsetMs), level, message });
  push("research_runs", {
    client_id: clientId,
    gig_id: gigId,
    kind: "dig",
    status: "succeeded",
    stage: "Pool ready",
    counts: { candidates: 68, verified: rows.length, rejected: 4, pool: POOL, bench: BENCH, wildcards: wild.length },
    input: { brief: "Friday residency at The Blue Light." },
    log: [
      line(0, "Research queued."),
      line(1_000, "Research started."),
      line(1_200, "Searching the web from 3 angles: edits and remixes of well-known tracks; underground picks that fit; era and throwback picks."),
      line(18_000, "Edits and remixes of well-known tracks: 25 candidates, 12 pages cited (16.8 s)."),
      line(19_000, "Underground picks that fit: 25 candidates, 12 pages cited (17.6 s)."),
      line(21_000, "Era and throwback picks: 25 candidates, 12 pages cited (19.4 s)."),
      line(21_500, "68 unique candidates from 75 found. Checking each against Spotify and MixInKey's BPM/key providers."),
      ...rows.map((row, i) => line(30_000 + i * 400, `${row.log}${i >= POOL ? " → bench" : ""}`)),
      line(36_000, "✗ Nova Reyes — Midnight Signal (Club Edit): not on Spotify", "warn"),
      line(55_000, `Done: ${POOL}/${POOL} in the pool, ${BENCH} on the bench, 4 rejected.`),
    ],
    candidates: [],
    cursor: 68,
    searches: 3,
    notes: "Searched Beatport, Traxsource and DJ charts for uk garage, 2-step, house.",
    attempts: 1,
    created_at: iso(0),
    started_at: iso(1_000),
    finished_at: iso(56_000),
    updated_at: iso(56_000),
  });
}
