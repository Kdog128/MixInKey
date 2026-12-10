import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/recommendations/agent/route";
import { resetAgentCache } from "@/lib/recs/agent/guardrails";
import { resetUsage } from "@/lib/recs/ai/usage";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";

vi.mock("next/server", async (load) => ({ ...(await load<typeof import("next/server")>()), after: () => {} }));

const post = (body: unknown, ip = "203.0.113.7") =>
  POST(
    new NextRequest("http://localhost/api/recommendations/agent", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "x-forwarded-for": ip },
    })
  );

const BODY = {
  seeds: [{ spotify_id: TRACK_2.id, name: TRACK_2.name, artist: TRACK_2.artists.join(", "), camelot: "8A", bpm: 126 }],
  paired_with: { spotify_id: TRACK_1.id, name: TRACK_1.name, artist: TRACK_1.artists.join(", "), album: TRACK_1.album },
};

beforeEach(() => {
  resetUsage();
  resetAgentCache();
  vi.stubEnv("MOCK_APIS", "1");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/recommendations/agent", () => {
  it("returns verified AI picks for the pair in mock mode", async () => {
    const res = await post(BODY);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.status).toBe("ok");
    expect(data.picks).toHaveLength(3);
    expect(data.picks.map((p: { spotify_id: string }) => p.spotify_id)).not.toContain(TRACK_1.id);
  });

  it("serves cached picks only when asked, without spending a run", async () => {
    expect(await (await post({ ...BODY, cached_only: true })).json()).toMatchObject({ picks: [], cached: false });
    await post(BODY);
    expect(await (await post({ ...BODY, cached_only: true })).json()).toMatchObject({ cached: true });
  });

  it("asks past picks already on screen instead of serving the cached answer again", async () => {
    const shown: string[] = (await (await post(BODY)).json()).picks.map((p: { spotify_id: string }) => p.spotify_id);
    const again = await (await post({ ...BODY, exclude: shown })).json();
    expect(again.cached).toBeUndefined();
    expect(again.picks.length).toBeGreaterThan(0);
    expect(again.picks.filter((p: { spotify_id: string }) => shown.includes(p.spotify_id))).toEqual([]);
  });

  it("pauses a visitor at the daily cap, counted by IP", async () => {
    vi.stubEnv("RECS_AGENT_VISITOR_DAILY_CAP", "1");
    await post(BODY);
    const second = await (await post({ ...BODY, count: 2 })).json();
    expect(second).toMatchObject({ status: "paused", paused_reason: "visitor_cap" });
    expect((await (await post({ ...BODY, count: 2 }, "198.51.100.1")).json()).status).toBe("ok");
  });

  it("rejects a request without seeds", async () => {
    expect((await post({ seeds: [] })).status).toBe(400);
  });

  it("rejects a seed key it can't read before spending the visitor's run", async () => {
    vi.stubEnv("RECS_AGENT_VISITOR_DAILY_CAP", "1");
    const bad = await post({ ...BODY, seeds: [{ ...BODY.seeds[0], camelot: "13A" }] });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: expect.stringMatching(/Camelot key/) });
    expect((await (await post(BODY)).json()).status).toBe("ok");
  });
});
