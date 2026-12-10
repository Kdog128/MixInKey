import { beforeEach, describe, expect, it, vi } from "vitest";

const keys = vi.hoisted(() => ({ getsongbpm: false, soundnet: false }));

vi.mock("./sources", () => ({
  has: { getsongbpm: () => keys.getsongbpm, soundnet: () => keys.soundnet, lastfm: () => false, spotify: () => false },
  acousticBrainzVote: vi.fn(async () => null),
  getSongBpmVote: vi.fn(async () => ({ source: "getsongbpm", bpm: 124, camelot: "4B" })),
  soundNetVote: vi.fn(async () => ({ source: "soundnet", bpm: 124, camelot: "4B" })),
}));

import { nextArtist, recheckLow, tieBreak, type Run } from "./build";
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
