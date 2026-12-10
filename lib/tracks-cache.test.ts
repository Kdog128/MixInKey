import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as placeholders } from "@/app/api/placeholders/route";
import { createMockSupabaseClient } from "@/lib/mock/db/client";
import { resetMockDb } from "@/lib/mock/db/store";
import { getCachedTrackRowsByIds, getRecentCachedArtworkUrls, safeArtworkUrl, saveCachedTrackAnalysis, upsertTrackCacheMetadata } from "@/lib/tracks-cache";
import type { AudioAnalysis } from "@/lib/audio-analysis";

const db = createMockSupabaseClient();
const COVER = "https://i.scdn.co/image/ab67616d0000b273real";
const MISS: AudioAnalysis = { bpm: null, musicalKey: null, camelot: null, source: null, popularity: null, genres: [] };

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.stubEnv("MOCK_DB_FILE", "");
  vi.stubEnv("MOCK_SEED", "none");
  for (const level of ["log", "info", "warn"] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
  resetMockDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetMockDb();
});

async function cached(spotifyId: string) {
  await db.from("tracks_cache").insert({ spotify_id: spotifyId, title: "Gypsy Woman", artist: "Crystal Waters", bpm: 122, musical_key: "A minor", camelot_label: "8A", source: "soundnet", artwork_url: COVER, release_date: "1991-03-01" });
}

describe("the shared tracks cache keeps what it knows", () => {
  it("a request's title, artist, artwork and release date don't overwrite a cached track's", async () => {
    await cached("sp-real");
    const request = { spotify_id: "sp-real", title: "Buy cheap pills here", artist: "spam.example", artwork_url: "https://i.scdn.co/image/someone-elses-cover", release_date: "2099-01-01" };
    await upsertTrackCacheMetadata(request);
    await saveCachedTrackAnalysis(request, MISS, { completedLookup: true });
    await saveCachedTrackAnalysis(request, { ...MISS, bpm: 124, musicalKey: "C major", camelot: { number: 8, letter: "B", label: "8B", musicalKey: "C" }, source: "getsongbpm" });
    expect((await getCachedTrackRowsByIds(["sp-real"])).get("sp-real")).toMatchObject({ title: "Gypsy Woman", artist: "Crystal Waters", artwork_url: COVER, release_date: "1991-03-01" });
  });

  it("fills only what's missing, and only keeps artwork from a known image CDN over https", async () => {
    await db.from("tracks_cache").insert({ spotify_id: "sp-bare", title: null, artist: null, artwork_url: null });
    await upsertTrackCacheMetadata({ spotify_id: "sp-bare", title: "Gypsy Woman", artist: "Crystal Waters", artwork_url: "http://evil.example/x.png" });
    expect((await getCachedTrackRowsByIds(["sp-bare"])).get("sp-bare")).toMatchObject({ title: "Gypsy Woman", artist: "Crystal Waters", artwork_url: null });
    await upsertTrackCacheMetadata({ spotify_id: "sp-bare", title: "Other", artist: "Other", artwork_url: COVER });
    expect((await getCachedTrackRowsByIds(["sp-bare"])).get("sp-bare")).toMatchObject({ title: "Gypsy Woman", artist: "Crystal Waters", artwork_url: COVER });
  });

  it("a request can't hold a track's metadata: what the server got from Spotify itself corrects it, and sticks", async () => {
    // A failed /api/tracks/essentia POST (or any request) seeds a track nobody has cached yet.
    const spoof = { spotify_id: "sp-new", title: "Buy cheap pills", artist: "spam.example", artwork_url: "https://i.scdn.co/image/spam" };
    await saveCachedTrackAnalysis(spoof, MISS, { completedLookup: true, essentiaAttempted: true });
    expect((await getCachedTrackRowsByIds(["sp-new"])).get("sp-new")).toMatchObject({ title: "Buy cheap pills" });

    // Spotify's own answer for the id (Dig verification, the features route's track lookup) wins...
    const spotify = { spotify_id: "sp-new", title: "Gypsy Woman", artist: "Crystal Waters", artwork_url: COVER, release_date: "1991-03-01", verified: true };
    await upsertTrackCacheMetadata(spotify);
    expect((await getCachedTrackRowsByIds(["sp-new"])).get("sp-new")).toMatchObject({ title: "Gypsy Woman", artist: "Crystal Waters", artwork_url: COVER, release_date: "1991-03-01" });

    // ...including through an analysis save, and a later request can't take it back.
    await saveCachedTrackAnalysis(spoof, { ...MISS, bpm: 120, musicalKey: "A minor", camelot: { number: 8, letter: "A", label: "8A", musicalKey: "Am" }, source: "soundnet" });
    await upsertTrackCacheMetadata(spoof);
    expect((await getCachedTrackRowsByIds(["sp-new"])).get("sp-new")).toMatchObject({ title: "Gypsy Woman", artist: "Crystal Waters", artwork_url: COVER, bpm: 120 });
  });

  it("a verified save corrects a cached track's metadata on every write path", async () => {
    await cached("sp-real");
    await db.from("tracks_cache").update({ title: "Old spoof", artwork_url: "https://i.scdn.co/image/spoof" }).eq("spotify_id", "sp-real");
    await saveCachedTrackAnalysis({ spotify_id: "sp-real", title: "Gypsy Woman (Remastered)", artist: "Crystal Waters", artwork_url: COVER, verified: true }, MISS, { completedLookup: true });
    expect((await getCachedTrackRowsByIds(["sp-real"])).get("sp-real")).toMatchObject({ title: "Gypsy Woman (Remastered)", artwork_url: COVER, bpm: 122 });
  });

  it("the artwork wall shows only safe covers", async () => {
    await cached("sp-real");
    await db.from("tracks_cache").insert({ spotify_id: "sp-old", artwork_url: "https://tracker.example/pixel.gif", cached_at: new Date().toISOString() });
    expect(await getRecentCachedArtworkUrls(10)).toEqual([COVER]);
  });

  it("placeholders show other visitors only tracks a provider vouched for", async () => {
    await cached("sp-real");
    await db.from("tracks_cache").insert({ spotify_id: "made-up-id", title: "Buy cheap pills", artist: "spam.example", source: null, cached_at: new Date().toISOString() });
    const { tracks } = (await (await placeholders(new NextRequest("http://x/api/placeholders"))).json()) as { tracks: { title: string; artist: string }[] };
    expect(tracks).toContainEqual({ title: "Gypsy Woman", artist: "Crystal Waters" });
    expect(tracks.map((t) => t.title)).not.toContain("Buy cheap pills");
  });

  it("safeArtworkUrl", () => {
    expect(safeArtworkUrl(COVER)).toBe(COVER);
    expect(safeArtworkUrl("https://is1-ssl.mzstatic.com/image/thumb/x/640x640bb.jpg")).not.toBeNull();
    expect(safeArtworkUrl("https://e-cdns-images.dzcdn.net/images/cover/x/500x500.jpg")).not.toBeNull();
    expect(safeArtworkUrl("/api/mock/artwork/7")).toBe("/api/mock/artwork/7");
    // Browsers read "\\" as "/" and drop tabs and newlines, so these all load from another host.
    for (const bad of ["http://i.scdn.co/image/x", "https://i.scdn.co.evil.example/x", "//evil.example/x", "/\\tracker.example/pixel.gif", "/\t/tracker.example/pixel.gif", "/\n/tracker.example/x", "https://i.scdn.co\\@evil.example/x", "javascript:alert(1)", "data:image/png;base64,AAAA", "not a url", ""]) {
      expect(safeArtworkUrl(bad)).toBeNull();
    }
  });
});
