/**
 * Verification: every research candidate goes through MixInKey's own
 * pipeline before it reaches a pool. Server only.
 *
 * For a chunk of candidates:
 * 1. Spotify: find the record (`track:"…" artist:"…"`, then a looser query)
 *    and take its id, artwork, album, release date, popularity, ISRC and
 *    length. No Spotify match → rejected ("not on Spotify").
 * 2. ReccoBeats audio features for the chunk in one call: energy and
 *    danceability (0–1), and a second BPM/key reading.
 * 3. The BPM/key pipeline per track, `fetchTrackAudioAnalysis` (ReccoBeats →
 *    GetSongBPM → SoundNet → MusicBrainz, through `tracks_cache`), bounded
 *    by a timeout: a slow provider degrades the track to web values, it
 *    doesn't stop the run.
 * 4. A 30-second preview: Spotify's URL when it has one, else a Deezer
 *    match (`findDeezerPreview`). Deezer links are signed and expire, so the
 *    row stores `preview_provider: "deezer"` and the UI plays it through
 *    `POST /api/deezer/preview`.
 * 5. Confidence from the provider readings and the web-stated ones
 *    (`confidence.ts`). No BPM and no key from anywhere → rejected. Providers
 *    missing but the web knowing → kept at low confidence and flagged
 *    `needs_analysis` when a preview exists (Essentia can settle it).
 *
 * The result is a pool/bench row (`DigTrackRow`) with web + provider
 * `sources`, raw readings in `provider_data`, and a log line naming which
 * sources agreed. Used by the research worker (`research.ts`). Key exports:
 * `verifyCandidates`, `VerifyOutcome`, `VERIFY_CHUNK`.
 */
import { fetchTrackAudioAnalysis, type AudioAnalysis } from "@/lib/audio-analysis";
import { findDeezerPreview } from "@/lib/deezer";
import type { Candidate } from "@/lib/dig/candidates";
import { assessConfidence, providerLabel, type Confidence, type Reading } from "@/lib/dig/confidence";
import { trackLine, type DigTrackRow } from "@/lib/dig/model";
import { foldText } from "@/lib/dig/text";
import { fetchReccoBeatsBySpotifyIds, type ReccoBeatsTrackData } from "@/lib/reccobeats";
import type { Recommendation } from "@/lib/recs-client";
import { getSpotifyToken } from "@/lib/spotify-auth";
import { mapSpotifyTrack, type SpotifyApiTrack, type SpotifyTrackResult } from "@/lib/spotify-track";
import type { TrackSource } from "@/lib/track";

/** Candidates verified per worker step. */
export const VERIFY_CHUNK = 8;
const CONCURRENCY = 4;
const PIPELINE_TIMEOUT_MS = 12_000;
const PREVIEW_TIMEOUT_MS = 6_000;
const SPOTIFY_TIMEOUT_MS = 8_000;
/** ReccoBeats' batch lookup has no timeout of its own; past this, verification carries on without its features. */
const RECCOBEATS_TIMEOUT_MS = 8_000;

export type VerifyOutcome =
  | { ok: true; candidate: Candidate; row: DigTrackRow; confidence: Confidence; log: string; warnings: string[] }
  | { ok: false; candidate: Candidate; reason: string; log: string };

// ─── Spotify ─────────────────────────────────────────────────────────────────

const GENERIC_MIX = /^(original|extended|radio|club|main|album|single)( (mix|edit|version))?$/;
const baseTitle = (title: string) =>
  foldText(title.replace(/\s*[([].*?[)\]]/g, "").replace(/\s+-\s+.*$/, ""));

function matchScore(result: SpotifyTrackResult, candidate: Candidate): number {
  const want = baseTitle(candidate.title);
  const have = baseTitle(result.name);
  let score = have === want ? 3 : have.includes(want) || want.includes(have) ? 1 : 0;
  const artists = foldText(result.artist);
  const credits = candidate.artist.split(/,|&|\bfeat\.?|\bx\b/i).map(foldText).filter(Boolean);
  if (credits.some((name) => artists.includes(name) || name.includes(artists))) score += 3;
  const mix = foldText(candidate.mix ?? "");
  const name = foldText(result.name);
  if (mix && !GENERIC_MIX.test(mix)) score += name.includes(mix) ? 2 : -1;
  return score;
}

