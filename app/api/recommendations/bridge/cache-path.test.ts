/**
 * The bridge route's path through MixInKey's cache (`lib/bridge-path.ts`), on
 * a catalog given here. The pair is at 90 BPM, which no fixture track mixes
 * with, so wherever the route asks the engine first, the cache path answers.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/recommendations/bridge/route";
import type { TracksCacheRow } from "@/lib/tracks-cache";

const catalog: TracksCacheRow[] = [];
// Hoisted above the imports: no Supabase (no bridge cache), this catalog, and no after() outside a request.
vi.mock("@/lib/supabase", () => ({ createSupabaseServerClient: () => null }));
vi.mock("@/lib/tracks-cache", () => ({ getCachedTracksWithBpmAndKey: vi.fn(async () => catalog) }));
vi.mock("next/server", async (load) => ({ ...(await load<typeof import("next/server")>()), after: () => {} }));

const BPM = 90;
const row = (spotify_id: string, camelot_label: string, genres: string[]): TracksCacheRow =>
  ({ spotify_id, title: spotify_id, artist: `Artist ${spotify_id}`, bpm: BPM, camelot_label, genres }) as TracksCacheRow;
const post = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/recommendations/bridge?bust=1", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.stubEnv("MOCK_APIS", "1");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  catalog.length = 0;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/recommendations/bridge: the cache path", () => {
  it("bridges through the cached tracks that share the pair's style", async () => {
    // From the cache builder's panel: an amapiano pair bridged through the first house track cached.
    catalog.push(row("water", "2A", ["amapiano"]), row("end", "4A", ["amapiano"]), row("house-first", "3A", ["deep house"]), row("amapiano", "3A", ["amapiano"]));
    const data = await (await post({ track1: { spotify_id: "water", camelot: "2A", bpm: BPM }, track2: { spotify_id: "end", camelot: "4A", bpm: BPM } })).json();
    expect(data).toMatchObject({ complete: true, intermediateCount: 1 });
    expect(data.path.map((step: { spotify_id: string }) => step.spotify_id)).toEqual(["water", "amapiano", "end"]);
  });
});
