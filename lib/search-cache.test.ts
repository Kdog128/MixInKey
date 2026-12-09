import { describe, expect, it } from "vitest";
import { SearchMemory, matchesQuery, normalizeQuery } from "@/lib/search-cache";

const t = (name: string, artist: string, album = "") => ({ id: name, name, artist, album });
const tracks = [t("Low Tide Signals", "Marlowe Vance", "Glasshouse EP"), t("Lower Ground", "Odessa Rae"), t("Tidal", "Amani Sol")];

describe("normalizeQuery / matchesQuery", () => {
  it("ignores case, accents and spacing; every word must appear somewhere", () => {
    expect(normalizeQuery("  Café   DEL Mar ")).toBe("cafe del mar");
    expect(matchesQuery(tracks[0], "low marl")).toBe(true);
    expect(matchesQuery(tracks[0], "glass")).toBe(true);
    expect(matchesQuery(tracks[0], "low odessa")).toBe(false);
  });
});

describe("SearchMemory", () => {
  it("answers a repeated query exactly, whatever its case or spacing", () => {
    const memory = new SearchMemory();
    memory.remember("Low Tide", tracks);
    expect(memory.exact(" low  tide ")).toBe(tracks);
    expect(memory.exact("low")).toBeUndefined();
  });

  it("previews a longer query from the longest remembered prefix, narrowed", () => {
    const memory = new SearchMemory();
    memory.remember("lo", tracks);
    memory.remember("low", tracks.slice(0, 2));
    expect(memory.preview("low t")?.map((x) => x.name)).toEqual(["Low Tide Signals"]);
    expect(memory.preview("lower")?.map((x) => x.name)).toEqual(["Lower Ground"]);
    expect(memory.preview("low zzz")).toBeUndefined();
    expect(memory.preview("tid")).toBeUndefined();
  });

  it("forgets after 5 minutes", () => {
    let now = 0;
    const memory = new SearchMemory(() => now);
    memory.remember("low", tracks);
    now = 5 * 60_000;
    expect(memory.exact("low")).toBeUndefined();
    expect(memory.preview("low t")).toBeUndefined();
  });
});
