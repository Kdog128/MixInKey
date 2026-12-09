/**
 * Every provider we own against a forced 429 (`MOCK_FAIL=<provider>:429`, the
 * mock answering with its own error body plus `Retry-After`): the real client
 * code retries after `Retry-After` within its bound, gives up with its normal
 * "provider failed" result, cools the provider down so the next call doesn't
 * touch the network, and works again once the cooldown is over. The backoff
 * clock is fake (waits are recorded, not slept); everything else is real.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as searchRoute } from "@/app/api/spotify/search/route";
import { CANDIDATES_JSON_SCHEMA } from "@/lib/dig/candidates";
import { PerplexityError, searchPerplexity } from "@/lib/dig/perplexity";
import { findDeezerPreview } from "@/lib/deezer";
import { fetchGetSongBpmData } from "@/lib/getsongbpm";
import { backoffClock, cooldownLeft, type ProviderName } from "@/lib/http/backoff";
import { fetchLastfmTopArtists } from "@/lib/lastfm-user";
import { MOCK_TRACKS, artistLine, type MockTrack } from "@/lib/mock/catalog";
import { installMockMode } from "@/lib/mock/install";
import { MOCK_PROVIDERS } from "@/lib/mock/providers";
import { fetchTrackAudioAnalysis as fetchMusicBrainz } from "@/lib/musicbrainz";
import { fetchReccoBeatsBySpotifyIds } from "@/lib/reccobeats";
import { fetchSoundNetAnalysis } from "@/lib/soundnet";
import { getSpotifyToken } from "@/lib/spotify-auth";

const track = (title: string): MockTrack => MOCK_TRACKS.find((t) => t.title === title)!;
const umoya = track("Umoya");
const input = (t: MockTrack) => ({ title: t.title, artist: artistLine(t), duration_ms: t.durationMs, isrc: t.isrc });

let now = 1_000_000;
let sleeps: number[] = [];

/** Network calls the mock answered, per provider (forced failures and fixtures alike). */
function countCalls(name: ProviderName) {
  const provider = MOCK_PROVIDERS.find((p) => p.name === name)!;
  const failed = vi.spyOn(provider, "error");
  const served = vi.spyOn(provider, "handle");
  return () => failed.mock.calls.length + served.mock.calls.length;
}

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
});

beforeEach(() => {
  now = 1_000_000;
  sleeps = [];
  vi.spyOn(backoffClock, "now").mockImplementation(() => now);
  vi.spyOn(backoffClock, "random").mockReturnValue(0.5);
  vi.spyOn(backoffClock, "sleep").mockImplementation(async (ms) => {
    sleeps.push(ms);
    now += ms;
  });
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});

afterEach(() => {
  vi.stubEnv("MOCK_FAIL", "");
  vi.restoreAllMocks();
});

interface Case {
  provider: ProviderName;
  /** What the test exercises (the table in the Phase 8 report). */
  via: string;
  call: () => Promise<unknown>;
  failed: (result: unknown) => boolean;
  /** Network calls on the first, refused, call. */
  calls: number;
  /** Waits honoured before giving up. */
  waits: number[];
  /** Cooldown left after giving up. */
  cooldown: number;
}

const perplexity = () => searchPerplexity({ system: "sys", user: "Rooftop day party, Afro house", schema: CANDIDATES_JSON_SCHEMA, schemaName: "dig_candidates" });
const outcome = (promise: Promise<unknown>) => promise.then((data) => ({ ok: true, data }), (err) => ({ ok: false, code: err instanceof PerplexityError ? err.code : String(err) }));
const search = async (q: string) => {
  const res = await searchRoute(new NextRequest(`http://localhost/api/spotify/search?q=${encodeURIComponent(q)}`));
  return { source: res.headers.get("x-source") ?? "spotify", tracks: ((await res.json()) as { tracks: unknown[] }).tracks };
};

