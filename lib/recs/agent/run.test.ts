import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { agentConfig, resetAgentCache } from "@/lib/recs/agent/guardrails";
import { MOCK_UNVERIFIED_ID } from "@/lib/recs/agent/mock-claude";
import { agentRecommend, runAgent, type AgentRequest } from "@/lib/recs/agent/run";
import { resetUsage } from "@/lib/recs/ai/usage";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";
import { mockProviders } from "@/lib/recs/mock/providers";
import { bpmFit, energyFit } from "@/lib/recs/next-track";

const REQUEST: AgentRequest = {
  seeds: [{ spotify_id: TRACK_2.id, name: TRACK_2.name, artist: TRACK_2.artists.join(", "), camelot: "8A", bpm: 126 }],
  paired_with: { spotify_id: TRACK_1.id, name: TRACK_1.name, artist: TRACK_1.artists.join(", "), album: TRACK_1.album },
  count: 3,
};

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  resetUsage();
  resetAgentCache();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("runAgent (scripted Claude, real tools and verification)", () => {
  it("returns 3 verified AI picks for the production pair", async () => {
    const outcome = await runAgent(REQUEST, { providers: mockProviders });
    expect(outcome.status).toBe("ok");
    expect(outcome.picks).toHaveLength(3);
    for (const pick of outcome.picks) {
      expect(pick.source).toBe("agent");
      expect(pick.reason.length).toBeGreaterThan(0);
      expect(pick.bpm).toBeGreaterThan(0);
      expect(pick.confidence).toBeGreaterThan(0);
    }
    expect(outcome.tool_calls).toBeGreaterThan(4);
  });

  it("never passes on a track the tools didn't verify", async () => {
    const outcome = await runAgent(REQUEST, { providers: mockProviders });
    const ids = outcome.picks.map((p) => p.spotify_id);
    expect(ids).not.toContain(MOCK_UNVERIFIED_ID);
    expect(outcome.dropped).toContainEqual({ spotify_id: MOCK_UNVERIFIED_ID, why: "not found on Spotify by the tools" });
  });

  it("holds AI picks to the engine's bar: no pair, no radio rips, no off-style tracks", async () => {
    const outcome = await runAgent({ ...REQUEST, count: 10 }, { providers: mockProviders });
    const names = outcome.picks.map((p) => `${p.name} — ${p.artist}`).join("\n");
    expect(names).not.toMatch(/Radiohead|Armada Stream|Witch Doctor|DON.T BELIEVE IT/i);
  });

  it("scores picks for the energy direction asked for, like the engine's, by audio energy when known", async () => {
    const run = async (energy: "up" | "down") =>
      new Map((await runAgent({ ...REQUEST, count: 10, context: { energy } }, { providers: mockProviders })).picks.map((p) => [p.spotify_id, p]));
    const [up, down] = await Promise.all([run("up"), run("down")]);
    const shared = [...up.values()].filter((p) => down.has(p.spotify_id));
    expect(shared.length).toBeGreaterThan(0);
    const seedBpm = REQUEST.seeds[0].bpm;
    const energies = await mockProviders.energies([REQUEST.seeds[0].spotify_id, ...shared.map((p) => p.spotify_id)]);
    const seedEnergy = energies.get(REQUEST.seeds[0].spotify_id)!;
    for (const pick of shared) {
      // With both energies known the vibe decides the direction (as for the engine's picks), else tempo and key do.
      const energy = energies.get(pick.spotify_id);
      const fit = (to: "up" | "down") =>
        energy != null ? energyFit(seedEnergy, energy, to) : bpmFit(seedBpm, pick.bpm, pick.compatibility.type, to);
      const [onUp, onDown] = [up.get(pick.spotify_id)!.score!, down.get(pick.spotify_id)!.score!];
      if (fit("up") !== fit("down")) expect((onUp - onDown) * Math.sign(fit("up") - fit("down"))).toBeGreaterThan(0);
      else expect(onUp).toBe(onDown);
      if (energy != null && energyFit(seedEnergy, energy, "up") >= 0.8) expect(up.get(pick.spotify_id)!.reason).toMatch(/^Lifts the energy · /);
    }
    expect(shared.some((p) => energies.has(p.spotify_id))).toBe(true);
  });

  it("scores picks for the popularity asked for, by Spotify's popularity from the tools", async () => {
    const providers = {
      ...mockProviders,
      searchTrack: async (title: string, artist: string) => {
        const track = await mockProviders.searchTrack(title, artist);
        return track && { ...track, popularity: 90 };
      },
    };
    const run = async (popularity: number) =>
      new Map((await runAgent({ ...REQUEST, count: 10, context: { popularity } }, { providers })).picks.map((p) => [p.spotify_id, p.score]));
    const [big, deep] = await Promise.all([run(90), run(10)]);
    const shared = [...big.keys()].filter((id) => deep.has(id));
    expect(shared.length).toBeGreaterThan(0);
    // Picks only the cache pool saw have no popularity, so they score the same either way.
    for (const id of shared) expect(big.get(id)!).toBeGreaterThanOrEqual(deep.get(id)!);
    expect(shared.some((id) => big.get(id)! > deep.get(id)!)).toBe(true);
  });

  it("flags a pick released this week, from the release date the tools saw", async () => {
    const lastWeek = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    const providers = {
      ...mockProviders,
      searchTrack: async (title: string, artist: string) => {
        const track = await mockProviders.searchTrack(title, artist);
        return track && { ...track, release_date: lastWeek };
      },
    };
    const outcome = await runAgent({ ...REQUEST, count: 10 }, { providers });
    expect(outcome.picks.some((p) => p.new_this_week)).toBe(true);
    const plain = await runAgent({ ...REQUEST, count: 10 }, { providers: mockProviders });
    expect(plain.picks.some((p) => p.new_this_week)).toBe(false);
  });

  it("stops calling tools at the budget and still submits", async () => {
    const config = { ...agentConfig(), maxToolCalls: 2 };
    const outcome = await runAgent(REQUEST, { providers: mockProviders, config });
    expect(outcome.tool_calls).toBeGreaterThan(2);
    expect(outcome.picks.every((p) => p.source === "agent")).toBe(true);
  });

  it("never picks a track already in the set so far", async () => {
    const first = await runAgent(REQUEST, { providers: mockProviders });
    const played = first.picks[0];
    const outcome = await runAgent(
      { ...REQUEST, context: { set_so_far: [{ name: played.name, artist: played.artist }] } },
      { providers: mockProviders }
    );
    expect(outcome.picks.map((p) => p.spotify_id)).not.toContain(played.spotify_id);
    expect(outcome.dropped).toContainEqual({ spotify_id: played.spotify_id, why: "already in the set" });
  });

  it("keeps the deadline while it verifies the submitted picks", async () => {
    // Claude's turn ends fast; then a genre lookup during verification never answers.
    const stalled = { ...mockProviders, trackGenres: () => new Promise<never>(() => {}), artistGenres: () => new Promise<never>(() => {}) };
    const outcome = await runAgent(REQUEST, { providers: stalled, config: { ...agentConfig(), timeoutMs: 200 } });
    expect(outcome).toMatchObject({ status: "timeout", picks: [] });
    expect(outcome.message).toMatch(/longer than/);
  });

  it("returns an error outcome when verification fails", async () => {
    const broken = { ...mockProviders, trackGenres: async () => Promise.reject(new Error("db down")), artistGenres: async () => Promise.reject(new Error("db down")) };
    const outcome = await runAgent(REQUEST, { providers: broken });
    expect(outcome).toMatchObject({ status: "error", picks: [] });
    expect(outcome.message).toMatch(/couldn’t be checked/);
  });

  it("times out cleanly", async () => {
    const slow = { ...mockProviders, publicPlaylists: () => new Promise<never>(() => {}) };
    const outcome = await runAgent(REQUEST, { providers: slow, config: { ...agentConfig(), timeoutMs: 50 } });
    expect(outcome.status).toBe("timeout");
    expect(outcome.picks).toEqual([]);
    expect(outcome.message).toMatch(/longer than/);
  });
});

