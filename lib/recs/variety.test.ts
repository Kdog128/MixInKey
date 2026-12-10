import { describe, expect, it } from "vitest";
import { varied } from "@/lib/recs/variety";

const pick = (name: string, artist: string, source: string, type = "perfect") => ({ name, artist, source, reason: `${name} reason`, compatibility: { type } });

describe("varied", () => {
  it("keeps one track per artist, counting every credited artist", () => {
    const shown = varied([pick("A", "Kilo Harbor", "sets"), pick("B", "Kilo Harbor", "sets"), pick("C", "Mara Vey, Kilo Harbor", "sets"), pick("D", "Duskline", "sets")], 2);
    expect(shown.map((p) => p.name)).toEqual(["A", "D"]);
  });

  it("makes the third pick a wildcard from a source the first two don't use", () => {
    const shown = varied(
      [pick("A", "a", "sets"), pick("B", "b", "sets"), pick("C", "c", "sets"), pick("D", "d", "playlists")],
      3
    );
    expect(shown.map((p) => [p.name, p.wildcard ?? false])).toEqual([
      ["A", false],
      ["B", false],
      ["D", true],
    ]);
    expect(shown[2].reason).toBe("Wildcard · D reason");
  });

  it("falls back to a different key move, and labels nothing when there's nothing new", () => {
    const drop = varied([pick("A", "a", "sets"), pick("B", "b", "sets"), pick("C", "c", "sets"), pick("D", "d", "sets", "energy_drop")], 3);
    expect(drop[2]).toMatchObject({ name: "D", wildcard: true });
    const same = varied([pick("A", "a", "sets"), pick("B", "b", "sets"), pick("C", "c", "sets")], 3);
    expect(same.map((p) => p.wildcard ?? false)).toEqual([false, false, false]);
  });

  it("returns fewer picks rather than repeat an artist", () => {
    expect(varied([pick("A", "a", "sets"), pick("B", "a", "sets")], 3)).toHaveLength(1);
  });
});
