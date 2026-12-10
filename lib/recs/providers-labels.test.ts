import { afterEach, describe, expect, it, vi } from "vitest";
import { liveProviders } from "@/lib/recs/providers";
import { spotifyGet } from "@/lib/recs/spotify";

vi.mock("@/lib/recs/spotify", async (load) => ({ ...(await load<typeof import("@/lib/recs/spotify")>()), spotifyGet: vi.fn() }));

const track = (id: string, name: string, artist: string) => ({
  id,
  name,
  artists: [{ id: `${id}-artist`, name: artist }],
  album: { name },
  duration_ms: 1,
});
const searchReturns = (...items: ReturnType<typeof track>[]) =>
  vi.mocked(spotifyGet).mockResolvedValue({ ok: true, data: { tracks: { items } } } as never);

afterEach(() => vi.resetAllMocks());

describe("the label & remixer graph's Spotify searches", () => {
  it("ask for at most 10 tracks, the Personal-tier limit", async () => {
    searchReturns();
    await liveProviders.labelTracks("Fixture Records");
    await liveProviders.remixesBy("Hot Since 82");
    for (const [, params] of vi.mocked(spotifyGet).mock.calls) expect(params).toMatchObject({ type: "track", limit: "10" });
  });

  it("keep remixes credited in brackets or after a dash, and nothing else", async () => {
    searchReturns(
      track("a", "Witch Doctor (Hot Since 82 Remix)", "Cartoons"),
      track("b", "Witch Doctor - Hot Since 82 Remix", "Cartoons"),
      track("c", "Buggin' [Hot Since 82 Remix Edit]", "Mara Vey"),
      track("d", "Hot Since 82 Live at Printworks", "Hot Since 82"),
      track("e", "Witch Doctor (Other Act Remix)", "Cartoons")
    );
    expect((await liveProviders.remixesBy("Hot Since 82")).map((t) => t.id)).toEqual(["a", "b", "c"]);
  });
});
