import { describe, expect, it } from "vitest";
import { libraryFile } from "@/lib/library/scan";
import { liftOwned, OWNED_LIFT } from "@/lib/recs/library";

const file = (path: string) => libraryFile(path, { size: 1, lastModified: 0 }, null);
const picks = [
  { spotify_id: "a", name: "Static Bloom (Extended Mix)", artist: "Kilo Harbor", score: 0.95 },
  { spotify_id: "b", name: "Late Checkout (Original Mix)", artist: "Kilo Harbor", score: 0.85 },
  { spotify_id: "c", name: "Hold The Floor (Extended Mix)", artist: "Duskline", score: 0.8 },
  { spotify_id: "d", name: "Concrete Bloom", artist: "Mara Vey", score: 0.78 },
];

describe("liftOwned", () => {
  it(`lifts owned picks by ${OWNED_LIFT} and marks them, keeping the best 3`, () => {
    const shown = liftOwned(picks, [file("Tech House/Mara Vey - Concrete Bloom.mp3")], 3);
    expect(shown.map((p) => [p.spotify_id, p.in_library ?? false])).toEqual([
      ["a", false],
      ["d", true],
      ["b", false],
    ]);
  });

  it("matches any main version, but not a different remix", () => {
    expect(liftOwned(picks, [file("Duskline - Hold The Floor (Original Mix).mp3")], 4).find((p) => p.spotify_id === "c")?.in_library).toBe(true);
    expect(liftOwned(picks, [file("Duskline - Hold The Floor (Dub Remix).mp3")], 4).some((p) => p.in_library)).toBe(false);
  });

  it("is the engine's order without a match", () => {
    expect(liftOwned(picks, [], 3).map((p) => p.spotify_id)).toEqual(["a", "b", "c"]);
  });
});
