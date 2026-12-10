import { beforeEach, describe, expect, it, vi } from "vitest";

const keys = vi.hoisted(() => ({ getsongbpm: false, soundnet: false }));

const provider = vi.hoisted(() => ({ down: false, featuresDown: false, deezerDownFor: "" }));

vi.mock("./sources", () => {
  const fail = () => {
    throw new Error("provider down");
  };
  return {
    has: { getsongbpm: () => keys.getsongbpm, soundnet: () => keys.soundnet, lastfm: () => false, spotify: () => false },
    acousticBrainzVote: vi.fn(async () => null),
    getSongBpmVote: vi.fn(async () => ({ source: "getsongbpm", bpm: 124, camelot: "4B" })),
    soundNetVote: vi.fn(async () => ({ source: "soundnet", bpm: 124, camelot: "4B" })),
    findArtist: vi.fn(async (name: string) => (provider.down ? fail() : { id: "rb-1", name })),
    artistGenres: vi.fn(async () => (provider.down ? null : ["house"])),
    artistCatalog: vi.fn(async () => [
      { spotifyId: "0aL5jEWqfIwNDB3tdzyzH4", title: "SAY MY NAME", artists: ["Bomel"], isrc: "FR0000000001", durationMs: 200_000, popularity: 40 },
      { spotifyId: "1aL5jEWqfIwNDB3tdzyzH4", title: "SAY MY NAME (Radio Edit)", artists: ["Bomel"], isrc: "FR0000000002", durationMs: 180_000, popularity: 10 },
    ]),
    audioFeatures: vi.fn(async (ids: string[]) => provider.featuresDown ? fail() : new Map(ids.map((id) => [id, { bpm: 120, camelot: "7B", energy: 0.8, danceability: 0.8, instrumentalness: 0.1 }]))),
    deezerByIsrc: vi.fn(async (isrc: string) => {
      if (isrc === provider.deezerDownFor) fail();
      await new Promise((resolve) => setTimeout(resolve, 20));
      return null;
    }),
    similarArtists: vi.fn(async () => []),
    deezerPlaylists: vi.fn(async () => (provider.down ? fail() : [])),
    deezerPlaylistArtists: vi.fn(async () => new Map()),
    lastFmTagArtists: vi.fn(async () => []),
    lastFmTagTrackArtists: vi.fn(async () => []),
    spotifyPlaylistArtists: vi.fn(async () => []),
    tracksById: vi.fn(async () => []),
  };
});

import { discover, knownRecordings, nextArtist, processArtist, recheckLow, tieBreak, type Run } from "./build";
import { RecordingIndex } from "./dedupe";
import type { Vote, VoteSource } from "./quality";
import { emptyState } from "./state";

function run({ dryRun = false, soundnetPerDay = 1000 } = {}): Run {
  const state = emptyState();
  return {
    state,
    opts: { dryRun, roundSize: 10, lanes: ["house"], deadline: Infinity, caps: { soundnetPerDay, aiUsdPerDay: 5 }, analyze: async () => null, log: () => {}, save: () => {} },
    record: { round: 1, startedAt: "", finishedAt: null, dryRun, added: 0, rechecked: 0, byLane: {}, pulled: {}, rejected: {}, calls: {} },
    known: new RecordingIndex(),
    claimed: new Set(),
  };
}

const track = { spotifyId: "5TbTOkgK8UAjtjIuIVPAjE", title: "DON'T BELIEVE IT", artists: ["John Summit"], isrc: null, durationMs: null, popularity: 50 };
const split = (): Vote[] => [
  { source: "reccobeats", bpm: 124, camelot: "4B" },
  { source: "essentia", bpm: 124, camelot: "5A" },
];

describe("tieBreak", () => {
  beforeEach(() => {
    keys.getsongbpm = false;
    keys.soundnet = false;
  });

  it("doesn't mark sources tried that couldn't run (no key, dry-run), so a later run asks them", async () => {
    keys.soundnet = true;
    const tried = new Set<VoteSource>();
    const c = await tieBreak(run({ dryRun: true }), track, split(), "house", 2026, tried);
    expect(c.confidence).toBe("low");
    expect([...tried]).toEqual([]);
  });

  it("asks GetSongBPM once keyed and stops there when it settles the split", async () => {
    keys.getsongbpm = true;
    keys.soundnet = true;
    const tried = new Set<VoteSource>();
    const c = await tieBreak(run(), track, split(), "house", 2026, tried);
    expect(c.confidence).toBe("high");
    expect([...tried]).toEqual(["getsongbpm"]);
  });

  it("saves the SoundNet reservation before the paid call", async () => {
    keys.soundnet = true;
    const r = run();
    let savedWith = -1;
    r.opts.save = () => {
      savedWith = r.state.usage.soundnet;
    };
    await tieBreak(r, track, split(), "house", 2026, new Set());
    expect(savedWith).toBe(1);
    expect(r.state.usage.paid).toHaveLength(1);
  });

  it("leaves SoundNet untried once today's cap is spent", async () => {
    keys.soundnet = true;
    const r = run({ soundnetPerDay: 0 });
    const tried = new Set<VoteSource>();
    await tieBreak(r, track, split(), "house", 2026, tried);
    expect(tried.has("soundnet")).toBe(false);
    expect(r.state.usage.soundnet).toBe(0);
  });
});