async function spotifySearch(query: string, token: string, signal: AbortSignal): Promise<SpotifyTrackResult[]> {
  const market = process.env.SPOTIFY_MARKET ?? "US";
  const url = `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=5&market=${encodeURIComponent(market)}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal });
    if (res.status === 429 && attempt === 0) {
      const wait = Math.min(Number.parseFloat(res.headers.get("retry-after") ?? "1") * 1000 || 1000, 3000);
      await new Promise((resolve) => setTimeout(resolve, wait));
      continue;
    }
    if (!res.ok) throw new Error(`Spotify search ${res.status}`);
    const data = (await res.json()) as { tracks?: { items?: SpotifyApiTrack[] } };
    return (data.tracks?.items ?? []).map(mapSpotifyTrack);
  }
  throw new Error("Spotify search 429");
}

async function spotifyTrack(id: string, token: string, signal: AbortSignal): Promise<SpotifyTrackResult | null> {
  const res = await fetch(`https://api.spotify.com/v1/tracks/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal,
  });
  return res.ok ? mapSpotifyTrack((await res.json()) as SpotifyApiTrack) : null;
}

const quote = (text: string) => `"${text.replace(/"/g, "")}"`;

/** The candidate's Spotify record, or null. Throws when Spotify itself fails. */
async function resolveOnSpotify(candidate: Candidate): Promise<SpotifyTrackResult | null> {
  const token = await withTimeout(getSpotifyToken(), SPOTIFY_TIMEOUT_MS);
  if (token === "timeout") throw new Error("Spotify sign-in timed out");
  const signal = AbortSignal.timeout(SPOTIFY_TIMEOUT_MS);
  if (candidate.spotify_id) {
    const known = await spotifyTrack(candidate.spotify_id, token, signal);
    if (known) return known;
  }
  const primary = candidate.artist.split(/,|\bfeat\.?/i)[0].trim();
  const queries = [
    `track:${quote(candidate.title)} artist:${quote(primary)}`,
    `${candidate.title} ${candidate.mix && !GENERIC_MIX.test(foldText(candidate.mix)) ? `${candidate.mix} ` : ""}${primary}`,
  ];
  for (const query of queries) {
    const results = await spotifySearch(query, token, signal);
    const best = results
      .map((result) => ({ result, score: matchScore(result, candidate) }))
      .sort((a, b) => b.score - a.score)[0];
    if (best && best.score >= 5) return best.result;
  }
  return null;
}

// ─── Pipeline, previews ──────────────────────────────────────────────────────

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | "timeout"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), ms);
    }),
  ]);
}

const providerReading = (label: string, bpm: number | null, camelot: string | null): Reading => ({ kind: "provider", label, bpm, camelot });

function sourcesFor(candidate: Candidate, readings: Reading[]): TrackSource[] {
  const web: TrackSource[] = candidate.sources.map((source) => {
    const reading = candidate.readings.find((r) => r.label === source.label);
    return { kind: "web", label: source.label, url: source.url, ...(reading && { bpm: reading.bpm, camelot: reading.camelot }) };
  });
  const providers: TrackSource[] = readings
    .filter((r) => r.kind === "provider")
    .map((r) => ({ kind: "provider", label: r.label, bpm: r.bpm, camelot: r.camelot }));
  return [...web, ...providers];
}

const genreList = (analysis: AudioAnalysis | null, candidate: Candidate) =>
  [...new Set([...(analysis?.genres ?? []), ...(candidate.genre ? [candidate.genre.toLowerCase()] : [])])].slice(0, 6);