// Spotify's accounts service first: the app token is cached in memory once a call succeeds.
const CASES: Case[] = [
  {
    provider: "spotify-accounts",
    via: "getSpotifyToken() (app token)",
    call: () => getSpotifyToken().then(() => "token", (err: Error) => err.message),
    failed: (r) => r !== "token",
    calls: 2,
    waits: [1000],
    cooldown: 1000,
  },
  {
    provider: "spotify",
    via: "GET /api/spotify/search (falls back to iTunes)",
    call: () => search(`low tide ${now}`),
    failed: (r) => (r as { source: string }).source === "itunes",
    calls: 1,
    waits: [],
    cooldown: 30_000,
  },
  {
    provider: "reccobeats",
    via: "fetchReccoBeatsBySpotifyIds (audio features + track)",
    call: () => fetchReccoBeatsBySpotifyIds([umoya.id]),
    failed: (r) => (r as Map<string, { analysis: unknown }>).get(umoya.id)?.analysis == null,
    calls: 4,
    waits: [1000, 1000],
    cooldown: 1000,
  },
  {
    provider: "getsongbpm",
    via: "fetchGetSongBpmData (combined lookup)",
    call: () => fetchGetSongBpmData(input(umoya), { lookup: "combined" }),
    failed: (r) => !(r as { matched: boolean }).matched,
    calls: 2,
    waits: [1000],
    cooldown: 1000,
  },
  {
    provider: "soundnet",
    via: "fetchSoundNetAnalysis",
    call: () => fetchSoundNetAnalysis(umoya.id),
    failed: (r) => (r as { bpm: number | null }).bpm == null,
    calls: 2,
    waits: [1000],
    cooldown: 1000,
  },
  {
    provider: "musicbrainz",
    via: "MusicBrainz recording search (no retry: cools down)",
    call: () => fetchMusicBrainz({ artist: artistLine(umoya), title: umoya.title, duration_ms: umoya.durationMs }),
    failed: (r) => (r as { mbid: string | null }).mbid == null,
    calls: 1,
    waits: [],
    cooldown: 1000,
  },
  {
    provider: "lastfm",
    via: "fetchLastfmTopArtists (user.getTopArtists)",
    call: () => fetchLastfmTopArtists("djkyn", "overall"),
    failed: (r) => !(r as { ok: boolean }).ok,
    calls: 3,
    waits: [1000, 1000],
    cooldown: 1000,
  },
  {
    provider: "deezer",
    via: "findDeezerPreview (ISRC, then title search)",
    call: () => findDeezerPreview(input(umoya)),
    failed: (r) => r == null,
    calls: 3,
    waits: [1000, 1000],
    cooldown: 1000,
  },
  {
    provider: "perplexity",
    via: "searchPerplexity (Dig research + Festival Match)",
    call: () => outcome(perplexity()),
    failed: (r) => (r as { ok: boolean; code?: string }).code === "rate_limited",
    calls: 3,
    waits: [1000, 1000],
    cooldown: 1000,
  },
];

describe("429 backoff per provider (MOCK_FAIL=<provider>:429)", () => {
  for (const c of CASES) {
    it(`${c.provider}: ${c.via} — retries after Retry-After, gives up within the bound, cools down, recovers`, async () => {
      const calls = countCalls(c.provider);
      vi.stubEnv("MOCK_FAIL", `${c.provider}:429`);

      expect(c.failed(await c.call())).toBe(true);
      expect(calls()).toBe(c.calls);
      expect(sleeps).toEqual(c.waits);
      const cooldown = cooldownLeft(c.provider);
      expect(cooldown).toBe(c.cooldown);

      // Cooling down: refused locally, no request.
      expect(c.failed(await c.call())).toBe(true);
      expect(calls()).toBe(c.calls);

      // The provider recovers; after the cooldown the call goes through.
      vi.stubEnv("MOCK_FAIL", "");
      expect(c.failed(await c.call())).toBe(true);
      now += cooldown + 1;
      expect(c.failed(await c.call())).toBe(false);
      expect(calls()).toBeGreaterThan(c.calls);
    });
  }

  it("iTunes, when Spotify is also cooling down: retried once, then the search answers no tracks rather than failing", async () => {
    vi.stubEnv("MOCK_FAIL", "spotify:429,itunes:429");
    const itunes = countCalls("itunes");
    const res = await search("umoya");
    expect(res).toEqual({ source: "itunes", tracks: [] });
    expect(itunes()).toBe(2);
    expect(sleeps).toEqual([1000]);
    expect(cooldownLeft("itunes")).toBe(1000);
  });

  it("MusicBrainz's own throttling answer (503) cools it down for 10 s without a retry", async () => {
    vi.stubEnv("MOCK_FAIL", "musicbrainz");
    const calls = countCalls("musicbrainz");
    await fetchMusicBrainz({ artist: artistLine(umoya), title: umoya.title });
    expect(calls()).toBe(1);
    expect(cooldownLeft("musicbrainz")).toBe(10_000);
  });
});
