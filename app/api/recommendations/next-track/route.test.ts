import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/recommendations/next-track/route";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";

const post = (body: unknown) =>
  POST(
    new NextRequest("http://localhost/api/recommendations/next-track", {
      method: "POST",
      body: JSON.stringify(body),
    })
  );

const track2 = {
  spotify_id: TRACK_2.id,
  camelot: TRACK_2.camelot,
  bpm: TRACK_2.bpm,
  name: TRACK_2.name,
  artist: TRACK_2.artists.join(", "),
};

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/recommendations/next-track (MOCK_APIS=1)", () => {
  it("returns verified suggestions for DON'T BELIEVE IT with sources and reasons", async () => {
    const res = await post({ track2 });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.empty).toBeNull();
    expect(data.notes).toEqual([]);
    expect(data.sources_used[0]).toBe("sets");
    expect(data.tracks).toHaveLength(3);
    expect(data.tracks[0].score).toBeGreaterThan(0.8);
    expect(data.tracks[0].sources[0]).toBe("sets");
    expect(data.tracks[0]).toMatchObject({
      name: "Static Bloom (Extended Mix)",
      artist: "Kilo Harbor",
      bpm: 126,
      camelot: "9A",
      compatibility: { type: "energy_boost" },
      source: "sets",
      reason: "Played right after it in 3 sets, including Defected Ibiza 2026",
      label: "Harbor Sound",
      links: { tracklist: "https://tracklists.example/defected-ibiza-2026", beatport: "https://beatport.example/track/static-bloom" },
    });
  });

  it("never returns Track 1 of the pair or a song inside it", async () => {
    const pair = { spotify_id: TRACK_1.id, name: TRACK_1.name, artist: TRACK_1.artists.join(", "), album: TRACK_1.album };
    for (const widen of [false, true]) {
      const data = await (await post({ track2, paired_with: pair, widen, exclude_spotify_ids: [] })).json();
      for (const track of data.tracks) {
        expect(track.spotify_id).not.toBe(TRACK_1.id);
        expect(track.name).not.toMatch(/Witch Doctor/);
      }
    }
  });

  it("re-rolls with exclusions to new tracks", async () => {
    const first = await (await post({ track2 })).json();
    const shown = first.tracks.map((t: { spotify_id: string }) => t.spotify_id);
    const second = await (await post({ track2, widen: true, exclude_spotify_ids: shown })).json();
    expect(second.tracks.length).toBeGreaterThan(0);
    for (const track of second.tracks) expect(shown).not.toContain(track.spotify_id);
  });

  it("serves the Set Planner from the engine, not just the cache, with the whole set excluded", async () => {
    const set = [TRACK_2.id, "mock-static-bloom"];
    const data = await (await post({ track2, exclude_spotify_ids: set })).json();
    expect(data.sources_used).toContain("sets");
    expect(data.tracks.length).toBeGreaterThan(0);
    for (const track of data.tracks) {
      expect(set).not.toContain(track.spotify_id);
      expect(track).toMatchObject({ source: expect.any(String), reason: expect.any(String) });
    }
  });

  it("returns more picks when asked (the card lifts owned tracks from them), at most 10", async () => {
    const six = await (await post({ track2, count: 6 })).json();
    expect(six.tracks.length).toBeGreaterThan(3);
    expect(six.tracks.length).toBeLessThanOrEqual(6);
    const capped = await (await post({ track2, count: 50 })).json();
    expect(capped.tracks.length).toBeLessThanOrEqual(10);
  });

  it("keeps the newest 300 of the browser's reactions, so a fresh 🧊 always counts", async () => {
    const engine = await import("@/lib/recs/engine");
    const spy = vi.spyOn(engine, "getRecommendations");
    const ids = Array.from({ length: 301 }, (_, i) => `t-${i}`);
    const reactions = Object.fromEntries(ids.map((id) => [id, "ice"]));
    // By time: the newest is t-0 here, though the browser sent it first.
    const reacted_at = Object.fromEntries(ids.map((id, i) => [id, new Date(Date.UTC(2026, 0, 1) + (i === 0 ? 10_000 : i) * 1000).toISOString()]));
    await post({ track2, reactions, reacted_at });
    const timed = spy.mock.calls[0][0].context!.personal!;
    expect(Object.keys(timed.ids)).toHaveLength(300);
    expect(timed.ids).toHaveProperty("t-0", "ice");
    expect(timed.ids).not.toHaveProperty("t-1");
    expect(timed.localAt["t-0"]).toBe(reacted_at["t-0"]);
    // Without times, by order: the browser's store adds the newest last.
    await post({ track2, reactions });
    const ordered = spy.mock.calls[1][0].context!.personal!;
    expect(ordered.ids).toHaveProperty("t-300", "ice");
    expect(ordered.ids).not.toHaveProperty("t-0");
  });

  it("leaves the Set Planner's set out in any release, by the names it sends", async () => {
    const engine = await import("@/lib/recs/engine");
    const spy = vi.spyOn(engine, "getRecommendations");
    const set_so_far = [{ spotify_id: "mock-static-bloom", name: "Static Bloom", artist: "Kilo Harbor" }];
    const data = await (await post({ track2, set_so_far })).json();
    expect(spy.mock.calls[0][0].context).toMatchObject({ setSoFar: set_so_far });
    for (const track of data.tracks) expect(track.name).not.toMatch(/^Static Bloom/);
  });

  it("leaves out every track of a set longer than 200 tracks", async () => {
    const engine = await import("@/lib/recs/engine");
    const spy = vi.spyOn(engine, "getRecommendations");
    const filler = Array.from({ length: 250 }, (_, i) => ({ spotify_id: `set-${i}`, name: `Track ${i}`, artist: "Someone" }));
    const set_so_far = [...filler, { spotify_id: "mock-static-bloom", name: "Static Bloom", artist: "Kilo Harbor" }];
    const data = await (await post({ track2, set_so_far })).json();
    expect(spy.mock.calls[0][0].context?.setSoFar).toHaveLength(251);
    for (const track of data.tracks) expect(track.name).not.toMatch(/^Static Bloom/);
  });

  it("rejects bad input", async () => {
    expect((await post({ track2: { ...track2, camelot: "nope" } })).status).toBe(400);
    expect((await post({ track2: { name: "x" } })).status).toBe(400);
  });
});