async function verifyOne(candidate: Candidate, spotify: SpotifyTrackResult, recco: ReccoBeatsTrackData | undefined): Promise<VerifyOutcome> {
  const warnings: string[] = [];
  const input = {
    artist: spotify.artist,
    title: spotify.name,
    spotify_id: spotify.id,
    duration_ms: spotify.duration_ms,
    artwork_url: spotify.image,
    isrc: spotify.isrc,
    release_date: spotify.release_date,
    // From the server's own Spotify search: it may correct the shared cache's metadata.
    verified: true,
  };
  const [analysisResult, preview] = await Promise.all([
    withTimeout(fetchTrackAudioAnalysis(input).catch(() => null), PIPELINE_TIMEOUT_MS),
    spotify.preview_url
      ? Promise.resolve(null)
      : withTimeout(findDeezerPreview({ title: spotify.name, artist: spotify.artist, isrc: spotify.isrc, duration_ms: spotify.duration_ms }).catch(() => null), PREVIEW_TIMEOUT_MS),
  ]);
  if (analysisResult === "timeout") warnings.push("BPM/key providers timed out");
  const analysis = analysisResult === "timeout" ? null : analysisResult;
  const deezer = preview === "timeout" ? null : preview;

  const readings: Reading[] = [];
  if (analysis?.source && (analysis.bpm != null || analysis.camelot)) {
    readings.push(providerReading(providerLabel(analysis.source), analysis.bpm, analysis.camelot?.label ?? analysis.musicalKey));
  }
  const reccoAnalysis = recco?.analysis;
  if (reccoAnalysis && analysis?.source !== "reccobeats" && (reccoAnalysis.bpm != null || reccoAnalysis.camelot)) {
    readings.push(providerReading("ReccoBeats", reccoAnalysis.bpm, reccoAnalysis.camelot?.label ?? null));
  }
  readings.push(...candidate.readings.map((r): Reading => ({ kind: "web", label: r.label, bpm: r.bpm, camelot: r.camelot })));

  const confidence = assessConfidence(readings);
  const name = trackLine({ artist: spotify.artist, title: spotify.name, mix: candidate.mix });
  if (confidence.bpm == null && confidence.camelot == null) {
    return { ok: false, candidate, reason: "no BPM or key anywhere", log: `✗ ${name}: no BPM or key from the web or any provider` };
  }

  // Deezer preview links are signed and expire, so only Spotify's URL is stored; a Deezer
  // preview is marked by `preview_provider` and played through POST /api/deezer/preview.
  const previewProvider = spotify.preview_url ? "spotify" : deezer ? "deezer" : null;
  const needsAnalysis = !confidence.fromProvider && previewProvider != null;
  const energy = recco?.energy ?? (candidate.energy != null ? candidate.energy / 10 : null);
  const year = candidate.year ?? (spotify.release_date ? Number(spotify.release_date.slice(0, 4)) || null : null);

  const row: DigTrackRow = {
    spotify_id: spotify.id,
    isrc: spotify.isrc,
    title: spotify.name,
    artist: spotify.artist,
    mix: candidate.mix,
    album: spotify.album || null,
    bpm: confidence.bpm,
    musical_key: analysis?.musicalKey ?? null,
    camelot: confidence.camelot,
    energy,
    danceability: recco?.danceability ?? null,
    genres: genreList(analysis, candidate),
    year,
    release_date: spotify.release_date,
    duration_ms: spotify.duration_ms || null,
    popularity: spotify.popularity,
    artwork_url: spotify.image,
    preview_url: spotify.preview_url,
    preview_provider: previewProvider,
    sources: sourcesFor(candidate, readings),
    provider_data: {
      pipeline: analysis ? { source: analysis.source, bpm: analysis.bpm, camelot: analysis.camelot?.label ?? null } : null,
      reccobeats: recco?.analysis ? { bpm: recco.analysis.bpm, camelot: recco.analysis.camelot?.label ?? null } : null,
      spotify: { id: spotify.id, popularity: spotify.popularity, explicit: spotify.explicit },
      deezer: deezer ? { id: deezer.id } : null,
      web: candidate.readings,
      checks: confidence.checks,
      angles: candidate.angles,
      label: candidate.label,
      energy_source: recco?.energy != null ? "reccobeats" : candidate.energy != null ? "research" : null,
      needs_analysis: needsAnalysis,
      ...(warnings.length > 0 && { warnings }),
    },
    confidence: confidence.level,
    confidence_score: confidence.score,
    reason: candidate.why || null,
    note: confidence.reason,
    is_wildcard: candidate.wildcard,
  };
  const values = [row.bpm != null ? `${row.bpm} BPM` : "BPM ?", row.camelot ?? "key ?"].join(", ");
  const log = `✓ ${name}: ${values} · ${confidence.level} confidence. ${confidence.reason}${warnings.length ? ` (${warnings.join("; ")})` : ""}`;
  return { ok: true, candidate, row, confidence, log, warnings };
}

