/**
 * The provider-backed routes (Phase 8): Zod rejects bad input with a 400
 * `{ error }` naming the field, and a caller over the route's rate limit gets
 * a 429 `{ error, code: "rate_limited", retry_after_ms }` with `Retry-After`.
 * Mock mode, so the happy paths run the real pipeline against fixtures.
 */
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { POST as preview } from "@/app/api/deezer/preview/route";
import { GET as featuresGet, POST as features } from "@/app/api/spotify/features/route";
import { GET as recentlyPlayed } from "@/app/api/spotify/recently-played/route";
import { GET as search } from "@/app/api/spotify/search/route";
import { POST as analysis } from "@/app/api/tracks/analysis/route";
import { GET as artworkWall } from "@/app/api/tracks/artwork-wall/route";
import { POST as essentia } from "@/app/api/tracks/essentia/route";
import { POST as metadata } from "@/app/api/tracks/metadata/route";
import { MOCK_TRACKS } from "@/lib/mock/catalog";
import { installMockMode } from "@/lib/mock/install";
import { ROUTE_LIMITS, limitRoute, type RouteLimitName } from "@/lib/rate-limit";

const IP = "203.0.113.7";
const headers = { "x-forwarded-for": IP, "content-type": "application/json" };
const post = (path: string, body: unknown) => new NextRequest(`http://localhost${path}`, { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
const get = (path: string) => new NextRequest(`http://localhost${path}`, { headers });
const umoya = MOCK_TRACKS.find((t) => t.title === "Umoya")!;

/** Spends this IP's whole allowance on `name` (the per-IP rule with the smallest limit). */
function exhaust(name: RouteLimitName) {
  const limit = Math.min(...ROUTE_LIMITS[name].ip.map((rule) => rule.limit));
  for (let i = 0; i < limit; i++) limitRoute({ headers: new Headers(headers) }, name);
}

async function expectRateLimited(res: Response) {
  expect(res.status).toBe(429);
  expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(await res.json()).toMatchObject({ code: "rate_limited", retry_after_ms: expect.any(Number), error: expect.any(String) });
}

async function expectBad(res: Response, field: string | RegExp) {
  expect(res.status).toBe(400);
  expect((await res.json()).error).toMatch(field);
}

beforeAll(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_LATENCY", "0");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("real network used in a test")));
  installMockMode();
  for (const level of ["log", "warn", "error", "info"] as const) vi.spyOn(console, level).mockImplementation(() => {});
});

describe("POST /api/spotify/features", () => {
  it("answers features for valid tracks", async () => {
    const res = await features(post("/api/spotify/features", { tracks: [{ id: umoya.id, name: umoya.title, artist: "Amani Sol", album: "ignored extra field" }] }));
    expect(res.status).toBe(200);
    expect((await res.json()).features[0]).toMatchObject({ bpm: umoya.bpm });
  });

  it("rejects bad input", async () => {
    await expectBad(await features(post("/api/spotify/features", "not json")), /expected object/);
    await expectBad(await features(post("/api/spotify/features", { tracks: [] })), /tracks: No tracks provided/);
    await expectBad(await features(post("/api/spotify/features", { tracks: [{ id: 42 }] })), /tracks\.0\.id/);
    await expectBad(await features(post("/api/spotify/features", { tracks: [{ id: "x", duration_ms: -1 }] })), /tracks\.0\.duration_ms/);
    await expectBad(await features(post("/api/spotify/features", { tracks: Array.from({ length: 51 }, (_, i) => ({ id: `t${i}` })) })), /At most 50/);
    await expectBad(await featuresGet(get("/api/spotify/features?ids=abc,../etc")), /Spotify track id/);
  });

  it("429s over the limit", async () => {
    exhaust("features");
    await expectRateLimited(await features(post("/api/spotify/features", { tracks: [{ id: umoya.id }] })));
    await expectRateLimited(await featuresGet(get(`/api/spotify/features?ids=${umoya.id}`)));
    // Bad input is still a 400 (checked first, costs nothing).
    expect((await features(post("/api/spotify/features", {}))).status).toBe(400);
  });
});

describe("GET /api/spotify/search", () => {
  it("searches, then answers the same query from the cache", async () => {
    const first = await search(get("/api/spotify/search?q=Umoya"));
    expect(first.status).toBe(200);
    expect(first.headers.get("x-cache")).toBeNull();
    const again = await search(get("/api/spotify/search?q=%20umoya%20"));
    expect(again.headers.get("x-cache")).toBe("hit");
    expect((await again.json()).tracks).toEqual((await first.json()).tracks);
  });

  it("short queries answer nothing; long ones are a 400", async () => {
    expect(await (await search(get("/api/spotify/search?q=a"))).json()).toEqual({ tracks: [] });
    expect(await (await search(get("/api/spotify/search"))).json()).toEqual({ tracks: [] });
    await expectBad(await search(get(`/api/spotify/search?q=${"x".repeat(201)}`)), /at most 200/);
  });

  it("429s over the limit", async () => {
    exhaust("search");
    await expectRateLimited(await search(get("/api/spotify/search?q=umoya")));
  });
});

describe("GET /api/spotify/recently-played", () => {
  it("429s over the limit", async () => {
    exhaust("metadata");
    await expectRateLimited(await recentlyPlayed(get("/api/spotify/recently-played")));
  });
});

describe("POST /api/deezer/preview", () => {
  it("serves a preview for a valid request", async () => {
    const res = await preview(post("/api/deezer/preview", { title: umoya.title, artist: "Amani Sol", duration_ms: umoya.durationMs }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
  });

  it("rejects bad input", async () => {
    await expectBad(await preview(post("/api/deezer/preview", {})), /Missing title or ISRC/);
    await expectBad(await preview(post("/api/deezer/preview", { title: "x".repeat(501) })), /title/);
    await expectBad(await preview(post("/api/deezer/preview", { title: "x", spotify_id: "../../me" })), /spotify_id/);
    await expectBad(await preview(post("/api/deezer/preview", { title: "x", duration_ms: "long" })), /duration_ms/);
  });

  it("429s over the limit", async () => {
    exhaust("preview");
    await expectRateLimited(await preview(post("/api/deezer/preview", { title: umoya.title })));
  });
});

describe("/api/tracks/*", () => {
  it("analysis + metadata answer for valid ids and reject bad ones", async () => {
    expect((await analysis(post("/api/tracks/analysis", { spotify_ids: [umoya.id] }))).status).toBe(200);
    expect((await metadata(post("/api/tracks/metadata", { spotify_ids: [umoya.id] }))).status).toBe(200);
    await expectBad(await analysis(post("/api/tracks/analysis", { spotify_ids: "x" })), /spotify_ids/);
    await expectBad(await analysis(post("/api/tracks/analysis", { spotify_ids: Array.from({ length: 501 }, (_, i) => `t${i}`) })), /At most 500/);
    await expectBad(await metadata(post("/api/tracks/metadata", { spotify_ids: ["ok", "not ok!"] })), /spotify_ids\.1/);
  });

  it("essentia saves a reading and rejects bad ones", async () => {
    const saved = await essentia(post("/api/tracks/essentia", { spotify_id: umoya.id, artist: "Amani Sol", title: umoya.title, bpm: 122.4, musical_key: "A minor" }));
    expect(await saved.json()).toMatchObject({ ok: true, cached: "essentia", analysis: { bpm: 122 } });
    await expectBad(await essentia(post("/api/tracks/essentia", { bpm: 120 })), /spotify_id/);
    await expectBad(await essentia(post("/api/tracks/essentia", { spotify_id: umoya.id, bpm: -3 })), /bpm/);
    await expectBad(await essentia(post("/api/tracks/essentia", { spotify_id: umoya.id, failed: "yes" })), /failed/);
  });

  it("artwork-wall checks its limit", async () => {
    expect((await artworkWall(get("/api/tracks/artwork-wall?limit=20"))).status).toBe(200);
    expect((await artworkWall(get("/api/tracks/artwork-wall"))).status).toBe(200);
    await expectBad(await artworkWall(get("/api/tracks/artwork-wall?limit=0")), /limit/);
    await expectBad(await artworkWall(get("/api/tracks/artwork-wall?limit=lots")), /limit/);
  });

  it("each 429s over its limit", async () => {
    exhaust("features");
    await expectRateLimited(await analysis(post("/api/tracks/analysis", { spotify_ids: [umoya.id] })));
    await expectRateLimited(await essentia(post("/api/tracks/essentia", { spotify_id: umoya.id, failed: true })));
    exhaust("metadata");
    await expectRateLimited(await metadata(post("/api/tracks/metadata", { spotify_ids: [umoya.id] })));
    await expectRateLimited(await artworkWall(get("/api/tracks/artwork-wall")));
  });
});
