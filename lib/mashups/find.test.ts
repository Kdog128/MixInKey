import { describe, expect, it } from "vitest";
import { findMashups } from "@/lib/mashups/find";
import { MOCK_TRAITS, MOCK_VERSIONS } from "@/lib/mashups/mock";
import type { FindInput } from "@/lib/mashups/model";
import { versionsIn, type MashupProviders } from "@/lib/mashups/providers";
import { mockProviders } from "@/lib/recs/mock/providers";

const SEED: FindInput["seed"] = { spotify_id: "seed-backroom-ritual", title: "Backroom Ritual", artist: "Ezra Vale", bpm: 127, camelot: "8A", genres: ["tech house"] };

/** The engine's own fixture providers, with traits and versions from the mashup fixtures (no network). */
function providers(overrides: Partial<MashupProviders> = {}): MashupProviders & { searched: string[] } {
  const searched: string[] = [];
  return {
    searched,
    recs: mockProviders,
    async traits(ids) {
      const traits = new Map(ids.flatMap((id) => (MOCK_TRAITS[id] ? [[id, MOCK_TRAITS[id]] as const] : [])));
      traits.set(SEED.spotify_id, { energy: 0.75, instrumentalness: 0.9, genres: [] });
      return traits;
    },
    async versions(track) {
      searched.push(track.title);
      return versionsIn(MOCK_VERSIONS, track);
    },
    ...overrides,
  };
}

const summary = (r: Awaited<ReturnType<typeof findMashups>>) =>
  r.matches.map((m) => [m.track.title, m.part, m.key.shift?.semitones ?? null, m.bpm_gap, m.score]);

describe("findMashups: vocals for an instrumental", () => {
  it("ranks same-key acapellas, a vocal one key shift away and a vocal track; leaves out an instrumental with no vocal", async () => {
    const result = await findMashups({ want: "vocals", seed: SEED }, { providers: providers() });
    expect(summary(result)).toEqual([
      ["DON’T BELIEVE IT", "acapella", null, -1, 95],
      ["Night Bus Theory", "vocal_mix", -1, 1, 92],
      ["Concrete Bloom", "acapella", null, -2, 89],
      ["Warehouse Prayer", "vocal_track", null, 0, 75],
      ["Witch Doctor (Hot Since 82 Remix)", null, null, -2, 75],
    ]);
    expect(result.matches.find((m) => m.track.title === "Night Bus Theory")).toMatchObject({
      from: "cache",
      key: { type: "perfect", shift: { semitones: -1, key: "8A" } },
      versions: [{ kind: "vocal_mix", title: "Night Bus Theory (Vocal Mix)" }],
    });
    expect(result.matches[0].beatport.map((l) => l.kind)).toEqual(["acapella", "vocal_mix"]);
    expect(result.matches[0].genres).toEqual(["tech house"]);
    expect(result.seed).toMatchObject({ camelot: "8A", energy: 0.75, genres: ["tech house"] });
    expect(result.notes).toEqual([]);
  });

  it("holds cache tracks to the engine's bar: real releases in the seed's style", async () => {
    const result = await findMashups({ want: "vocals", seed: SEED }, { providers: providers() });
    const titles = result.matches.map((m) => m.track.title);
    expect(titles).not.toContain("Reality (Armada Stream) [ANR039]"); // radio-stream upload
    expect(titles).not.toContain("Everything In Its Right Place"); // art rock under a tech-house seed
    expect(titles).not.toContain("Untitled Tool"); // no genre or artist evidence
  });

  it("drops anything over 3 BPM away or in a key no ±3 shift fixes", async () => {
    const result = await findMashups({ want: "vocals", seed: SEED }, { providers: providers() });
    const titles = result.matches.map((m) => m.track.title);
    expect(titles).not.toContain("Paper Satellites"); // 9B: nothing within ±3 semitones mixes with 8A
    expect(titles).not.toContain("Late Checkout"); // instrumental, and its only version is a tool
    for (const m of result.matches) expect(Math.abs(m.bpm_gap)).toBeLessThanOrEqual(3);
  });

  it("explains an empty result", async () => {
    const result = await findMashups({ want: "vocals", seed: { ...SEED, bpm: 90 } }, { providers: providers() });
    expect(result.matches).toEqual([]);
    expect(result.notes[0]).toMatch(/\S/);
  });
});

