import { describe, expect, it } from "vitest";
import { EXAMPLE_ARTIST_POOL } from "@/lib/example-artist-placeholders";
import { EXAMPLE_TRACK_POOL, pickExampleTrack } from "@/lib/example-track-placeholders";
import { hybridArtistPool, hybridPlaceholderPool, PLACEHOLDER_POOL_SIZE } from "@/lib/placeholder-pool";

describe("hybridPlaceholderPool", () => {
  it("is the seed pool when the cache is empty", () => {
    expect(hybridPlaceholderPool([])).toEqual(EXAMPLE_TRACK_POOL.slice(0, PLACEHOLDER_POOL_SIZE));
  });

  it("alternates cached and seed tracks, cached first", () => {
    const pool = hybridPlaceholderPool([{ title: "Umoya", artist: "Amani Sol" }, { title: "Pager", artist: "Dex Carrow" }], EXAMPLE_TRACK_POOL, 5);
    expect(pool).toEqual([
      { title: "Umoya", artist: "Amani Sol" },
      EXAMPLE_TRACK_POOL[0],
      { title: "Pager", artist: "Dex Carrow" },
      EXAMPLE_TRACK_POOL[1],
      EXAMPLE_TRACK_POOL[2],
    ]);
  });

  it("drops version credits, extra artists, unreadable and duplicate rows", () => {
    const pool = hybridPlaceholderPool(
      [
        { title: "Umoya (Extended Mix)", artist: "Amani Sol, Zuri Nkosana" },
        { title: "umoya", artist: "AMANI SOL" },
        { title: "Night Bus - Radio Edit", artist: "Dex Carrow" },
        { title: null, artist: "Nobody" },
        { title: "A title far too long to read in a search box placeholder at all", artist: "X" },
        { title: "Summer", artist: "Calvin Harris" },
      ],
      [{ title: "Summer", artist: "Calvin Harris" }],
      10
    );
    expect(pool).toEqual([
      { title: "Umoya", artist: "Amani Sol" },
      { title: "Summer", artist: "Calvin Harris" },
      { title: "Night Bus", artist: "Dex Carrow" },
    ]);
  });

  it("keeps the seed as a fallback when the cache is large", () => {
    const cached = Array.from({ length: 200 }, (_, i) => ({ title: `Cached ${i}`, artist: `Artist ${i}` }));
    const pool = hybridPlaceholderPool(cached);
    expect(pool).toHaveLength(PLACEHOLDER_POOL_SIZE);
    expect(pool.filter((t) => EXAMPLE_TRACK_POOL.includes(t))).toHaveLength(PLACEHOLDER_POOL_SIZE / 2);
  });

  it("feeds pickExampleTrack, which never repeats the current one", () => {
    const pool = hybridPlaceholderPool([{ title: "Umoya", artist: "Amani Sol" }], [{ title: "Summer", artist: "Calvin Harris" }]);
    for (let i = 0; i < 20; i++) expect(pickExampleTrack(pool[0], pool)).toEqual(pool[1]);
    expect(EXAMPLE_TRACK_POOL).toContain(pickExampleTrack(undefined, []));
  });
});

describe("hybridArtistPool", () => {
  it("mixes cached artists with the seed artists, without duplicates", () => {
    const pool = hybridArtistPool([{ artist: "Amani Sol, Zuri" }, { artist: "calvin harris" }, { artist: null }], EXAMPLE_ARTIST_POOL, 4);
    expect(pool).toEqual(["Amani Sol", "Calvin Harris", "Zedd", "Skrillex"]);
  });
});
