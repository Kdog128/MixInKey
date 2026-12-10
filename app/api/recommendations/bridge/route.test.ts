import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/recommendations/bridge/route";
import { TRACK_2 } from "@/lib/recs/mock/fixtures";

vi.mock("next/server", async (load) => ({ ...(await load<typeof import("next/server")>()), after: () => {} }));

// `bust=1`: skip the bridge cache, which mock mode keeps in memory across tests.
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/recommendations/bridge?bust=1", { method: "POST", body: JSON.stringify(body) }));

const track1 = { spotify_id: TRACK_2.id, camelot: "8A", bpm: 126, name: TRACK_2.name, artist: TRACK_2.artists.join(", ") };
const track2 = { spotify_id: "mock-second-wind", camelot: "10A", bpm: 126, name: "Second Wind", artist: "Low Tide Club" };

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/recommendations/bridge (MOCK_APIS=1)", () => {
  it("bridges a two-step key gap with one verified, in-style track from the engine", async () => {
    const data = await (await post({ track1, track2 })).json();
    expect(data).toMatchObject({ type: "path", complete: true, intermediateCount: 1 });
    expect(data.path.map((s: { role: string }) => s.role)).toEqual(["start", "bridge", "end"]);
    expect(data.path[1]).toMatchObject({ name: "Static Bloom (Extended Mix)", camelot: "9A", source: "sets" });
    expect(data.path[1].reason).toBeTruthy();
    expect(data.path[1].fromPrevious.type).toBe("energy_boost");
    expect(data.path[2].fromPrevious.type).toBe("energy_boost");
    expect(data.message).toBe("Shortest mix uses 1 bridge track at 6% BPM.");
  });

  it("offers a clean bridge for adjacent keys, which the cache path would call a direct mix", async () => {
    const pressure = { spotify_id: "mock-pressure-point", camelot: "9B", bpm: 128, name: "Pressure Point", artist: "Oto Ferro" };
    const data = await (await post({ track1, track2: pressure })).json();
    expect(data.path).toHaveLength(3);
    expect(data.path[1].fromPrevious.score).toBeGreaterThanOrEqual(80);
    expect(data.path[2].fromPrevious.score).toBeGreaterThanOrEqual(80);
    expect(data.alternatives.length).toBeGreaterThan(0);
  });

  it("leaves a pair with an unknown tempo to the cache path, since the engine can't check the hops' BPM", async () => {
    const data = await (await post({ track1, track2: { ...track2, bpm: 0 } })).json();
    expect(data.path.some((s: { source?: string }) => s.source)).toBe(false);
  });

  it("still says when the pair mixes directly", async () => {
    const data = await (await post({ track1, track2: { ...track2, camelot: "9A" } })).json();
    expect(data).toMatchObject({ complete: true, intermediateCount: 0 });
    expect(data.path[1]?.source).toBeUndefined();
  });
});
