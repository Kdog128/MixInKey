import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/recommendations/bridge/route";
import type { TracksCacheRow } from "@/lib/tracks-cache";

const catalog: TracksCacheRow[] = [];
// Hoisted above the imports: the route sees an empty Supabase (no bridge cache) and this catalog.
vi.mock("@/lib/supabase", () => ({ createSupabaseServerClient: () => null }));
vi.mock("@/lib/tracks-cache", () => ({ getCachedTracksWithBpmAndKey: vi.fn(async () => catalog) }));

const row = (spotify_id: string, camelot_label: string, genres: string[]): TracksCacheRow =>
  ({ spotify_id, title: spotify_id, artist: `Artist ${spotify_id}`, bpm: 117, camelot_label, genres }) as TracksCacheRow;
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/recommendations/bridge", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  catalog.length = 0;
  vi.restoreAllMocks();
});

describe("POST /api/recommendations/bridge", () => {
  it("bridges through the cached tracks that share the pair's style", async () => {
    // From the cache builder's panel: an amapiano pair bridged through the first house track cached.
    catalog.push(row("water", "2A", ["amapiano"]), row("end", "4A", ["amapiano"]), row("house-first", "3A", ["deep house"]), row("amapiano", "3A", ["amapiano"]));
    const res = await post({ track1: { spotify_id: "water", camelot: "2A", bpm: 117 }, track2: { spotify_id: "end", camelot: "4A", bpm: 117 } });
    const data = await res.json();
    expect(data).toMatchObject({ complete: true, intermediateCount: 1 });
    expect(data.path.map((step: { spotify_id: string }) => step.spotify_id)).toEqual(["water", "amapiano", "end"]);
  });
});
