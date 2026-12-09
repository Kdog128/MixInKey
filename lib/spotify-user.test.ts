import { describe, expect, it } from "vitest";
import { chunk, PLAYLIST_BATCH, playlistPlan } from "@/lib/spotify-playlist";
import { userErrorFrom } from "@/lib/spotify-user";

const ID = "4uLU6hMCjMI75M1A2tKUQC";
const json = (status: number, body: unknown, headers?: HeadersInit) => new Response(JSON.stringify(body), { status, headers });

describe("playlist batcher", () => {
  it("splits into batches of 100, keeping order", () => {
    const uris = Array.from({ length: 250 }, (_, i) => `u${i}`);
    const batches = chunk(uris, PLAYLIST_BATCH);
    expect(batches.map((b) => b.length)).toEqual([100, 100, 50]);
    expect(batches.flat()).toEqual(uris);
    expect(chunk([], 100)).toEqual([]);
    expect(chunk(["a"], 100)).toEqual([["a"]]);
  });

  it("keeps tracks with a Spotify id as uris in play order and reports the rest", () => {
    const plan = playlistPlan([
      { spotify_id: ID, title: "One", artist: "A" },
      { spotify_id: null, title: "Local Dub", artist: "Me" },
      { spotify_id: "itunes-123", title: "From iTunes", artist: "B" },
      { spotify_id: ID.replace("4", "5"), title: "Two", artist: "C" },
    ]);
    expect(plan.uris).toEqual([`spotify:track:${ID}`, `spotify:track:${ID.replace("4", "5")}`]);
    expect(plan.missing).toEqual([
      { title: "Local Dub", artist: "Me" },
      { title: "From iTunes", artist: "B" },
    ]);
  });
});

describe("Spotify refusals the DJ can act on", () => {
  it("401 → expired, 403 → not allow-listed or a missing scope", async () => {
    expect(await userErrorFrom(json(401, { error: { status: 401, message: "The access token expired" } }))).toMatchObject({ code: "expired", status: 401 });
    const allowList = await userErrorFrom(json(403, { error: { status: 403, message: "User not registered in the Developer Dashboard" } }));
    expect(allowList).toMatchObject({ code: "not_allowlisted", status: 403 });
    expect(allowList.message).toMatch(/owner and up to 5 allow-listed accounts/);
    expect(await userErrorFrom(json(403, { error: { status: 403, message: "Insufficient client scope" } }))).toMatchObject({ code: "scope" });
  });

  it("429 → rate limited with Retry-After; a quota error says so; anything else failed", async () => {
    expect(await userErrorFrom(json(429, { error: { status: 429 } }, { "retry-after": "12" }))).toMatchObject({ code: "rate_limited", retryAfter: 12, message: expect.stringMatching(/12 seconds/) });
    expect(await userErrorFrom(json(429, { error: { status: 429, reason: "QUOTA_EXCEEDED" } }))).toMatchObject({ code: "rate_limited", retryAfter: null, message: expect.stringMatching(/quota/) });
    expect(await userErrorFrom(new Response("<html>", { status: 503 }))).toMatchObject({ code: "failed", status: 502 });
  });
});