describe("findMashups: style lookups", () => {
  it("asks for genres only for cache rows within tempo and key, a few at a time", async () => {
    const row = (id: string, artist: string, bpm: number, camelot: string) => ({
      spotify_id: id, artist, title: `Song ${id}`, bpm, musical_key: null, camelot_label: camelot, source: null, popularity: null,
      genres: [], artwork_url: null, release_date: null, cached_at: null, lookup_attempted_at: null, essentia_attempted_at: null,
    });
    const pool = [
      row("slow", "Slow Artist", 100, "8A"), // 27 BPM off
      row("clash", "Clash Artist", 127, "2B"), // no ±3 shift fits 8A
      // One shift away (3A −1 → 8A): the engine skips these as transitions, so only the finder asks.
      ...Array.from({ length: 12 }, (_, i) => row(`near-${i}`, `Near Artist ${i}`, 126, "3A")),
    ];
    const asked: string[] = [];
    let active = 0;
    let peak = 0;
    const recs = {
      ...mockProviders,
      cachePool: async () => pool,
      async artistGenres(artist: string) {
        if (!artist.endsWith("Artist") && !artist.startsWith("Near Artist")) return mockProviders.artistGenres(artist);
        asked.push(artist);
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active--;
        return ["tech house"];
      },
    };
    await findMashups({ want: "vocals", seed: SEED }, { providers: providers({ recs }) });
    expect(asked).not.toContain("Slow Artist");
    expect(asked).not.toContain("Clash Artist");
    expect(asked.filter((a) => a.startsWith("Near Artist")).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `Near Artist ${i}`).sort());
    expect(peak).toBeLessThanOrEqual(4);
  });
});

describe("findMashups: cache rows", () => {
  const cacheRow = (over: Record<string, unknown>) => ({
    spotify_id: "x", artist: "A", title: "T", bpm: 126, musical_key: null, camelot_label: null, source: null, popularity: null,
    genres: [], artwork_url: null, release_date: null, cached_at: null, lookup_attempted_at: null, essentia_attempted_at: null,
    ...over,
  });
  const noTraits = { async traits() { return new Map(); } };

  it("reads a row's key from musical_key when it has no Camelot label", async () => {
    const pool = [cacheRow({ spotify_id: "minor-key", artist: "Keyed Artist", title: "Minor Key Tool", musical_key: "Am", genres: ["tech house"] })];
    const result = await findMashups({ want: "vocals", seed: SEED }, { providers: providers({ recs: { ...mockProviders, cachePool: async () => pool } }) });
    expect(result.matches.find((m) => m.track.title === "Minor Key Tool")?.track.camelot).toBe("8A");
  });

  it("fills a recommendation's missing genres from its cache row", async () => {
    // The engine picks Concrete Bloom for DON'T BELIEVE IT; its cache row is tagged tech house. No traits.
    const seed = { spotify_id: "mock-dont-believe-it", title: "DON’T BELIEVE IT", artist: "John Summit, Absolutely", bpm: 126, camelot: "8A", genres: ["tech house"] };
    const result = await findMashups({ want: "instrumentals", seed }, { providers: providers(noTraits) });
    const bloom = result.matches.find((m) => m.track.title === "Concrete Bloom")!;
    expect(bloom.from).toBe("recs");
    expect(bloom.genres).toEqual(["tech house"]);
  });
});

describe("findMashups: instrumentals for a vocal", () => {
  it("prefers ready-made instrumentals and tools, shifts the vocal onto the instrumental's key, and keeps vocal tracks (the Studio splits stems)", async () => {
    const result = await findMashups({ want: "instrumentals", seed: SEED }, { providers: providers() });
    const byTitle = Object.fromEntries(result.matches.map((m) => [m.track.title, m]));
    expect(byTitle["Concrete Bloom"]).toMatchObject({ part: "instrumental" });
    expect(byTitle["Late Checkout"]).toMatchObject({ part: "tool" });
    expect(byTitle["Warehouse Prayer"]).toMatchObject({ part: "tool", key: { type: "energy_boost", shift: null } });
    expect(byTitle["Night Bus Theory"]).toMatchObject({ part: null, key: { shift: { semitones: 1, key: "3A" } } });
    expect(byTitle["DON’T BELIEVE IT"]).toMatchObject({ part: null });
  });
});

it("survives failing trait and version lookups", async () => {
  const p = providers({
    async versions() {
      throw new Error("Spotify down");
    },
    async traits() {
      throw new Error("ReccoBeats down");
    },
  });
  const result = await findMashups({ want: "instrumentals", seed: SEED }, { providers: p });
  expect(result.matches.length).toBeGreaterThan(0);
  expect(result.matches.every((m) => m.versions.length === 0 && m.energy == null)).toBe(true);
});
