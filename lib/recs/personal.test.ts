import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTaste } from "@/lib/dig/store";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { getRecommendations } from "@/lib/recs/engine";
import { FIXTURE_TRACKS, TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { mockProviders } from "@/lib/recs/mock/providers";
import type { NextTrackSeed } from "@/lib/recs/next-track";
import { loadPersonalSignals, noSignals, PERSONAL, personalLift, recordReaction, type PersonalSignals } from "@/lib/recs/personal";

const CLIENT = "33333333-3333-4333-8333-333333333333";
const db = createMockSupabaseClient();
const holdTheFloor = { spotify_id: "mock-hold-the-floor", name: "Hold The Floor", artist: "Duskline", genres: ["tech house"] };

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_SEED", "0");
  vi.stubEnv("MOCK_DB_FILE", "");
  resetMockDb();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

const signals = (patch: Partial<PersonalSignals>): PersonalSignals => ({ ...noSignals(), ...patch });
const track = { id: "x", name: "Static Bloom (Extended Mix)", artist: "Kilo Harbor, Duskline", genres: ["tech house"] };

describe("personalLift", () => {
  it("is nothing without reactions", () => {
    expect(personalLift(null, track)).toEqual({ lift: 0, reason: null });
    expect(personalLift(noSignals(), track)).toEqual({ lift: 0, reason: null });
  });

  it("lifts a song the DJ 🔥'd, whichever release, and leaves out one they 🧊'd", () => {
    expect(personalLift(signals({ songs: { "static bloom::kilo harbor": "fire" } }), track)).toEqual({ lift: PERSONAL.song, reason: "You 🔥'd this" });
    expect(personalLift(signals({ ids: { x: "ice" } }), track)).toBe("iced");
  });

  it("follows learned artist and style scores, capped, naming the strongest", () => {
    expect(personalLift(signals({ artists: { duskline: 2 } }), track)).toEqual({ lift: 2 * PERSONAL.artist, reason: "You 🔥'd Duskline" });
    expect(personalLift(signals({ artists: { "kilo harbor": -5 } }), track)).toEqual({ lift: -PERSONAL.artistCap, reason: null });
    expect(personalLift(signals({ styles: { "tech house": 3 } }), track)).toEqual({ lift: 3 * PERSONAL.style, reason: "You lean into tech house" });
    const all = personalLift(signals({ songs: { "static bloom::kilo harbor": "fire" }, artists: { duskline: 5 }, styles: { "tech house": 5 } }), track);
    expect(all).toMatchObject({ lift: PERSONAL.cap });
  });
});

describe("reactions in the shared Krate model", () => {
  it("records 🔥 like Dig: a track_reactions row and learned artist + style scores", async () => {
    await recordReaction(db, CLIENT, holdTheFloor, "fire");
    expect((await getTaste(db, CLIENT)).learned).toMatchObject({ artists: { duskline: 1 }, styles: { "tech house": 1 } });
    const loaded = await loadPersonalSignals(db, CLIENT, { "mock-static-bloom": "ice" });
    expect(loaded.songs["hold the floor::duskline"]).toBe("fire");
    expect(loaded.ids).toMatchObject({ "mock-hold-the-floor": "fire", "mock-static-bloom": "ice" });
  });

  it("switching 🔥 to 🧊 undoes the 🔥's learning, and null takes it back", async () => {
    await recordReaction(db, CLIENT, holdTheFloor, "fire");
    await recordReaction(db, CLIENT, holdTheFloor, "ice");
    expect((await getTaste(db, CLIENT)).learned.artists).toEqual({ duskline: -1 });
    expect((await loadPersonalSignals(db, CLIENT)).songs["hold the floor::duskline"]).toBe("ice");
    await recordReaction(db, CLIENT, holdTheFloor, null);
    expect((await getTaste(db, CLIENT)).learned.artists).toEqual({});
    expect((await loadPersonalSignals(db, CLIENT)).songs).toEqual({});
  });
});

describe("What's Next with reactions (production pair)", () => {
  const t2 = FIXTURE_TRACKS.find((t) => t.id === TRACK_2.id)!;
  const seed: NextTrackSeed = { spotify_id: t2.id, camelot: t2.camelot!, bpm: t2.bpm!, name: t2.name, artist: t2.artists.join(", ") };
  const pairedWith = { spotify_id: TRACK_1.id, name: TRACK_1.name, artist: TRACK_1.artists.join(", "), album: TRACK_1.album };
  const next = (personal?: PersonalSignals) =>
    getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith, personal } }, { providers: mockProviders });

  it("🔥 lifts the song, saying so; 🧊 takes a song out", async () => {
    const before = await next();
    expect(before.tracks.map((t) => t.name)).toEqual(["Static Bloom (Extended Mix)", "Hold The Floor (Extended Mix)", "Pressure Point (Extended Mix)"]);

    const after = await next(signals({ songs: { "hold the floor::duskline": "fire" }, ids: { "mock-late-checkout": "ice" }, artists: { duskline: 1 } }));
    // Static Bloom, played right after the seed in 3 sets, still leads: taste reorders, it doesn't override evidence.
    expect(after.tracks.map((t) => t.name)).toEqual(["Static Bloom (Extended Mix)", "Hold The Floor (Extended Mix)", "Concrete Bloom"]);
    expect(after.tracks[1].reason).toMatch(/· You 🔥'd this$/);
    expect(after.tracks.map((t) => t.spotify_id)).not.toContain("mock-late-checkout");
    expect(after.tracks).toHaveLength(3);
  });
});