/** Runs `tasks` with at most `limit` in flight. */
async function pool<T>(items: readonly T[], limit: number, task: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        await task(items[index], index);
      }
    })
  );
}

/**
 * Verifies a chunk of candidates; `onOutcome` gets each result as soon as
 * it's known (in completion order), so tracks can land one by one.
 */
export async function verifyCandidates(
  candidates: readonly Candidate[],
  onOutcome: (outcome: VerifyOutcome, index: number) => Promise<void>
): Promise<void> {
  const resolved: (SpotifyTrackResult | null | Error)[] = new Array(candidates.length).fill(null);
  await pool(candidates, CONCURRENCY, async (candidate, index) => {
    resolved[index] = await resolveOnSpotify(candidate).catch((err: unknown) => (err instanceof Error ? err : new Error(String(err))));
  });

  const ids = resolved.flatMap((r) => (r && !(r instanceof Error) ? [r.id] : []));
  // Bounded, so a hung ReccoBeats can't hold the step past its deadline (and the run's lease).
  const found = ids.length > 0 ? await withTimeout(fetchReccoBeatsBySpotifyIds(ids).catch(() => new Map<string, ReccoBeatsTrackData>()), RECCOBEATS_TIMEOUT_MS) : null;
  const recco = found && found !== "timeout" ? found : new Map<string, ReccoBeatsTrackData>();

  await pool(candidates, CONCURRENCY, async (candidate, index) => {
    const spotify = resolved[index];
    const name = trackLine(candidate);
    let outcome: VerifyOutcome;
    if (spotify instanceof Error) {
      outcome = { ok: false, candidate, reason: "Spotify unavailable", log: `✗ ${name}: Spotify didn't answer (${spotify.message})` };
    } else if (!spotify) {
      outcome = { ok: false, candidate, reason: "not on Spotify", log: `✗ ${name}: not on Spotify` };
    } else {
      outcome = await verifyOne(candidate, spotify, recco.get(spotify.id));
    }
    await onOutcome(outcome, index);
  });
}

/**
 * A bench row for a recommendation-engine pick. The engine already checked
 * it exists on Spotify with a BPM and key that mix, so it isn't searched
 * again; ReccoBeats adds energy/danceability and Deezer a preview when they
 * know it. Confidence: the engine's reading on its own (medium), or low
 * when the engine flags it.
 */
export async function recommendationRow(pick: Recommendation): Promise<DigTrackRow> {
  const [recco, preview] = await Promise.all([
    withTimeout(fetchReccoBeatsBySpotifyIds([pick.spotify_id]).then((map) => map.get(pick.spotify_id)).catch(() => undefined), RECCOBEATS_TIMEOUT_MS).then((r) => (r === "timeout" ? undefined : r)),
    withTimeout(findDeezerPreview({ title: pick.title, artist: pick.artist }).catch(() => null), PREVIEW_TIMEOUT_MS),
  ]);
  const deezer = preview === "timeout" ? null : preview;
  const confidence = assessConfidence([providerReading(providerLabel("recs"), pick.bpm, pick.camelot)]);
  const level = pick.low_confidence ? "low" : confidence.level;
  return {
    spotify_id: pick.spotify_id,
    isrc: null,
    title: pick.title,
    artist: pick.artist,
    mix: null,
    album: null,
    bpm: pick.bpm,
    musical_key: null,
    camelot: pick.camelot,
    energy: recco?.energy ?? null,
    danceability: recco?.danceability ?? null,
    genres: recco?.genres ?? [],
    year: null,
    release_date: null,
    duration_ms: null,
    popularity: recco?.popularity ?? null,
    artwork_url: pick.artwork_url,
    preview_url: null,
    preview_provider: deezer ? "deezer" : null,
    sources: [{ kind: "provider", label: providerLabel("recs"), bpm: pick.bpm, camelot: pick.camelot }],
    provider_data: { recs: { source: pick.source, seed: pick.seed, low_confidence: pick.low_confidence }, deezer: deezer ? { id: deezer.id } : null },
    confidence: level,
    confidence_score: pick.low_confidence ? Math.min(confidence.score, 0.4) : confidence.score,
    reason: pick.reason,
    note: pick.low_confidence ? `${confidence.reason} The engine says this BPM/key may describe a DJ-mix edit.` : confidence.reason,
    is_wildcard: false,
  };
}
