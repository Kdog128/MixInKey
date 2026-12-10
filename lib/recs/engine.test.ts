import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getKeyCompatibility, parseMusicalKeyString } from "@/lib/camelot";
import { MIXABLE_KEY_SCORE } from "@/lib/key-shift";
import { agentConfig, resetAgentCache, writeCachedResult } from "@/lib/recs/agent/guardrails";
import { agentCacheKey, agentRecommend } from "@/lib/recs/agent/run";
import { resetUsage } from "@/lib/recs/ai/usage";
import { getRecommendations } from "@/lib/recs/engine";
import { FIXTURE_TRACKS, TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { mockProviders } from "@/lib/recs/mock/providers";
import { blendScore, bpmFit, energyFit, POPULARITY_WEIGHT, QUALITY_WEIGHTS, SOURCE_PRIORITY, type NextTrackSeed } from "@/lib/recs/next-track";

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