describe("nextArtist", () => {
  it("keeps a taken artist in the frontier (an interrupted round resumes it) but doesn't hand it out twice", () => {
    const r = run();
    r.state.frontier = [
      { name: "Bomel", lane: "house", via: "test", priority: 5 },
      { name: "HUGEL", lane: "house", via: "test", priority: 3 },
    ];
    expect(nextArtist(r, "house")?.name).toBe("Bomel");
    expect(nextArtist(r, "house")?.name).toBe("HUGEL");
    expect(nextArtist(r, "house")).toBeNull();
    expect(r.state.frontier.map((s) => s.name)).toEqual(["Bomel", "HUGEL"]);
  });
});

describe("recheckLow", () => {
  it("keeps the old Essentia vote and profile when the new profile's analysis fails, so it retries", async () => {
    const r = run();
    r.opts.analyze = async () => null;
    r.state.staged.x = {
      spotify_id: "x", artist: "Bomel", title: "Celebrate", bpm: 125, musical_key: null, camelot_label: "11A", source: "reccobeats",
      popularity: 10, genres: ["house"], artwork_url: null, release_date: "2025-01-01", cached_at: null, lookup_attempted_at: null,
      essentia_attempted_at: null, confidence: "low", sources: { reccobeats: { bpm: 125, camelot: "11A" }, essentia: { bpm: 125.1, camelot: "12A" } },
      tried: ["reccobeats", "deezer", "essentia"], lane: "house", via: "test", round: 1, written: true, preview_url: "https://example.test/p.mp3",
      essentia_profile: "bgate",
    };
    await recheckLow(r);
    const row = r.state.staged.x;
    expect(row.sources?.essentia).toEqual({ bpm: 125.1, camelot: "12A" });
    expect(row.essentia_profile).toBe("bgate");
  });
});

describe("processArtist and discover", () => {
  beforeEach(() => {
    provider.down = false;
    provider.featuresDown = false;
    provider.deezerDownFor = "";
  });

  it("counts staged tracks in the round as they're staged (canonical version only)", async () => {
    const r = run();
    await processArtist(r, { name: "Bomel", lane: "house", via: "test", priority: 1 });
    expect(Object.keys(r.state.staged)).toEqual(["0aL5jEWqfIwNDB3tdzyzH4"]);
    expect(r.record).toMatchObject({ added: 1, pulled: { house: 1 }, byLane: { house: 1 } });
    expect(r.state.artistsDone.bomel?.added).toBe(1);
  });

  it("doesn't mark an artist done or record its tags when the provider is down", async () => {
    provider.down = true;
    const r = run();
    await expect(processArtist(r, { name: "Bomel", lane: "house", via: "test", priority: 1 })).rejects.toThrow("provider down");
    expect(r.state.artistsDone.bomel).toBeUndefined();
    expect(r.state.artistGenres.bomel).toBeUndefined();
  });

  it("leaves a discovery query unscanned when its lookups fail", async () => {
    provider.down = true;
    const r = run();
    expect(await discover(r, "house")).toBe(false);
    expect(r.state.scanned).toEqual([]);
    provider.down = false;
    expect(await discover(r, "house")).toBe(true);
    expect(r.state.scanned).toEqual(["discover:house:house music"]);
  });

  it("keeps the artist for a later run when the feature lookup fails, instead of rejecting its tracks", async () => {
    provider.featuresDown = true;
    const r = run();
    await expect(processArtist(r, { name: "Bomel", lane: "house", via: "test", priority: 1 })).rejects.toThrow("provider down");
    expect(r.state.artistsDone.bomel).toBeUndefined();
    expect(r.state.rejected).toEqual({});
  });

  it("stages a Spotify copy of a recording production only has as an incomplete fallback", async () => {
    const r = run();
    const itunes = {
      spotify_id: "1790000004", artist: "Bomel", title: "SAY MY NAME", bpm: null, musical_key: null, camelot_label: null, source: null,
      popularity: null, genres: null, artwork_url: null, release_date: null, cached_at: null, lookup_attempted_at: null, essentia_attempted_at: null,
    };
    r.state.snapshot = { at: new Date().toISOString(), rows: [itunes] };
    r.known = knownRecordings(r.state);
    expect(r.known.find({ title: "SAY MY NAME", artist: "Bomel" })).toBeUndefined();
    await processArtist(r, { name: "Bomel", lane: "house", via: "test", priority: 1 });
    expect(Object.keys(r.state.staged)).toEqual(["0aL5jEWqfIwNDB3tdzyzH4"]);
  });

  it("lets every song finish before reporting one song's failure", async () => {
    const r = run();
    // Two distinct songs, the first one's Deezer lookup fails at once, the other's takes a while.
    const { artistCatalog } = await import("./sources");
    vi.mocked(artistCatalog).mockResolvedValueOnce([
      { spotifyId: "2aL5jEWqfIwNDB3tdzyzH4", title: "Celebrate", artists: ["Bomel"], isrc: "FR0000000003", durationMs: 200_000, popularity: 50 },
      { spotifyId: "3aL5jEWqfIwNDB3tdzyzH4", title: "Module", artists: ["Bomel"], isrc: "FR0000000004", durationMs: 200_000, popularity: 40 },
    ]);
    provider.deezerDownFor = "FR0000000003";
    await expect(processArtist(r, { name: "Bomel", lane: "house", via: "test", priority: 1 })).rejects.toThrow("provider down");
    // By the time the failure surfaces, the other song has already been staged: nothing is still running.
    expect(Object.keys(r.state.staged)).toEqual(["3aL5jEWqfIwNDB3tdzyzH4"]);
    expect(r.record.added).toBe(1);
  });
});
