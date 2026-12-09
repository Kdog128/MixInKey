import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseMusicalKeyString, getKeyCompatibility } from "@/lib/camelot";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { mockProviders } from "@/lib/recs/mock/providers";
import {
  MAX_BPM_GAP,
  MAX_SEARCHES_PER_REQUEST,
  bpmGap,
  recommendNextTracks,
  type NextTrackSeed,
} from "@/lib/recs/next-track";
import type { RecsProviders } from "@/lib/recs/providers";

const NOW = Date.parse("2026-12-09T12:00:00Z");

const seedOf = (track: typeof TRACK_2, extra: Partial<NextTrackSeed> = {}): NextTrackSeed => ({
  spotify_id: track.id,
  camelot: track.camelot!,
  bpm: track.bpm!,
  name: track.name,
  artist: track.artists.join(", "),
  ...extra,
});

/** Mock fixtures with spies, plus per-test overrides. */
function providers(overrides: Partial<RecsProviders> = {}): RecsProviders {
  const base = Object.fromEntries(
    Object.entries(mockProviders).map(([name, fn]) => [name, vi.fn(fn)])
  ) as unknown as RecsProviders;
  return { ...base, ...overrides };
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
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

/** Public playlists know nothing, so the Last.fm and cache steps are exercised. */
const noPlaylists = { publicPlaylists: vi.fn(async () => []) };

describe("production pair: DON'T BELIEVE IT (no Last.fm track data)", () => {
  it("finds 3 verified picks from public playlists that contain it", async () => {
    const seed = seedOf(TRACK_2);
    const outcome = await run(seed, providers());

    expect(outcome.empty).toBeNull();
    expect(outcome.sources_used).toEqual(["playlists"]);
    expect(outcome.tracks.map((t) => [t.name, t.reason])).toEqual([
      ["Late Checkout", "Next to “DON'T BELIEVE IT” in 1 public playlist"],
      ["Pressure Point", "Played right after “DON'T BELIEVE IT” in 2 public playlists"],
      ["Concrete Bloom", "Next to “DON'T BELIEVE IT” in 1 public playlist"],
    ]);
    expectVerified(outcome.tracks, seed);
  });

  it("puts the signed-in DJ's own playlists first", async () => {
    const outcome = await run(seedOf(TRACK_2), providers(), { userToken: "token" });
    expect(outcome.sources_used).toEqual(["own_playlists", "playlists"]);
    expect(outcome.tracks.map((t) => [t.name, t.source])).toEqual([
      ["Warehouse Prayer", "own_playlists"],
      ["Second Wind", "own_playlists"],
      ["Late Checkout", "playlists"],
    ]);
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

  it("falls back to similar artists' top tracks and returns 3 verified picks", async () => {
    const seed = seedOf(TRACK_2);
    const outcome = await run(seed, providers(noPlaylists));

    expect(outcome.empty).toBeNull();
    expect(outcome.sources_used).toEqual(["lastfm_artist"]);
    expect(outcome.tracks.map((t) => t.name)).toEqual(["Late Checkout", "Static Bloom", "Hold The Floor"]);
    expect(outcome.tracks.every((t) => t.source === "lastfm_artist")).toBe(true);
    expect(outcome.tracks[0].reason).toBe("Kilo Harbor is similar to John Summit on Last.fm");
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
  it("step 1: uses track.getSimilar and stops there when it fills the list", async () => {
    const p = providers({
      ...noPlaylists,
      similarTracks: vi.fn(async () => [
        { name: "Static Bloom", artist: "Kilo Harbor", match: 0.9 },
        { name: "Hold The Floor", artist: "Duskline", match: 0.8 },
        { name: "Pressure Point", artist: "Oto Ferro", match: 0.7 },
      ]),
    });
    const outcome = await run(seedOf(TRACK_2), p);

    expect(outcome.sources_used).toEqual(["lastfm_track"]);
    expect(outcome.tracks).toHaveLength(3);
    expect(outcome.tracks[0].reason).toBe("Last.fm listeners pair it with “DON'T BELIEVE IT”");
    expect(p.similarArtists).not.toHaveBeenCalled();
    expect(p.cachePool).not.toHaveBeenCalled();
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
    const outcome = await run(seed, providers({ ...noPlaylists, similarArtists: vi.fn(async () => []) }));

    expect(outcome.sources_used).toEqual(["cache"]);
    expect(outcome.tracks.map((t) => t.name)).toEqual(["Late Checkout", "Concrete Bloom", "Warehouse Prayer"]);
    expect(outcome.tracks.every((t) => t.source === "cache")).toBe(true);
    expectVerified(outcome.tracks, seed);
  });

  it("widen lets cache picks outside the seed's genres through", async () => {
    const quiet = { ...noPlaylists, similarArtists: vi.fn(async () => []) };
    const normal = await run(seedOf(TRACK_2), providers(quiet), { count: 10 });
    const widened = await run(seedOf(TRACK_2), providers(quiet), { count: 10, widen: true });
    expect(normal.tracks.map((t) => t.name)).not.toContain("Paper Satellites");
    expect(widened.tracks.map((t) => t.name)).toContain("Paper Satellites");
  });

  it("combines sources to reach the count", async () => {
    const p = providers({
      ...noPlaylists,
      similarTracks: vi.fn(async () => [{ name: "Hold The Floor", artist: "Duskline" }]),
      similarArtists: vi.fn(async () => []),
    });
    const outcome = await run(seedOf(TRACK_2), p);
    expect(outcome.sources_used).toEqual(["lastfm_track", "cache"]);
    expect(outcome.tracks.map((t) => t.source)).toEqual(["lastfm_track", "cache", "cache"]);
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
    const p = providers();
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

  it("stops external BPM/key lookups once it has enough picks", async () => {
    const p = providers();
    await run(seedOf(TRACK_2), p, { count: 1 });
    expect((p.lookupAnalysis as ReturnType<typeof vi.fn>).mock.calls.length).toBeLessThanOrEqual(3);
  });
});