describe("agentRecommend guardrails", () => {
  it("serves the same seed and context from cache without another run", async () => {
    const first = await agentRecommend(REQUEST, { visitorKey: "a", providers: mockProviders });
    const second = await agentRecommend(REQUEST, { visitorKey: "a", providers: mockProviders });
    expect(first.cached).toBeUndefined();
    expect(second.cached).toBe(true);
    expect(second.picks).toEqual(first.picks);
  });

  it("pauses at the per-visitor cap, then at the global cap", async () => {
    vi.stubEnv("RECS_AGENT_VISITOR_DAILY_CAP", "1");
    vi.stubEnv("RECS_AGENT_GLOBAL_DAILY_CAP", "2");
    const ask = (visitor: string, bpm: number) =>
      agentRecommend({ ...REQUEST, seeds: [{ ...REQUEST.seeds[0], bpm }] }, { visitorKey: visitor, providers: mockProviders });
    expect((await ask("a", 126)).status).toBe("ok");
    const capped = await ask("a", 125);
    expect(capped).toMatchObject({ status: "paused", paused_reason: "visitor_cap" });
    expect(capped.message).toMatch(/AI picks paused/);
    expect((await ask("b", 124)).status).toBe("ok");
    expect(await ask("c", 123)).toMatchObject({ status: "paused", paused_reason: "global_cap" });
  });

  it("is unavailable without a provider, and stays off on Vercel without the usage table", async () => {
    vi.stubEnv("MOCK_APIS", "");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    expect(await agentRecommend(REQUEST, { visitorKey: "a", providers: mockProviders })).toMatchObject({
      status: "paused",
      paused_reason: "unavailable",
    });
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    vi.stubEnv("VERCEL", "1");
    expect(await agentRecommend(REQUEST, { visitorKey: "a", providers: mockProviders, client: null })).toMatchObject({
      status: "paused",
      paused_reason: "unavailable",
    });
  });
});
