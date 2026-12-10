import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getKeyCompatibility, parseMusicalKeyString } from "@/lib/camelot";
import { MIXABLE_KEY_SCORE } from "@/lib/key-shift";
import { agentConfig, resetAgentCache, writeCachedResult } from "@/lib/recs/agent/guardrails";
import { agentCacheKey, agentRecommend } from "@/lib/recs/agent/run";
import { resetUsage } from "@/lib/recs/ai/usage";
import { getRecommendations, type RecsSource } from "@/lib/recs/engine";
import { FIXTURE_TRACKS, TRACK_1, TRACK_2, type FixtureTrack } from "@/lib/recs/mock/fixtures";
import { mockProviders, toCacheRow } from "@/lib/recs/mock/providers";
import { noSignals, PERSONAL, type PersonalSignals } from "@/lib/recs/personal";
import { blendScore, bpmFit, energyFit, POPULARITY_WEIGHT, QUALITY_WEIGHTS, SOURCE_PRIORITY, styleTags, type NextTrackSeed } from "@/lib/recs/next-track";
import { foldText } from "@/lib/recs/normalize";

const NOW = Date.parse("2026-12-09T12:00:00Z");
const seedOf = (id: string): NextTrackSeed => {
  const t = FIXTURE_TRACKS.find((f) => f.id === id)!;
  return { spotify_id: t.id, camelot: t.camelot!, bpm: t.bpm!, name: t.name, artist: t.artists.join(", "), album: t.album };
};
const PAIR = { spotify_id: TRACK_1.id, name: TRACK_1.name, artist: TRACK_1.artists.join(", "), album: TRACK_1.album };
const options = { providers: mockProviders, now: NOW };

