import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseMusicalKeyString, getKeyCompatibility } from "@/lib/camelot";
import { keysClash } from "@/lib/key-shift";
import type { BeatportRelease } from "@/lib/recs/beatport";
import { FIXTURE_TRACKS, TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { mockProviders, toCacheRow } from "@/lib/recs/mock/providers";
import {
  MAX_BPM_GAP,
  MAX_SEARCHES_PER_REQUEST,
  bpmGap,
  recommendNextTracks,
  type NextTrackSeed,
  type NextTrackSource,
} from "@/lib/recs/next-track";
import { trackKey } from "@/lib/recs/normalize";
import type { RecsProviders } from "@/lib/recs/providers";
import type { SpotifyTrackResult } from "@/lib/spotify-track";

const NOW = Date.parse("2026-12-09T12:00:00Z");
/** Track 1 of the production pair, sent as `paired_with`. */
const PAIR = { spotify_id: TRACK_1.id, name: TRACK_1.name, artist: TRACK_1.artists.join(", "), album: TRACK_1.album };

const seedOf = (track: typeof TRACK_2, extra: Partial<NextTrackSeed> = {}): NextTrackSeed => ({
  spotify_id: track.id,
  camelot: track.camelot!,
  bpm: track.bpm!,
  name: track.name,
  artist: track.artists.join(", "),
  ...extra,
});

/** Mock fixtures with spies, plus per-test overrides. */
function withResearch(overrides: Partial<RecsProviders> = {}): RecsProviders {
  const base = Object.fromEntries(
    Object.entries(mockProviders).map(([name, fn]) => [name, vi.fn(fn)])
  ) as unknown as RecsProviders;
  return { ...base, ...overrides };
}

/** Same, but DJ sets, Beatport, the label & remixer graph and new releases know nothing, so the later steps are exercised. */
function providers(overrides: Partial<RecsProviders> = {}): RecsProviders {
  return withResearch({
    djSets: vi.fn(async () => []),
    beatportCharts: vi.fn(async () => null),
    beatportReleases: vi.fn(async () => new Map()),
    labelTracks: vi.fn(async () => []),
    remixesBy: vi.fn(async () => []),
    newReleases: vi.fn(async () => []),
    ...overrides,
  });
}

const run = (seed: NextTrackSeed, p: RecsProviders, extra = {}) =>
  recommendNextTracks(seed, { providers: p, now: NOW, ...extra });

function expectVerified(tracks: Awaited<ReturnType<typeof run>>["tracks"], seed: NextTrackSeed) {
  const seedKey = parseMusicalKeyString(seed.camelot)!;
  for (const track of tracks) {
    const key = parseMusicalKeyString(track.camelot)!;
    expect(getKeyCompatibility(seedKey, key).type).not.toBe("incompatible");
    expect(bpmGap(track.bpm, seed.bpm)).toBeLessThanOrEqual(MAX_BPM_GAP);
    expect(track.reason).toBeTruthy();
  }
}

beforeEach(() => {
  // The clock matches NOW, so the mocked new-releases feed (dated from Date.now()) agrees with it.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

/** Public playlists know nothing, so the Last.fm and cache steps are exercised. */
const noPlaylists = { publicPlaylists: vi.fn(async () => []) };

describe("production pair: DON'T BELIEVE IT (no Last.fm track data)", () => {
  it("finds 3 verified picks from public playlists that contain it", async () => {
    const seed = seedOf(TRACK_2);
    const outcome = await run(seed, providers(), { pairedWith: PAIR });

    expect(outcome.empty).toBeNull();
    expect(outcome.sources_used).toEqual(["playlists"]);
    expect(outcome.tracks.map((t) => [t.name, t.reason])).toEqual([
      ["Late Checkout", "Next to “DON'T BELIEVE IT” in 1 public playlist · close to John Summit"],
      ["Concrete Bloom", "Next to “DON'T BELIEVE IT” in 1 public playlist · close to John Summit"],
      ["Fever Logic", "Next to “DON'T BELIEVE IT” in 2 public playlists · close to John Summit"],
    ]);
    // Found by the cache and Last.fm too: every source is credited.
    expect(outcome.tracks[0].sources).toEqual(["playlists", "lastfm_artist", "cache"]);
    expectVerified(outcome.tracks, seed);
  });

  it("cleans upload junk off display titles", async () => {
    const outcome = await run(seedOf(TRACK_2), providers(), { pairedWith: PAIR, count: 10 });
    expect(outcome.tracks.map((t) => t.name)).toContain("PRESSURE POINT"); // "(Radio 1 Rip)" cleaned off
  });

  it("puts the signed-in DJ's own playlists first", async () => {
    const outcome = await run(seedOf(TRACK_2), providers(), { userToken: "token" });
    expect(outcome.sources_used).toEqual(["own_playlists", "playlists"]);
    expect(outcome.tracks[0]).toMatchObject({ name: "Warehouse Prayer", source: "own_playlists" });
    expect(outcome.tracks[0].reason).toBe("Next to “DON'T BELIEVE IT” in your playlist “Closing sets”");
  });

  it("asks the DJ to reconnect when Spotify won't share their playlists", async () => {
    const outcome = await run(seedOf(TRACK_2), providers({ ownPlaylists: vi.fn(async () => null) }), {
      userToken: "token-without-scope",
    });
    expect(outcome.notes).toEqual(["Reconnect Spotify so What’s Next can use your own playlists."]);
    expect(outcome.sources_used).toEqual(["playlists"]);
  });

  it("skips own playlists when nobody is signed in", async () => {
    const p = providers();
    await run(seedOf(TRACK_2), p);
    expect(p.ownPlaylists).not.toHaveBeenCalled();
  });

  it("broadens to artist + genre playlists when few contain the song", async () => {
    const publicPlaylists = vi.fn<RecsProviders["publicPlaylists"]>(async () => []);
    await run(seedOf(TRACK_2), providers({ publicPlaylists }));
    expect(publicPlaylists.mock.calls.map(([q]) => q)).toEqual(["DON'T BELIEVE IT John Summit", "John Summit tech house"]);
  });

  it("without playlists, blends similar artists' top tracks with the cache into 3 verified picks", async () => {
    const seed = seedOf(TRACK_2);
    const outcome = await run(seed, providers(noPlaylists), { pairedWith: PAIR });

    expect(outcome.empty).toBeNull();
    expect(outcome.sources_used).toEqual(["lastfm_artist", "cache"]);
    expect(outcome.tracks).toHaveLength(3);
    expect(outcome.tracks.find((t) => t.source === "lastfm_artist")?.reason).toMatch(/is close to John Summit's sound$/);
    expectVerified(outcome.tracks, seed);
  });

  it("filters out clashing keys, unmixable BPMs, unknown BPM/key and tracks missing from Spotify", async () => {
    const outcome = await run(seedOf(TRACK_2), providers(noPlaylists), { count: 10 });
    const names = outcome.tracks.map((t) => t.name);
    expect(names).not.toContain("Glass Hours"); // 3B vs 8A
    expect(names).not.toContain("Basement Weather"); // 100 BPM vs 126
    expect(names).not.toContain("Northline"); // no BPM/key anywhere
    expect(names).not.toContain("Undertow"); // not on Spotify
    expect(outcome.sources_used).toEqual(["lastfm_artist", "cache"]);
  });
});

describe("fallback chain", () => {
  it("asks every source at once and ranks the picks by blended score", async () => {
    const p = providers({
      ...noPlaylists,
      similarTracks: vi.fn(async () => [
        { name: "Static Bloom", artist: "Kilo Harbor", match: 0.9 },
        { name: "Hold The Floor", artist: "Duskline", match: 0.8 },
        { name: "Pressure Point", artist: "Oto Ferro", match: 0.7 },
      ]),
    });
    const outcome = await run(seedOf(TRACK_2), p, { pairedWith: PAIR });

    expect(p.similarTracks).toHaveBeenCalled();
    expect(p.artistTopTracks).toHaveBeenCalled();
    expect(p.cachePool).toHaveBeenCalled();
    expect(outcome.sources_used[0]).toBe("lastfm_track");
    expect(outcome.tracks).toHaveLength(3);
    const scores = outcome.tracks.map((t) => t.score!);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("narrows the tempo window when the key move isn't clean", async () => {
    // The seed is 126 BPM in 8A. A 6–10% tempo change is fine with a clean key move, not with a loose one.
    // Credited to the seed's artist, so style alone clears the bar whatever the key.
    const row = (id: string, bpm: number, camelot: string) =>
      toCacheRow({ ...TRACK_2, id, name: id, artists: ["John Summit"], album: id, bpm, camelot, cached: true, genres: ["tech house"] });
    const rows = [
      row("two-steps-far", 134, "10A"), // +6.3%, two steps: like l0st the pl0t → Crazy What Love Can Do
      row("diagonal-far", 116, "9B"), // −8.6%, diagonal: like Lady → Ocean Drive
      row("two-steps-near", 129, "10A"), // +2.4%, two steps
      row("diagonal-near", 128, "9B"), // +1.6%, diagonal
      row("clean-far", 134, "9A"), // +6.3%, energy boost
    ];
    const p = providers({ ...noPlaylists, similarTracks: vi.fn(async () => []), similarArtists: vi.fn(async () => []), cachePool: vi.fn(async () => rows) });
    const ids = async (extra = {}) => (await run(seedOf(TRACK_2), p, { count: 10, sources: ["cache"], ...extra })).tracks.map((t) => t.spotify_id).sort();
    expect(await ids()).toEqual(["clean-far", "diagonal-near", "two-steps-near"]);
    // A re-roll widens both windows: a loose move gets the normal ±10%.
    expect(await ids({ widen: true })).toEqual(["clean-far", "diagonal-far", "diagonal-near", "two-steps-far", "two-steps-near"]);
  });

  it("leaves out a source that misses the time budget instead of waiting for it", async () => {
    const p = providers({ ...noPlaylists, artistTopTracks: vi.fn(() => new Promise<never>(() => {})) });
    const started = Date.now();
    const outcome = await run(seedOf(TRACK_2), p, { pairedWith: PAIR, budgetMs: 100 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(outcome.tracks.length).toBeGreaterThan(0);
    expect(outcome.sources_used).not.toContain("lastfm_artist");
  });

  it("starts every source at once, so a hung one can't starve the rest of the budget", async () => {
    const cachePool = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return mockProviders.cachePool();
    });
    const p = providers({ ...noPlaylists, djSets: vi.fn(() => new Promise<never>(() => {})), cachePool });
    const outcome = await run(seedOf(TRACK_2), p, { pairedWith: PAIR, budgetMs: 200 });
    expect(outcome.sources_used).toContain("cache");
  });

  it("doesn't let a slow search for a mashup's originals use up the budget", async () => {
    const slow = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const searchTrack = vi.fn(async (title: string, artist: string) => {
      if (/witch doctor|won.?t c me/i.test(title)) await slow(2000);
      return mockProviders.searchTrack(title, artist);
    });
    const started = Date.now();
    const outcome = await run(seedOf(TRACK_1, { album: TRACK_1.album }), providers({ ...noPlaylists, searchTrack }), { budgetMs: 200 });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(outcome.tracks.length).toBeGreaterThan(0);
    // Each original was searched once, then no more after its share of the budget.
    expect(searchTrack.mock.calls.filter(([title]) => /witch doctor|won.?t c me/i.test(title))).toHaveLength(2);
  });

  it("doesn't wait past the budget for a slow style profile", async () => {
    const similarArtists = vi.fn(() => new Promise<never>(() => {}));
    const started = Date.now();
    const outcome = await run(seedOf(TRACK_2), withResearch({ similarArtists }), { pairedWith: PAIR, budgetMs: 200 });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(outcome.tracks.length).toBeGreaterThan(0);
  });

  it("never pairs one release's Spotify id with another release's BPM and key", async () => {
    const remix = { id: "mock-late-checkout-dub", name: "Late Checkout (Dub Remix)", artist: "Kilo Harbor", image: null, album: "Remixes" };
    const p = providers({
      similarArtists: vi.fn(async () => []),
      publicPlaylists: vi.fn(async () => [
        {
          id: "remixes",
          source: "spotify" as const,
          name: "Remixes",
          tracks: [
            { title: TRACK_2.name, artist: TRACK_2.artists.join(", ") },
            { title: remix.name, artist: remix.artist, spotify: remix as unknown as SpotifyTrackResult },
          ],
        },
      ]),
    });
    const outcome = await run(seedOf(TRACK_2), p, { pairedWith: PAIR });
    // The cache knows the original's 8A / 127; the remix needs its own lookup (and has none).
    expect(p.lookupAnalysis).toHaveBeenCalledWith(remix.id);
    expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain(remix.id);
  });

  describe("a remix and its original are different recordings", () => {
    // A DJ set names "Late Checkout (Dub Remix)" right after the seed; the cache only has the original.
    const remixSet = {
      url: "https://example.com/set",
      title: "Dub Night",
      dj: null,
      date: "2026-11-01",
      notability: 0.8,
      origin: "research" as const,
      tracks: [
        { title: "DON'T BELIEVE IT", artist: "John Summit, Absolutely" },
        { title: "Late Checkout (Dub Remix)", artist: "Kilo Harbor" },
      ],
    };
    const options = { pairedWith: PAIR, count: 10, sources: ["sets", "cache"] as NextTrackSource[] };

    it("the original isn't graded as the remix's DJ-set pick", async () => {
      const searchTrack = vi.fn(mockProviders.searchTrack);
      const outcome = await run(seedOf(TRACK_2), withResearch({ djSets: vi.fn(async () => [remixSet]), searchTrack }), options);
      // The remix was looked up as itself, and the only match was the original, which doesn't stand in for it.
      expect(searchTrack).toHaveBeenCalledWith("Late Checkout (Dub Remix)", "Kilo Harbor");
      expect(outcome.tracks.find((t) => t.spotify_id === "mock-late-checkout")).toMatchObject({ source: "cache", sources: ["cache"] });
    });

    it("a remix that is on Spotify is verified as itself, under the source that named it", async () => {
      const dub = { id: "late-checkout-dub", name: "Late Checkout (Dub Remix)", artist: "Kilo Harbor", artist_id: null, album: "Remixes", image: null, preview_url: null, duration_ms: 1, popularity: 50, explicit: false, release_date: "2026-01-01", isrc: null };
      const outcome = await run(
        seedOf(TRACK_2),
        withResearch({
          djSets: vi.fn(async () => [remixSet]),
          searchTrack: vi.fn(async (title: string, artist: string) => (title === dub.name ? dub : mockProviders.searchTrack(title, artist))),
          lookupAnalysis: vi.fn(async (id: string) => (id === dub.id ? { bpm: 126, camelot: parseMusicalKeyString("8A")! } : mockProviders.lookupAnalysis(id))),
        }),
        options
      );
      expect(outcome.tracks.find((t) => t.spotify_id === dub.id)).toMatchObject({ source: "sets" });
      // One recording of the song per list.
      expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain("mock-late-checkout");
    });
  });

  it("step 1 retries without the remix credit before giving up", async () => {
    const similarTracks = vi.fn<RecsProviders["similarTracks"]>(async () => []);
    await run(seedOf(TRACK_2, { name: "Saving Up (Extended Mix)" }), providers({ similarTracks }));
    expect(similarTracks).toHaveBeenCalledWith("Saving Up", "John Summit, Absolutely", 30);

    similarTracks.mockClear();
    await run(seedOf(TRACK_2, { name: "Saving Up (Some DJ Remix)" }), providers({ similarTracks }));
    expect(similarTracks.mock.calls.map(([title]) => title)).toEqual(["Saving Up (Some DJ Remix)", "Saving Up"]);
  });

  it("step 3: falls back to the cache pool when Last.fm has nothing", async () => {
    const seed = seedOf(TRACK_2);
    const outcome = await run(seed, providers({ ...noPlaylists, similarArtists: vi.fn(async () => []) }), { pairedWith: PAIR });

    expect(outcome.sources_used).toEqual(["cache"]);
    expect(outcome.tracks.map((t) => t.name)).toEqual(["Late Checkout", "Concrete Bloom", "Warehouse Prayer"]);
    expect(outcome.tracks.every((t) => t.source === "cache")).toBe(true);
    expectVerified(outcome.tracks, seed);
  });

  it("re-rolls look wider but never lower the style bar", async () => {
    const quiet = { ...noPlaylists, similarArtists: vi.fn(async () => []) };
    const widened = await run(seedOf(TRACK_2), providers(quiet), { count: 10, widen: true, pairedWith: PAIR });
    expect(widened.tracks.map((t) => t.name)).not.toContain("Everything In Its Right Place");
    expect(widened.tracks.map((t) => t.name)).not.toContain("Paper Satellites"); // deep house, adjacent key: below the bar
    expect(widened.notes).toEqual(["Only 3 tracks met the bar for style, key and BPM."]);
  });

  it("verifies a track found by two sources once, credits both, and fills up from the rest", async () => {
    const p = providers({
      ...noPlaylists,
      similarTracks: vi.fn(async () => [{ name: "Late Checkout", artist: "Kilo Harbor", match: 0.6 }]),
      similarArtists: vi.fn(async () => []),
    });
    const outcome = await run(seedOf(TRACK_2), p, { pairedWith: PAIR });
    expect(outcome.tracks[0]).toMatchObject({ name: "Late Checkout", source: "lastfm_track", sources: ["lastfm_track", "cache"] });
    expect(outcome.tracks.slice(1).every((t) => t.source === "cache")).toBe(true);
    expect(outcome.sources_used).toEqual(["lastfm_track", "cache"]);
  });
});

describe("empty results always say why", () => {
  const nothing = {
    ...noPlaylists,
    similarTracks: vi.fn(async () => []),
    similarArtists: vi.fn(async () => []),
    cachePool: vi.fn(async () => []),
  };

  it("new release", async () => {
    const outcome = await run(seedOf(TRACK_2), providers(nothing));
    expect(outcome.tracks).toEqual([]);
    expect(outcome.empty?.code).toBe("new_release");
    expect(outcome.empty?.message).toMatch(/^Not enough data for this new release yet/);
  });

  it("older track with no similarity data", async () => {
    const outcome = await run(seedOf(TRACK_2, { release_date: "2019-01-01" }), providers(nothing));
    expect(outcome.empty?.code).toBe("no_similar_data");
  });

  it("similar tracks found but none verified", async () => {
    const outcome = await run(
      seedOf(TRACK_2),
      providers({
        ...nothing,
        similarTracks: vi.fn(async () => [
          { name: "Glass Hours", artist: "Mara Vey" },
          { name: "Basement Weather", artist: "Duskline" },
        ]),
      })
    );
    expect(outcome.empty).toEqual({
      code: "no_compatible",
      message: "Found 2 similar tracks, but none with a verified BPM and key that mix from 8A.",
    });
  });

  it("Spotify rate limiting", async () => {
    const outcome = await run(
      seedOf(TRACK_2),
      providers({ ...nothing, similarArtists: mockProviders.similarArtists, searchTrack: vi.fn(async () => null), rateLimited: () => true })
    );
    expect(outcome.empty?.code).toBe("rate_limited");
  });

  it("missing title and artist", async () => {
    const outcome = await run(
      { spotify_id: "unknown", camelot: "8A", bpm: 126 },
      providers({ ...nothing, trackMetadata: vi.fn(async () => null) })
    );
    expect(outcome.empty?.code).toBe("missing_metadata");
  });
});

describe("DJ-mix segments and mashups", () => {
  it("looks up the original songs and flags low confidence", async () => {
    const seed = seedOf(TRACK_1, { album: TRACK_1.album });
    const p = providers(noPlaylists);
    const outcome = await run(seed, p);

    expect(outcome.seed).toEqual({
      mix_segment: true,
      mashup: true,
      low_confidence: true,
      originals: ["Witch Doctor (Hot Since 82 Remix) — John Summit", "U Won't C Me — Mystic Bill"],
    });
    expect(p.similarTracks).toHaveBeenCalledWith(
      "Witch Doctor (Hot Since 82 Remix)",
      "John Summit, Nic Fanciulli, Hot Since 82",
      30
    );
    expect(outcome.sources_used[0]).toBe("lastfm_track");
    expect(outcome.tracks[0].reason).toBe("Last.fm listeners pair it with “Witch Doctor (Hot Since 82 Remix) / U Won't C Me”");
    expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain("mock-witch-doctor-hs82");
    expectVerified(outcome.tracks, seed);
  });

  it("asks similar-artist questions for every credited artist, not just the lead", async () => {
    const p = providers({ ...noPlaylists, similarTracks: vi.fn(async () => []) });
    await run(seedOf(TRACK_1, { album: TRACK_1.album }), p);
    expect(p.similarArtists).toHaveBeenCalledWith("John Summit", 10);
    expect(p.similarArtists).toHaveBeenCalledWith("Nic Fanciulli", 10);
  });

  it("fetches the album to spot DJ-mix segments without a '- Mixed' suffix", async () => {
    const p = providers({
      trackMetadata: vi.fn(async () => ({
        name: "Late Checkout",
        artist: "Kilo Harbor",
        album: "Ibiza Sessions (DJ Mix)",
        release_date: "2026-01-01",
        image: null,
      })),
    });
    const outcome = await run({ spotify_id: "mock-late-checkout", camelot: "8A", bpm: 127 }, p);
    expect(outcome.seed.mix_segment).toBe(true);
  });
});

describe("bpmGap", () => {
  it("measures tempo distance, treating half/double time as a match", () => {
    expect(bpmGap(126, 126)).toBe(0);
    expect(bpmGap(126, 100)).toBeCloseTo(0.26);
    expect(bpmGap(126, 63)).toBe(0);
    expect(bpmGap(170, 87)).toBeCloseTo(0.023, 3);
  });
});

describe("guardrails", () => {
  it("never suggests the seed, excluded ids, or another version of the same song", async () => {
    const outcome = await run(seedOf(TRACK_2), providers(), {
      count: 10,
      exclude: ["mock-late-checkout"],
      userToken: "token",
    });
    const ids = outcome.tracks.map((t) => t.spotify_id);
    expect(ids).not.toContain(TRACK_2.id);
    expect(ids).not.toContain("mock-late-checkout");
    expect(new Set(ids).size).toBe(ids.length);
  });

  it(`spends at most ${MAX_SEARCHES_PER_REQUEST} Spotify searches per request`, async () => {
    const searchTrack = vi.fn(async () => null);
    await run(
      seedOf(TRACK_2),
      providers({
        ...noPlaylists,
        searchTrack,
        similarTracks: vi.fn(async () =>
          Array.from({ length: 100 }, (_, i) => ({ name: `Song ${i}`, artist: `Artist ${i}` }))
        ),
      })
    );
    expect(searchTrack.mock.calls.length).toBeLessThanOrEqual(MAX_SEARCHES_PER_REQUEST);
  });

  it("doesn't let a DJ-mix cut of the same song stand in for a DJ-set pick", async () => {
    // The cache holds a "- Mixed" cut of Static Bloom; the DJ sets name the release itself.
    const real = await mockProviders.cachePool();
    const bloom = real.find((r) => r.title === "Static Bloom (Extended Mix)") ?? real[0];
    const mixed = { ...bloom, spotify_id: "mixed-static-bloom", title: "Static Bloom (Extended Mix) - Mixed", artist: "Kilo Harbor" };
    const outcome = await run(
      seedOf(TRACK_2),
      withResearch({ cachePool: vi.fn(async () => [mixed, ...real.filter((r) => r.spotify_id !== bloom.spotify_id)]) }),
      { pairedWith: PAIR }
    );
    const ids = outcome.tracks.map((t) => t.spotify_id);
    expect(ids).not.toContain("mixed-static-bloom");
    expect(outcome.tracks.find((t) => t.name.startsWith("Static Bloom"))).toMatchObject({ spotify_id: "mock-static-bloom", source: "sets" });
  });

  it("still verifies candidates that come with their Spotify track once the search budget is spent", async () => {
    // Last.fm spends every search; 40 radio-show rows the cache ranks first fail the release check,
    // so the cache's real picks sit past the point where searches run out.
    const real = await mockProviders.cachePool();
    const filler = Array.from({ length: 40 }, (_, i) => ({
      ...real[0],
      spotify_id: `filler-${i}`,
      title: `Warm Up Episode ${i + 1}`,
      artist: "Filler",
      bpm: TRACK_2.bpm,
      camelot_label: TRACK_2.camelot,
      genres: TRACK_2.genres,
    }));
    const searchTrack = vi.fn(async () => null);
    const outcome = await run(
      seedOf(TRACK_2),
      providers({
        ...noPlaylists,
        searchTrack,
        similarTracks: vi.fn(async () => Array.from({ length: 100 }, (_, i) => ({ name: `Song ${i}`, artist: `Artist ${i}` }))),
        cachePool: vi.fn(async () => [...filler, ...real]),
      }),
      { sources: ["lastfm_track", "cache"] }
    );
    expect(searchTrack.mock.calls.length).toBe(MAX_SEARCHES_PER_REQUEST);
    expect(outcome.tracks.length).toBeGreaterThan(0);
    expect(outcome.tracks.every((t) => t.source === "cache")).toBe(true);
  });

  it("analyses candidates in rank order, so a cached weaker one can't crowd out a stronger one", async () => {
    // Pressure Point (right after the seed in 2 playlists) isn't cached; Late Checkout is.
    const outcome = await run(seedOf(TRACK_2), providers(), { count: 2 });
    expect(outcome.tracks.map((t) => t.name.toLowerCase())).toContain("pressure point");
  });

  it("stops external BPM/key lookups once it has enough picks", async () => {
    const p = providers();
    await run(seedOf(TRACK_2), p, { count: 1 });
    expect((p.lookupAnalysis as ReturnType<typeof vi.fn>).mock.calls.length).toBeLessThanOrEqual(3);
  });
});

describe("regression: production pair on 2026-12-09 (Radiohead, a stream upload, Track 1 from the cache)", () => {
  // Nothing but the cache can answer, as in production when Last.fm returned nothing.
  const cacheOnly = () => providers({ publicPlaylists: vi.fn(async () => []), similarTracks: vi.fn(async () => []), similarArtists: vi.fn(async () => []) });

  it("never picks Radiohead, a stream upload, Track 1 or a song inside Track 1's mashup", async () => {
    for (const widen of [false, true]) {
      const outcome = await run(seedOf(TRACK_2), cacheOnly(), { pairedWith: PAIR, widen, count: 10 });
      const picked = outcome.tracks.map((t) => `${t.name} — ${t.artist}`).join("\n");
      expect(picked).not.toMatch(/Radiohead/);
      expect(picked).not.toMatch(/Armada|ASOT|\[ANR\d+\]|Lost Frequencies/);
      expect(picked).not.toMatch(/Witch Doctor|U Won't C Me/);
      expect(picked).not.toMatch(/Untitled Tool/); // no genre or artist evidence at all
      expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain(TRACK_1.id);
    }
  });

  it("explains instead of padding when nothing fits the style", async () => {
    const outcome = await run(
      seedOf(TRACK_2),
      providers({
        publicPlaylists: vi.fn(async () => []),
        similarTracks: vi.fn(async () => []),
        similarArtists: vi.fn(async () => []),
        cachePool: vi.fn(async () => (await mockProviders.cachePool()).filter((r) => /Radiohead|Unknown Producer|Lost Frequencies/.test(r.artist ?? ""))),
      }),
      { pairedWith: PAIR }
    );
    expect(outcome.tracks).toEqual([]);
    expect(outcome.empty?.code).toBe("low_quality");
    expect(outcome.empty?.message).toMatch(/matched the style of “DON'T BELIEVE IT”/);
  });

  it("ranks style first: a tech house track beats a better key match from another lane", async () => {
    const outcome = await run(seedOf(TRACK_2), cacheOnly(), { pairedWith: PAIR, count: 10 });
    expect(outcome.tracks[0].reason).toBe("Tech House, like “DON'T BELIEVE IT”");
    expect(outcome.tracks.every((t) => t.source === "cache")).toBe(true);
  });

  it("fills in missing cover art", async () => {
    const outcome = await run(seedOf(TRACK_2), providers({ ...noPlaylists, searchTrack: vi.fn(async (title, artist) => {
      const found = await mockProviders.searchTrack(title, artist);
      return found ? { ...found, image: null } : null;
    }) }));
    expect(outcome.tracks.length).toBeGreaterThan(0);
    expect(outcome.tracks.every((t) => t.image?.startsWith("data:image/svg+xml"))).toBe(true);
  });
});

describe("DJ sets and Beatport (production pair)", () => {
  it("leads with tracks played next to it in real sets, linking back to the tracklist", async () => {
    const seed = seedOf(TRACK_2);
    const outcome = await run(seed, withResearch(), { pairedWith: PAIR });

    expect(outcome.sources_used[0]).toBe("sets");
    expect(outcome.tracks[0]).toMatchObject({
      name: "Static Bloom (Extended Mix)",
      source: "sets",
      reason: "Played right after it in 3 sets, including Defected Ibiza 2026",
      links: { tracklist: "https://tracklists.example/defected-ibiza-2026", beatport: "https://beatport.example/track/static-bloom" },
      label: "Harbor Sound",
    });
    expectVerified(outcome.tracks, seed);
  });

  it("names the shared Beatport chart and boosts picks that share one", async () => {
    const outcome = await run(seedOf(TRACK_2), withResearch(), { count: 6 });
    expect(outcome.tracks.find((t) => t.name.startsWith("Late Checkout"))?.reason).toBe(
      "Played right before it in Kilo Harbor b2b Duskline · on Mara Vey's April chart"
    );
  });

  it("uses Beatport charts as a source when no sets are known", async () => {
    const outcome = await run(seedOf(TRACK_2), withResearch({ djSets: vi.fn(async () => []) }));
    expect(outcome.sources_used[0]).toBe("beatport_chart");
    expect(outcome.tracks[0].reason).toMatch(/^On (Mara Vey's April chart|the Tech House Top 100) with it/);
  });

  it("replaces a radio-rip title with the canonical Beatport release", async () => {
    const outcome = await run(seedOf(TRACK_2), withResearch({ djSets: vi.fn(async () => []) }), { count: 10 });
    const pick = outcome.tracks.find((t) => t.spotify_id === "mock-pressure-point");
    expect(pick).toMatchObject({ name: "Pressure Point (Extended Mix)", label: "Ferro Tone", links: { beatport: "https://beatport.example/track/pressure-point" } });
  });

  it("drops a pick whose Beatport key doesn't mix, and says so", async () => {
    const outcome = await run(
      seedOf(TRACK_2),
      withResearch({
        beatportReleases: vi.fn(async () =>
          new Map([["static bloom::kilo harbor", { url: "u", title: "Static Bloom", mix: null, artists: ["Kilo Harbor"], label: null, bpm: 126, key: "F# Major", release_date: null }]])
        ),
      })
    );
    expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain("mock-static-bloom");
    expect(outcome.notes).toContain("Left out “Static Bloom”: Beatport lists it at 126 BPM in 2B.");
  });

  it("in a bridge, drops a pick whose Beatport key no longer steps cleanly into the target", async () => {
    const secondWind = FIXTURE_TRACKS.find((t) => t.id === "mock-second-wind")!;
    const outcome = await run(
      seedOf(TRACK_2),
      withResearch({
        beatportReleases: vi.fn(async () =>
          // 8A mixes out of the 8A seed but is two steps from the 10A target.
          new Map([["static bloom::kilo harbor", { url: "u", title: "Static Bloom", mix: null, artists: ["Kilo Harbor"], label: null, bpm: 126, key: "A Minor", release_date: null }]])
        ),
      }),
      { target: seedOf(secondWind) }
    );
    expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain("mock-static-bloom");
    expect(outcome.notes).toContain("Left out “Static Bloom”: Beatport lists it at 126 BPM in 8A.");
    const [from, to] = [parseMusicalKeyString("8A")!, parseMusicalKeyString("10A")!];
    for (const t of outcome.tracks) {
      const key = parseMusicalKeyString(t.camelot)!;
      expect(keysClash(from, key) || keysClash(key, to)).toBe(false);
    }
  });

  it("label & remixer graph: remixes by the seed's artists and tracks on its label", async () => {
    const outcome = await run(seedOf(TRACK_2), withResearch(), { pairedWith: PAIR, count: 10 });
    expect(outcome.tracks).toContainEqual(
      expect.objectContaining({ name: "Inside Out (John Summit Remix)", source: "label_graph", reason: "A John Summit remix" })
    );
    // DON'T BELIEVE IT is on Fixture Records (its Beatport release), and so is Night Drive.
    expect(outcome.tracks).toContainEqual(
      expect.objectContaining({ name: "Night Drive (Original Mix)", source: "label_graph", reason: "Also on Fixture Records" })
    );
  });

  it("label & remixer graph: the remixer's own tracks when the seed is a remix", async () => {
    const artistTopTracks = vi.fn(async (artist: string) => (artist === "Kilo Harbor" ? [{ name: "Static Bloom", artist: "Kilo Harbor" }] : []));
    const p = providers({ ...noPlaylists, similarTracks: vi.fn(async () => []), similarArtists: vi.fn(async () => []), artistTopTracks });
    const outcome = await run(seedOf(TRACK_2, { name: "DON'T BELIEVE IT (Kilo Harbor Remix)" }), p, { pairedWith: PAIR });
    expect(artistTopTracks).toHaveBeenCalledWith("Kilo Harbor", 10);
    expect(outcome.tracks).toContainEqual(expect.objectContaining({ name: "Static Bloom", source: "label_graph", reason: "By Kilo Harbor, who remixed it" }));
  });

  it("new this week: releases from the seed's and similar artists, flagged and lifted", async () => {
    const outcome = await run(seedOf(TRACK_2), withResearch(), { pairedWith: PAIR, count: 10 });
    // Nova Rae is a Last.fm-similar artist of John Summit; the mocked feed dates First Light 3 days before NOW.
    expect(outcome.tracks).toContainEqual(
      expect.objectContaining({ name: "First Light", source: "new_releases", new_this_week: true, reason: "New from Nova Rae this week" })
    );
    expect(outcome.tracks.filter((t) => t.new_this_week).map((t) => t.name)).toEqual(["First Light"]);
  });

  it("new this week: nothing older than 7 days, and nothing from artists outside the seed's circle", async () => {
    const tenDaysOld = { id: "old", name: "Old News", artist: "Nova Rae", artist_id: null, album: "", image: null, preview_url: null, duration_ms: 0, popularity: 0, explicit: false, release_date: "2026-11-29", isrc: null };
    const newReleases = vi.fn(async () => [tenDaysOld]);
    const outcome = await run(seedOf(TRACK_2), withResearch({ newReleases }), { pairedWith: PAIR, count: 10 });
    expect(outcome.tracks.map((t) => t.name)).not.toContain("Old News");
    expect((newReleases.mock.calls[0] as unknown as [string[]])[0]).toEqual(expect.arrayContaining(["John Summit", "Nova Rae"]));
  });

  it("label & remixer graph: ignores a Beatport release that's another mix of the seed", async () => {
    const artistTopTracks = vi.fn(async () => []);
    const labelTracks = vi.fn(async () => []);
    const otherMix = { url: "u", title: "DON'T BELIEVE IT", mix: "Kilo Harbor Remix", artists: ["John Summit", "Absolutely"], label: "Remix Label", bpm: 126, key: "A Minor", release_date: null };
    const p = providers({
      ...noPlaylists,
      similarTracks: vi.fn(async () => []),
      similarArtists: vi.fn(async () => []),
      artistTopTracks,
      labelTracks,
      beatportReleases: vi.fn(async () => new Map([["don't believe it::john summit", otherMix]])),
    });
    await run(seedOf(TRACK_2, { name: "DON'T BELIEVE IT (Mara Vey Remix)" }), p, { pairedWith: PAIR });
    // The seed's own remixer, from its title; not the other mix's remixer or label.
    expect(artistTopTracks).toHaveBeenCalledWith("Mara Vey", 10);
    expect(artistTopTracks).not.toHaveBeenCalledWith("Kilo Harbor", 10);
    expect(labelTracks).not.toHaveBeenCalled();
  });

  it("label & remixer graph: reads the remixer from a dash credit, but not from a version name", async () => {
    const artistTopTracks = vi.fn(async () => []);
    const p = providers({ ...noPlaylists, similarTracks: vi.fn(async () => []), similarArtists: vi.fn(async () => []), artistTopTracks });
    await run(seedOf(TRACK_2, { name: "DON'T BELIEVE IT - Kilo Harbor Remix" }), p, { pairedWith: PAIR });
    expect(artistTopTracks).toHaveBeenCalledWith("Kilo Harbor", 10);
    artistTopTracks.mockClear();
    await run(seedOf(TRACK_2, { name: "DON'T BELIEVE IT (Radio Edit)" }), p, { pairedWith: PAIR });
    expect(artistTopTracks).not.toHaveBeenCalledWith("Radio", 10);
  });

  it("in a bridge, holds picks to Track 1's style: Track 2's artist alone doesn't pass", async () => {
    // Track 2 is by an artist with nothing in common with the seed; so is a candidate that mixes 8A → 9A → 10A.
    const target: NextTrackSeed = { spotify_id: "far-shore", camelot: "10A", bpm: 126, name: "Far Shore", artist: "Unrelated Band" };
    const real = await mockProviders.cachePool();
    const offStyle = { ...real[0], spotify_id: "off-style", title: "Glass Harbour", artist: "Unrelated Band", bpm: 126, camelot_label: "9A", genres: ["art rock"] };
    const outcome = await run(seedOf(TRACK_2), withResearch({ cachePool: vi.fn(async () => [offStyle, ...real]) }), { target, count: 10 });
    expect(outcome.tracks.length).toBeGreaterThan(0);
    expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain("off-style");
  });

  it("doesn't let a slow lookup of the pair's name use up the budget", async () => {
    const stalled = withResearch({
      trackMetadata: vi.fn((id: string) => (id === PAIR.spotify_id ? new Promise<never>(() => {}) : mockProviders.trackMetadata(id))),
    });
    const outcome = await run(seedOf(TRACK_2), stalled, { pairedWith: { spotify_id: PAIR.spotify_id }, budgetMs: 400 });
    expect(outcome.tracks.length).toBeGreaterThan(0);
  });

  it("one per artist keeps the artist's best pick after Beatport regrading", async () => {
    const real = await mockProviders.cachePool();
    const like = real.find((r) => r.title?.startsWith("Late Checkout")) ?? real[0];
    const twin = (id: string, title: string, camelot: string) => ({ ...like, spotify_id: id, title, artist: "Twin Artist", bpm: 126, camelot_label: camelot });
    // First Light ranks above Second Light until Beatport puts it at 9A and 136 BPM.
    const release = { url: "u", title: "First Light", mix: null, artists: ["Twin Artist"], label: null, bpm: 136, key: "E Minor", release_date: null };
    const outcome = await run(
      seedOf(TRACK_2),
      withResearch({
        cachePool: vi.fn(async () => [twin("twin-a", "First Light", "8A"), twin("twin-b", "Second Light", "9A"), ...real]),
        beatportReleases: vi.fn(async () => new Map([[trackKey("First Light", "Twin Artist"), release]])),
      }),
      { count: 8, sources: ["cache"], onePerArtist: true }
    );
    expect(outcome.tracks.filter((t) => t.artist === "Twin Artist").map((t) => t.spotify_id)).toEqual(["twin-b"]);
  });

  it("one per artist reconsiders a pick once a replacement frees its artist", async () => {
    const real = await mockProviders.cachePool();
    const like = real.find((r) => r.title?.startsWith("Late Checkout")) ?? real[0];
    const row = (id: string, title: string, artist: string, camelot: string, bpm: number) => ({ ...like, spotify_id: id, title, artist, bpm, camelot_label: camelot });
    // A collab of A and B ranks first and keeps A's own track out, until Beatport lifts B's own track past it.
    const rows = [row("x", "Both Of Us", "Artist A, Artist B", "8A", 130), row("y", "Only A", "Artist A", "8A", 132), row("z", "Only B", "Artist B", "9A", 126)];
    const release = { url: "u", title: "Only B", mix: null, artists: ["Artist B"], label: null, bpm: 126, key: "A Minor", release_date: null };
    const outcome = await run(
      seedOf(TRACK_2),
      withResearch({
        cachePool: vi.fn(async () => [...rows, ...real]),
        beatportReleases: vi.fn(async () => new Map([[trackKey("Only B", "Artist B"), release]])),
      }),
      { count: 8, sources: ["cache"], onePerArtist: true }
    );
    const ids = outcome.tracks.map((t) => t.spotify_id);
    expect(ids).toEqual(expect.arrayContaining(["y", "z"]));
    expect(ids).not.toContain("x");
  });

  it("keeps looking when Beatport regrading drops a kept pick below the next one", async () => {
    const none = withResearch({ beatportReleases: vi.fn(async () => new Map()) });
    const [, second] = (await run(seedOf(TRACK_2), none, { count: 2 })).tracks;
    // Beatport moves the second pick two keys away at 136 BPM: it still mixes, but now ranks below the next one.
    const [title, mix] = [second.name.replace(/\s*\(.*$/, ""), second.name.match(/\((.*)\)/)?.[1] ?? null];
    const release = { url: "u", title, mix, artists: second.artist.split(", "), label: null, bpm: 136, key: "B Minor", release_date: null };
    const outcome = await run(
      seedOf(TRACK_2),
      withResearch({ beatportReleases: vi.fn(async () => new Map([[trackKey(second.name, second.artist), release]])) }),
      { count: 2 }
    );
    expect(outcome.tracks).toHaveLength(2);
    expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain(second.spotify_id);
  });

  const staticBloom = (release: Partial<BeatportRelease>) =>
    vi.fn(async () =>
      new Map([["static bloom::kilo harbor", { url: "u", title: "Static Bloom", mix: null, artists: ["Kilo Harbor"], label: null, bpm: 126, key: null, release_date: null, ...release }]])
    );

  it("fills in from the next best pick when Beatport rules one out", async () => {
    const before = await run(seedOf(TRACK_2), withResearch({ beatportReleases: vi.fn(async () => new Map()) }));
    expect(before.tracks.map((t) => t.spotify_id)).toContain("mock-static-bloom");
    const outcome = await run(seedOf(TRACK_2), withResearch({ beatportReleases: staticBloom({ key: "F# Major" }) }));
    expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain("mock-static-bloom");
    expect(outcome.tracks).toHaveLength(before.tracks.length);
  });

  it("holds Beatport's tempo to the same ±10% as the analysed one", async () => {
    // 140 BPM is 11% from the 126 BPM seed: inside the re-roll window, outside the normal one.
    const outcome = await run(seedOf(TRACK_2), withResearch({ beatportReleases: staticBloom({ bpm: 140 }) }));
    expect(outcome.tracks.map((t) => t.spotify_id)).not.toContain("mock-static-bloom");
    expect(outcome.notes).toContain("Left out “Static Bloom”: Beatport lists it at 140 BPM in 9A.");
  });

  it("regrades a pick with Beatport's key", async () => {
    const score = async (p: RecsProviders) => (await run(seedOf(TRACK_2), p)).tracks.find((t) => t.spotify_id === "mock-static-bloom");
    const analysed = await score(withResearch({ beatportReleases: vi.fn(async () => new Map()) }));
    // Analysed in 9A, a step from the 8A seed; Beatport has it in 8A itself.
    const released = await score(withResearch({ beatportReleases: staticBloom({ key: "A Minor" }) }));
    expect(released).toMatchObject({ camelot: "8A", compatibility: { type: "perfect" } });
    expect(released!.score).toBeGreaterThan(analysed!.score!);
  });

  it("keeps a pick as Spotify has it when Beatport's release is another mix of the song", async () => {
    const outcome = await run(seedOf(TRACK_2), withResearch({ beatportReleases: staticBloom({ mix: "Duskline Remix", key: "F# Major", label: "Remix Label" }) }));
    const pick = outcome.tracks.find((t) => t.spotify_id === "mock-static-bloom");
    expect(pick).toMatchObject({ name: "Static Bloom", camelot: "9A" });
    expect(pick?.label).toBeUndefined();
    expect(pick?.links?.beatport).toBeUndefined();
  });

  describe("every passing pick is regraded before choosing", () => {
    const at8A = (title: string, artist: string, key = "A Minor") => ({ url: "u", title, mix: "Extended Mix", artists: [artist], label: null, bpm: 126, key, release_date: null });

    it("a lower-ranked pick that Beatport's key lifts above a shown one takes its place", async () => {
      // Pressure Point ranks 8th on its analysed 9B (new releases and the label graph add stronger picks here);
      // Beatport has it in 8A, the seed's own key, which lifts it to 5th.
      const before = await run(seedOf(TRACK_2), withResearch({ beatportReleases: vi.fn(async () => new Map()) }), { count: 5 });
      expect(before.tracks.map((t) => t.name)).not.toContain("PRESSURE POINT (Radio 1 Rip)");
      const releases = vi.fn(async () => new Map([["pressure point::oto ferro", at8A("Pressure Point", "Oto Ferro")]]));
      const after = await run(seedOf(TRACK_2), withResearch({ beatportReleases: releases }), { count: 5 });
      expect(after.tracks.find((t) => t.name === "Pressure Point (Extended Mix)")).toMatchObject({ camelot: "8A" });
    });

    it("says why a pick is missing only when it would have been shown", async () => {
      const releases = vi.fn(async () => new Map([["second wind::low tide club", at8A("Second Wind", "Low Tide Club", "F# Major")]]));
      const outcome = await run(seedOf(TRACK_2), withResearch({ beatportReleases: releases }), { count: 3 });
      expect(outcome.notes.join(" ")).not.toMatch(/Second Wind/);
    });

    it("schedules paid research only for the picks shown", async () => {
      const beatportReleases = vi.fn<RecsProviders["beatportReleases"]>(async () => new Map());
      const outcome = await run(seedOf(TRACK_2), withResearch({ beatportReleases }), { count: 3 });
      const researched = beatportReleases.mock.calls.filter(([, options]) => options?.research !== false);
      // The label graph also looks up the seed's own release (its label), on purpose; that's not a pick.
      const picks = researched.flatMap(([tracks]) => tracks.map((t) => t.title)).filter((title) => title !== TRACK_2.name);
      expect(picks.sort()).toEqual(outcome.tracks.map((t) => t.name).sort());
      // The cache read covers more than the shown picks.
      const read = beatportReleases.mock.calls.find(([, options]) => options?.research === false)!;
      expect(read[0].length).toBeGreaterThan(outcome.tracks.length);
    });
  });

  it("passes the defer hook to research-backed providers", async () => {
    const defer = vi.fn();
    const p = withResearch();
    await run(seedOf(TRACK_2), p, { defer });
    expect(p.djSets).toHaveBeenCalledWith("DON’T BELIEVE IT", "John Summit, Absolutely", { defer });
    expect(p.beatportReleases).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ defer }));
  });
});

describe("DJ-set ranking", () => {
  it("keeps the track played right after it in 3 sets on top when a pasted set adds weaker neighbours", async () => {
    const pasted = {
      url: "pasted:abc",
      title: "Pasted tracklist",
      dj: null,
      date: null,
      notability: 0.5,
      origin: "pasted" as const,
      tracks: [
        { title: "Concrete Bloom", artist: "Mara Vey" },
        { title: "DON'T BELIEVE IT", artist: "John Summit & Absolutely" },
        { title: "Warehouse Prayer", artist: "Low Tide Club" },
        { title: "Late Checkout", artist: "Kilo Harbor" },
      ],
    };
    const p = withResearch({ djSets: vi.fn(async (title, artist) => [...(await mockProviders.djSets(title, artist)), pasted]) });
    const outcome = await run(seedOf(TRACK_2), p, { pairedWith: PAIR });
    expect(outcome.tracks[0].name).toBe("Static Bloom (Extended Mix)");
    expect(outcome.tracks.find((t) => t.name === "Warehouse Prayer")?.links).toBeUndefined(); // pasted text: no link
  });
});
