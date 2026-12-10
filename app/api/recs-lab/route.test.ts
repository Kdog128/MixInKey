import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/recs-lab/route";
import { GOLDEN_K } from "@/lib/recs/lab/golden";
import * as store from "@/lib/recs/lab/store";
import { resetGoldenStore } from "@/lib/recs/lab/store";

const call = (method: "GET" | "POST", body?: unknown, token?: string) => {
  const request = new NextRequest("http://localhost/api/recs-lab", {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
    headers: token ? { "x-recs-lab-token": token } : {},
  });
  return method === "GET" ? GET(request) : POST(request);
};

beforeEach(() => {
  resetGoldenStore();
  vi.stubEnv("MOCK_APIS", "1");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("/api/recs-lab", () => {
  it("lists the golden seeds and ratings", async () => {
    const data = await (await call("GET")).json();
    expect(data.seeds[0]).toMatchObject({ id: "dont-believe-it", paired_with: { spotify_id: "mock-witch-doctor-mixed" } });
    expect(data.ratings.length).toBeGreaterThan(10);
  });

  it("runs the engine for a seed, with the pair excluded", async () => {
    const data = await (await call("POST", { action: "run", seed_id: "dont-believe-it" })).json();
    expect(data.resolved).toMatchObject({ camelot: "8A", bpm: 126 });
    expect(data.picks.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(data.picks)).not.toMatch(/Witch Doctor|Radiohead/);
  });

  it("saves and clears a rating, then scores the engine", async () => {
    const pick = { spotify_id: "mock-fever-logic", name: "Fever Logic", artist: "Mara Vey, Duskline" };
    await call("POST", { action: "rate", seed_id: "late-checkout", pick, rating: -1 });
    let ratings = (await (await call("GET")).json()).ratings;
    expect(ratings).toContainEqual(expect.objectContaining({ seed_id: "late-checkout", pick_name: "Fever Logic", rating: -1 }));
    await call("POST", { action: "rate", seed_id: "late-checkout", pick, rating: 0 });
    ratings = (await (await call("GET")).json()).ratings;
    expect(ratings.some((r: { pick_name: string; seed_id: string }) => r.seed_id === "late-checkout" && r.pick_name === "Fever Logic")).toBe(false);

    const scored = await (await call("POST", { action: "score" })).json();
    expect(scored.score.score).toBeGreaterThan(0.5);
    expect((await (await call("GET")).json()).runs[0]).toMatchObject({ engine: "mock", score: scored.score.score });
  });

  it("shows each seed exactly the picks it scores: What's Next's 3", async () => {
    const shown = await (await call("POST", { action: "run", seed_id: "dont-believe-it" })).json();
    expect(shown.picks).toHaveLength(GOLDEN_K);
    const scored = await (await call("POST", { action: "score" })).json();
    const perSeed = scored.score.perSeed.find((s: { seed_id: string }) => s.seed_id === "dont-believe-it");
    expect(perSeed.picks.map((p: { name: string }) => p.name)).toEqual(shown.picks.map((p: { name: string }) => p.name));
  });

  it("says when the database refuses a rating, instead of acknowledging it", async () => {
    vi.spyOn(store, "saveRating").mockRejectedValueOnce(new store.GoldenStoreError("Couldn't save the rating."));
    const res = await call("POST", { action: "rate", seed_id: "late-checkout", pick: { name: "X", artist: "Y" }, rating: 1 });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "Couldn't save the rating." });
  });

  it("says when the ratings can't be loaded, and saves no score built without them", async () => {
    const unread = () => new store.GoldenStoreError("Couldn't load the ratings.");
    vi.spyOn(store, "listRatings").mockRejectedValue(unread());
    const saveRun = vi.spyOn(store, "saveRun");
    const scored = await call("POST", { action: "score" });
    expect(scored.status).toBe(502);
    expect(await scored.json()).toEqual({ error: "Couldn't load the ratings." });
    expect(saveRun).not.toHaveBeenCalled();
    const listed = await call("GET");
    expect(listed.status).toBe(502);
  });

  it("needs the lab key outside mock mode", async () => {
    vi.stubEnv("MOCK_APIS", "");
    vi.stubEnv("RECS_LAB_TOKEN", "");
    expect((await call("GET")).status).toBe(503);
    vi.stubEnv("RECS_LAB_TOKEN", "secret-lab-key");
    expect((await call("GET")).status).toBe(401);
    expect((await call("GET", undefined, "wrong")).status).toBe(401);
  });
});