beforeEach(() => {
  // The clock matches NOW, so the mocked new-releases feed (dated from Date.now()) agrees with it.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("MOCK_APIS", "1");
  resetUsage();
  resetAgentCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("blendScore", () => {
  const perfect = { style: 1, key: 1, bpm: 1, evidence: 1, popularity: null };

  it("weights style, then key, then BPM, then evidence, summing to 1", () => {
    expect(QUALITY_WEIGHTS.style).toBeGreaterThan(QUALITY_WEIGHTS.key);
    expect(QUALITY_WEIGHTS.key).toBeGreaterThan(QUALITY_WEIGHTS.bpm);
    expect(blendScore(perfect, "playlists")).toBeCloseTo(1);
    expect(blendScore({ ...perfect, style: 0 }, "playlists")).toBeCloseTo(1 - QUALITY_WEIGHTS.style);
  });

  it("lets DJ sets and own playlists lead with their own evidence", () => {
    const weakEvidence = { ...perfect, evidence: 0 };
    expect(blendScore(weakEvidence, "sets")).toBeLessThan(blendScore(weakEvidence, "playlists"));
  });

  it("counts the popularity slider only when it's set", () => {
    expect(blendScore({ ...perfect, popularity: 0 }, "cache")).toBeCloseTo(1 - POPULARITY_WEIGHT);
    expect(blendScore({ ...perfect, popularity: 1 }, "cache")).toBeCloseTo(1);
  });
});

describe("bpmFit", () => {
  it("is plain tempo closeness without an energy direction", () => {
    expect(bpmFit(126, 126, "perfect")).toBe(1);
    expect(bpmFit(126, 63, "perfect")).toBeGreaterThan(0.5); // half time counts
  });

  it("rewards the requested direction", () => {
    expect(bpmFit(126, 128, "energy_boost", "up")).toBeGreaterThan(bpmFit(126, 124, "energy_drop", "up"));
    expect(bpmFit(126, 124, "energy_drop", "down")).toBeGreaterThan(bpmFit(126, 128, "energy_boost", "down"));
    expect(bpmFit(126, 126, "perfect", "steady")).toBeGreaterThan(bpmFit(126, 129, "adjacent", "steady"));
  });
});

describe("energyFit (vibe)", () => {
  it("Same energy wants equal energy, within ±0.15", () => {
    expect(energyFit(0.78, 0.78, "steady")).toBe(1);
    expect(energyFit(0.78, 0.7, "steady")).toBeCloseTo(0.47, 2);
    expect(energyFit(0.78, 0.6, "steady")).toBe(0);
  });

  it("Build wants a lift of 0.03–0.2 and fades for a drop; Cool down mirrors it", () => {
    expect(energyFit(0.78, 0.84, "up")).toBe(1);
    expect(energyFit(0.78, 0.78, "up")).toBeCloseTo(0.6);
    expect(energyFit(0.78, 0.66, "up")).toBe(0);
    expect(energyFit(0.5, 0.95, "up")).toBe(0.5); // a big jump is still upward
    expect(energyFit(0.78, 0.66, "down")).toBe(1);
    expect(energyFit(0.78, 0.84, "down")).toBeLessThan(0.3);
  });
});

describe("getRecommendations", () => {
  it("next: verified, ranked picks for the production pair, best first", async () => {
    const result = await getRecommendations({ mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: PAIR } }, options);
    expect(result.tracks).toHaveLength(3);
    expect(result.tracks[0]).toMatchObject({ name: "Static Bloom (Extended Mix)", source: "sets" });
    const scores = result.tracks.map((t) => t.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(result.sourcesUsed[0]).toBe("sets");
    for (const t of result.tracks) expect(t.sources[0]).toBe(t.source);
    // Every source that found a returned track counts as used, not just each track's strongest.
    expect(new Set(result.sourcesUsed)).toEqual(new Set(result.tracks.flatMap((t) => t.sources)));
  });

  it("next: an energy direction changes the order", async () => {
    const run = (energy: "up" | "down") =>
      getRecommendations({ mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: PAIR, energy }, count: 8 }, options);
    const [up, down] = await Promise.all([run("up"), run("down")]);
    // Left out of the list counts as last.
    const rank = (r: Awaited<ReturnType<typeof run>>, name: string) => {
      const i = r.tracks.findIndex((t) => t.name.startsWith(name));
      return i < 0 ? Infinity : i;
    };
    // Hold The Floor is 7A at 124 (an energy drop); Pressure Point is 9B at 128 (a lift).
    expect(rank(down, "Hold The Floor")).toBeLessThan(rank(up, "Hold The Floor"));
    expect(rank(up, "Pressure Point")).toBeLessThan(rank(down, "Pressure Point"));
  });

  it("vibe: Build leads with tracks that lift the energy, Cool down with ones that bring it down, and says so", async () => {
    const run = (energy: "up" | "down") =>
      getRecommendations({ mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: PAIR, energy } }, options);
    const [up, down] = await Promise.all([run("up"), run("down")]);
    // Seed energy 0.78. Build: Static Bloom 0.84, the John Summit remix 0.80, Pressure Point 0.90.
    // Cool down: Late Checkout 0.74 leads, then another track below 0.78.
    for (const t of up.tracks.filter((t) => !t.wildcard)) expect(t.reason).toMatch(/^Lifts the energy · /);
    expect(down.tracks[0].name).toBe("Late Checkout (Original Mix)");
    for (const t of down.tracks.slice(0, 2)) expect(t.reason).toMatch(/^Brings the energy down · /);
  });

  it("variety: one track per artist, 2 safe picks and a labelled wildcard", async () => {
    const result = await getRecommendations({ mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: PAIR } }, options);
    const artists = result.tracks.flatMap((t) => t.artist.split(", "));
    expect(new Set(artists).size).toBe(artists.length); // Late Checkout gives way: Static Bloom is Kilo Harbor too
    expect(result.tracks.map((t) => Boolean(t.wildcard))).toEqual([false, false, true]);
    // DJ sets and the label graph found the first two; the wildcard comes from a source they don't use.
    expect(result.tracks[2]).toMatchObject({ name: "First Light", source: "new_releases", new_this_week: true });
    expect(result.tracks[2].reason).toBe("Wildcard · New from Nova Rae this week");
  });

  it("vibe: a hung energy lookup can't stall the request; picks fall back to tempo and key", async () => {
    const providers = { ...mockProviders, energies: () => new Promise<Map<string, number>>(() => {}) };
    const started = Date.now();
    const result = await getRecommendations(
      { mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: PAIR, energy: "up" } },
      { ...options, providers, budgetMs: 200 }
    );
    expect(Date.now() - started).toBeLessThan(2000);
    expect(result.tracks.length).toBeGreaterThan(0);
    expect(result.tracks.some((t) => /Lifts the energy/.test(t.reason))).toBe(false);
  });

  it("sources: only the listed sources run", async () => {
    const result = await getRecommendations(
      { mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: PAIR }, sources: ["cache"] },
      options
    );
    expect(result.tracks.length).toBeGreaterThan(0);
    expect(result.tracks.every((t) => t.source === "cache")).toBe(true);
  });

  it("next: blends in cached AI picks, crediting the AI on a track the engine found too", async () => {
    const seed = seedOf(TRACK_2.id);
    const engineOnly = await getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith: PAIR }, count: 10 }, options);
    await agentRecommend(
      {
        seeds: [{ spotify_id: seed.spotify_id, name: seed.name!, artist: seed.artist!, camelot: seed.camelot, bpm: seed.bpm }],
        paired_with: PAIR,
        count: 3,
      },
      { visitorKey: "test", providers: mockProviders }
    );
    const result = await getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith: PAIR }, count: 10 }, options);
    expect(result.tracks.some((t) => t.sources.includes("agent"))).toBe(true);
    // Whichever pick wins a merge, the engine's evidence (tracklist and Beatport links, label) stays.
    for (const before of engineOnly.tracks) {
      const after = result.tracks.find((t) => t.spotify_id === before.spotify_id);
      if (!after) continue;
      if (before.links) expect(after.links).toMatchObject(before.links);
      if (before.label) expect(after.label).toBe(before.label);
    }
    // The pick's own source first (its reason is about that one), then the rest strongest first, so the
    // two badges What's Next shows are the strongest evidence.
    for (const t of result.tracks) {
      expect(t.sources[0]).toBe(t.source);
      const rest = t.sources.slice(1);
      expect(rest).toEqual([...rest].sort((a, b) => SOURCE_PRIORITY.indexOf(a) - SOURCE_PRIORITY.indexOf(b)));
    }
  });

  it("set: keeps blending in an AI run made with the set so far, on the next request without one", async () => {
    const setSoFar = [{ spotify_id: "mock-concrete-bloom" }];
    const request = { mode: "set" as const, seeds: [seedOf(TRACK_2.id)], context: { setSoFar, pairedWith: PAIR }, count: 10 };
    const fresh = await getRecommendations({ ...request, sources: ["agent"] }, options);
    expect(fresh.tracks.length).toBeGreaterThan(0);
    const later = await getRecommendations(request, options);
    // The cache starts empty in each test, so any AI-credited pick comes from that run.
    expect(later.tracks.some((t) => t.sources.includes("agent"))).toBe(true);
  });

  it("next: a re-roll still blends in the plain cached AI answer", async () => {
    const seed = seedOf(TRACK_2.id);
    await getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith: PAIR }, sources: ["agent"] }, options);
    const reroll = await getRecommendations(
      { mode: "next", seeds: [seed], context: { pairedWith: PAIR, exclude: ["mock-static-bloom"], widen: true }, count: 10 },
      options
    );
    expect(reroll.tracks.some((t) => t.sources.includes("agent"))).toBe(true);
    expect(reroll.tracks.map((t) => t.spotify_id)).not.toContain("mock-static-bloom");
  });

  it("next: a merged pick keeps another recording's tracklist but not its Beatport page or label", async () => {
    const seed = seedOf(TRACK_2.id);
    // A cached AI pick for a remix of Static Bloom that outscores the engine's Extended Mix.
    const remix = {
      spotify_id: "ai-static-bloom-remix",
      name: "Static Bloom (Mara Vey Remix)",
      artist: "Kilo Harbor",
      image: null,
      bpm: 126,
      camelot: "9A",
      compatibility: getKeyCompatibility(parseMusicalKeyString("8A")!, parseMusicalKeyString("9A")!),
      source: "agent" as const,
      sources: ["agent" as const],
      reason: "A remix DJs reach for after it",
      score: 1,
      confidence: 0.9,
    };
    const request = {
      seeds: [{ spotify_id: seed.spotify_id, name: seed.name!, artist: seed.artist!, camelot: seed.camelot, bpm: seed.bpm }],
      paired_with: PAIR,
      count: 3,
    };
    const config = agentConfig();
    await writeCachedResult(agentCacheKey(request, config.model), { status: "ok", picks: [remix], dropped: [], tool_calls: 0, tokens: { input: 0, output: 0 }, model: config.model }, config.cacheTtlMs);
    const result = await getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith: PAIR } }, options);
    const merged = result.tracks.find((t) => t.spotify_id === remix.spotify_id)!;
    expect(merged.sources).toEqual(expect.arrayContaining(["agent", "sets"]));
    expect(merged.links?.tracklist).toBe("https://tracklists.example/defected-ibiza-2026");
    expect(merged.links?.beatport).toBeUndefined();
    expect(merged.label ?? null).toBeNull();
  });

  describe("never suggests the pair or the set, whatever the release", () => {
    /** The mock providers, with extra cache rows (each a full fixture track, so they can be searched and graded). */
    const withRows = (...extra: Array<Partial<FixtureTrack> & Pick<FixtureTrack, "id" | "name" | "artists">>) => {
      const tracks = extra.map((t) => ({ ...TRACK_2, cached: true, genres: ["tech house"], ...t }) as FixtureTrack);
      return {
        ...mockProviders,
        cachePool: async () => [...(await mockProviders.cachePool()), ...tracks.map(toCacheRow)],
        trackMetadata: async (id: string) => {
          const t = tracks.find((x) => x.id === id);
          return t ? { name: t.name, artist: t.artists.join(", "), album: t.album, release_date: t.release_date, image: null } : mockProviders.trackMetadata(id);
        },
      };
    };
    const ids = (result: { tracks: Array<{ spotify_id: string }> }) => result.tracks.map((t) => t.spotify_id);

    it("next: leaves out the seed and the paired track under another Spotify id", async () => {
      const providers = withRows(
        { id: "dbi-compilation", name: "Don't Believe It - Extended Mix", artists: ["John Summit", "Absolutely"] },
        { id: "late-checkout-copy", name: "Late Checkout", artists: ["Kilo Harbor"], camelot: "8A", bpm: 127 }
      );
      const pair = { spotify_id: "mock-late-checkout", name: "Late Checkout", artist: "Kilo Harbor" };
      const result = await getRecommendations({ mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: pair }, count: 10 }, { ...options, providers });
      expect(result.tracks.length).toBeGreaterThan(0);
      expect(ids(result)).not.toContain("dbi-compilation");
      expect(ids(result)).not.toContain("late-checkout-copy");
    });

    it("next: leaves out the paired track by song even when the request names only its id", async () => {
      const providers = withRows({ id: "late-checkout-copy", name: "Late Checkout (Original Mix)", artists: ["Kilo Harbor"], camelot: "8A", bpm: 127 });
      const result = await getRecommendations(
        { mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: { spotify_id: "mock-late-checkout" } }, count: 10 },
        { ...options, providers }
      );
      expect(ids(result)).not.toContain("late-checkout-copy");
      expect(ids(result)).not.toContain("mock-late-checkout");
    });

    it("set: leaves out a track already in the set under another Spotify id", async () => {
      const providers = withRows({ id: "static-bloom-copy", name: "Static Bloom", artists: ["Kilo Harbor"], camelot: "9A", bpm: 126 });
      const setSoFar = [{ spotify_id: "mock-static-bloom", name: "Static Bloom", artist: "Kilo Harbor" }];
      const result = await getRecommendations(
        { mode: "set", seeds: [seedOf(TRACK_2.id)], context: { setSoFar, pairedWith: PAIR }, count: 10 },
        { ...options, providers }
      );
      expect(result.tracks.length).toBeGreaterThan(0);
      expect(ids(result)).not.toContain("static-bloom-copy");
      expect(ids(result)).not.toContain("mock-static-bloom");
    });
  });

  it("next: at most one track per artist, however the credit is written, and the list still fills", async () => {
    const meduza = (id: string, name: string, artists: string[], camelot = "8A") =>
      ({ ...TRACK_2, id, name, artists, album: name, camelot, bpm: 126, cached: true, genres: ["tech house", "house"] }) as FixtureTrack;
    const extra = [meduza("meduza-1", "Lose Control", ["MEDUZA"]), meduza("meduza-2", "Piece Of Your Heart", ["Meduza"]), meduza("meduza-3", "Paradise", ["MEDUZA", "Becky Hill"])];
    const providers = { ...mockProviders, cachePool: async () => [...extra.map(toCacheRow), ...(await mockProviders.cachePool())] };
    const result = await getRecommendations(
      { mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: PAIR }, count: 5, sources: ["cache"] },
      { ...options, providers }
    );
    // All three would rank 3rd to 5th: one stays, and two other artists fill the list.
    const leads = result.tracks.map((t) => t.artist.split(",")[0].trim().toLowerCase());
    expect(leads.filter((a) => a === "meduza")).toHaveLength(1);
    expect(new Set(leads).size).toBe(leads.length);
    expect(result.tracks).toHaveLength(5);
  });

  describe("the DJ's taste moves AI picks like the engine's", () => {
    const seed = seedOf(TRACK_2.id);
    const cacheAiPicks = () =>
      agentRecommend(
        { seeds: [{ spotify_id: seed.spotify_id, name: seed.name!, artist: seed.artist!, camelot: seed.camelot, bpm: seed.bpm }], paired_with: PAIR, count: 3 },
        { visitorKey: "test", providers: mockProviders }
      );
    const run = (personal?: PersonalSignals, sources?: RecsSource[]) =>
      getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith: PAIR, personal }, count: 10, sources }, options);

    it("a 🔥 lifts an AI pick and says so", async () => {
      const [first] = (await cacheAiPicks()).picks;
      const plain = (await run(undefined, ["agent"])).tracks.find((t) => t.spotify_id === first.spotify_id)!;
      const fired = (await run({ ...noSignals(), ids: { [first.spotify_id]: "fire" } }, ["agent"])).tracks.find((t) => t.spotify_id === first.spotify_id)!;
      expect(fired.score).toBeCloseTo(Math.min(1, plain.score + PERSONAL.song), 3);
      expect(fired.reason).toMatch(/You 🔥'd this$/);
    });

    it("a song the DJ's taste demotes stays demoted when the AI found it too", async () => {
      await cacheAiPicks();
      const plain = await run();
      const both = plain.tracks.find((t) => t.sources.includes("agent") && t.sources.some((s) => s !== "agent"))!;
      expect(both).toBeDefined();
      // Static Bloom: the engine has it at 0.998, the AI at 0.917. Demoting its artist by the cap moves both.
      const cold = { ...noSignals(), artists: { [both.artist.split(",")[0].trim().toLowerCase()]: -4 } };
      const demoted = (await run(cold)).tracks.find((t) => t.spotify_id === both.spotify_id)!;
      expect(demoted.score).toBeCloseTo(both.score - PERSONAL.artistCap, 3);
    });

    it("a style the DJ leans away from demotes an AI pick, and one they lean into lifts it", async () => {
      const [first] = (await cacheAiPicks()).picks;
      const tags = await styleTags(mockProviders, { id: first.spotify_id, artist: first.artist });
      expect(tags.length).toBeGreaterThan(0);
      const lean = (score: number) => ({ ...noSignals(), styles: Object.fromEntries(tags.map((tag) => [foldText(tag), score])) });
      const score = async (personal?: PersonalSignals) =>
        (await run(personal, ["agent"])).tracks.find((t) => t.spotify_id === first.spotify_id)!;
      const plain = await score();
      expect((await score(lean(-5))).score).toBeCloseTo(plain.score - PERSONAL.styleCap, 3);
      const warm = await score(lean(5));
      expect(warm.score).toBeCloseTo(Math.min(1, plain.score + PERSONAL.styleCap), 3);
      expect(warm.reason).toMatch(/You lean into /);
    });
  });

  it("next: keeps out an AI pick that's one song of a mashup already in the set", async () => {
    const seed = seedOf(TRACK_2.id);
    const pick = {
      spotify_id: "ai-hold-the-floor",
      name: "Hold The Floor",
      artist: "Duskline",
      image: null,
      bpm: 124,
      camelot: "7A",
      compatibility: getKeyCompatibility(parseMusicalKeyString("8A")!, parseMusicalKeyString("7A")!),
      source: "agent" as const,
      sources: ["agent" as const],
      reason: "DJs play it after this",
      score: 1,
      confidence: 0.9,
    };
    const request = {
      seeds: [{ spotify_id: seed.spotify_id, name: seed.name!, artist: seed.artist!, camelot: seed.camelot, bpm: seed.bpm }],
      paired_with: PAIR,
      count: 3,
    };
    const config = agentConfig();
    await writeCachedResult(agentCacheKey(request, config.model), { status: "ok", picks: [pick], dropped: [], tool_calls: 0, tokens: { input: 0, output: 0 }, model: config.model }, config.cacheTtlMs);
    const setSoFar = [{ spotify_id: "set-mashup", name: "Static Bloom / Hold The Floor", artist: "Kilo Harbor, Duskline" }];
    const result = await getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith: PAIR, setSoFar } }, options);
    expect(result.tracks.map((t) => t.spotify_id)).not.toContain("ai-hold-the-floor");
  });

  it("next: an AI copy of a new release that outscores the engine's keeps its New this week chip", async () => {
    const seed = seedOf(TRACK_2.id);
    const plain = await getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith: PAIR } }, options);
    const fresh = plain.tracks.find((t) => t.new_this_week)!;
    expect(fresh).toBeDefined();
    // The AI found the same release with no release date, and scored it higher.
    const { new_this_week: _flag, ...unflagged } = fresh;
    const pick = { ...unflagged, source: "agent" as const, sources: ["agent" as const], reason: "Claude likes it", score: 1, confidence: 0.9 };
    const request = {
      seeds: [{ spotify_id: seed.spotify_id, name: seed.name!, artist: seed.artist!, camelot: seed.camelot, bpm: seed.bpm }],
      paired_with: PAIR,
      count: 3,
    };
    const config = agentConfig();
    await writeCachedResult(agentCacheKey(request, config.model), { status: "ok", picks: [pick], dropped: [], tool_calls: 0, tokens: { input: 0, output: 0 }, model: config.model }, config.cacheTtlMs);
    const merged = (await getRecommendations({ mode: "next", seeds: [seed], context: { pairedWith: PAIR } }, options)).tracks.find(
      (t) => t.spotify_id === fresh.spotify_id
    )!;
    expect(merged).toMatchObject({ source: "agent", new_this_week: true });
    expect(merged.sources).toContain(fresh.source);
  });

  it("bench: never offers another release of one of the seeds", async () => {
    const radioEdit = { spotify_id: "static-bloom-radio", name: "Static Bloom (Radio Edit)", artist: "Kilo Harbor", camelot: "9A", bpm: 126, album: "Static Bloom", release_date: "2026-01-01" };
    const result = await getRecommendations({ mode: "bench", seeds: [radioEdit, seedOf(TRACK_2.id)], count: 6 }, options);
    expect(result.tracks.length).toBeGreaterThan(0);
    expect(result.tracks.map((t) => t.name).join("\n")).not.toMatch(/Static Bloom/);
  });

  it("next: one per artist still fills the list when one artist dominates the best picks", async () => {
    const seed = seedOf(TRACK_2.id);
    const real = await mockProviders.cachePool();
    const like = real.find((r) => r.title?.startsWith("Late Checkout")) ?? real[0];
    // Eight close matches by one artist come first in the cache's own order.
    const prolific = Array.from({ length: 8 }, (_, i) => ({
      ...like,
      spotify_id: `prolific-${i}`,
      title: `Prolific Cut ${i + 1}`,
      artist: "Prolific DJ",
      bpm: seed.bpm,
      camelot_label: seed.camelot,
    }));
    const providers = { ...mockProviders, cachePool: async () => [...prolific, ...real] };
    const result = await getRecommendations(
      { mode: "next", seeds: [seed], context: { pairedWith: PAIR }, count: 3, sources: ["cache"] },
      { ...options, providers }
    );
    expect(result.tracks).toHaveLength(3);
    expect(new Set(result.tracks.map((t) => t.artist)).size).toBe(3);
  });

  it("agent only: says why when there are no AI picks (switched off, capped, timed out)", async () => {
    vi.stubEnv("RECS_AGENT_ENABLED", "0");
    const result = await getRecommendations(
      { mode: "next", seeds: [seedOf(TRACK_2.id)], context: { pairedWith: PAIR }, sources: ["agent"] },
      options
    );
    expect(result.tracks).toEqual([]);
    expect(result.empty?.message).toBe("AI picks are switched off.");
    expect(result.notes).toContain("AI picks are switched off.");
  });

  it("bridge: one track that mixes cleanly out of Track 1 and into Track 2", async () => {
    const from = seedOf(TRACK_2.id); // 8A, 126
    const to = seedOf("mock-second-wind"); // 10A, 126: two steps away
    const result = await getRecommendations({ mode: "bridge", seeds: [from, to] }, options);
    expect(result.tracks.length).toBeGreaterThan(0);
    for (const t of result.tracks) {
      const key = parseMusicalKeyString(t.camelot)!;
      expect(getKeyCompatibility(parseMusicalKeyString("8A")!, key).score).toBeGreaterThanOrEqual(MIXABLE_KEY_SCORE);
      expect(getKeyCompatibility(key, parseMusicalKeyString("10A")!).score).toBeGreaterThanOrEqual(MIXABLE_KEY_SCORE);
      expect(t.spotify_id).not.toBe(to.spotify_id);
    }
    expect(result.tracks[0].name).toMatch(/Static Bloom/);
  });

  it("set: never repeats a track from the set so far", async () => {
    const setSoFar = [{ spotify_id: "mock-static-bloom" }, { spotify_id: "mock-late-checkout" }];
    const result = await getRecommendations(
      { mode: "set", seeds: [seedOf(TRACK_2.id)], context: { setSoFar, pairedWith: PAIR } },
      options
    );
    expect(result.tracks.map((t) => t.spotify_id)).not.toContain("mock-static-bloom");
    expect(result.tracks.map((t) => t.spotify_id)).not.toContain("mock-late-checkout");
    expect(result.tracks.length).toBeGreaterThan(0);
  });

  it("bench: backups that mix with recent seeds, ranking tracks that fit several higher", async () => {
    const result = await getRecommendations(
      { mode: "bench", seeds: [seedOf("mock-concrete-bloom"), seedOf(TRACK_2.id)], count: 5, sources: ["cache"] },
      options
    );
    expect(result.tracks.length).toBeGreaterThan(0);
    expect(result.tracks.map((t) => t.spotify_id)).not.toContain(TRACK_2.id);
    expect(result.tracks.map((t) => t.spotify_id)).not.toContain("mock-concrete-bloom");
  });

  it("bench: a track that fits several seeds gets its bonus even when one seed has a better pick by the same artist", async () => {
    const row = (id: string, bpm: number, camelot: string, artist = "Act A") =>
      toCacheRow({ ...TRACK_2, id, name: id, artists: [artist], album: id, bpm, camelot, cached: true, genres: ["tech house", "house"] });
    // Seeds 8A/126 and 10A/116. "both" (9A, 121) fits both. "first-only" (7A, 126), by the same artist, fits only the
    // first, where it ranks above "both", so a one-per-artist cut per seed hid "both" there and it lost its bonus.
    const rows = [row("both", 121, "9A"), row("first-only", 126, "7A"), row("other-1", 124, "8A", "Act B"), row("other-2", 118, "10A", "Act C")];
    const providers = { ...mockProviders, cachePool: async () => rows };
    const first = seedOf(TRACK_2.id);
    const second = { spotify_id: "seed-two", camelot: "10A", bpm: 116, name: "Seed Two", artist: "John Summit" };
    const alone = await getRecommendations({ mode: "next", seeds: [second], count: 5, sources: ["cache"] }, { ...options, providers });
    const bench = await getRecommendations({ mode: "bench", seeds: [first, second], count: 5, sources: ["cache"] }, { ...options, providers });
    const byActA = bench.tracks.filter((t) => t.artist === "Act A");
    expect(byActA.map((t) => t.spotify_id)).toEqual(["both"]);
    expect(byActA[0].score).toBeCloseTo(alone.tracks.find((t) => t.spotify_id === "both")!.score + 0.05, 3);
  });

  it("bench: never offers the paired track", async () => {
    const result = await getRecommendations(
      { mode: "bench", seeds: [seedOf("mock-concrete-bloom"), seedOf(TRACK_2.id)], context: { pairedWith: PAIR }, count: 5 },
      options
    );
    expect(result.tracks.length).toBeGreaterThan(0);
    expect(result.tracks.map((t) => t.spotify_id)).not.toContain(TRACK_1.id);
    expect(result.tracks.map((t) => t.name).join(" ")).not.toMatch(/Witch Doctor/);
  });
});
