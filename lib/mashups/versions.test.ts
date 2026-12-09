import { describe, expect, it } from "vitest";
import { beatportSearch, sameSong, songTitle, versionKind } from "@/lib/mashups/versions";

describe("versionKind", () => {
  it.each([
    ["Concrete Bloom (Acapella)", "acapella"],
    ["U Won’t C Me (Accapella)", "acapella"],
    ["Song - A Cappella", "acapella"],
    ["Night Bus Theory (Vocal Mix)", "vocal_mix"],
    ["Warehouse Prayer (DJ Tool)", "tool"],
    ["Late Checkout [Tools]", "tool"],
    ["Concrete Bloom (Instrumental)", "instrumental"],
    ["Warehouse Prayer - Dub", "dub"],
    ["Hold the Light - Extended Mix", null],
    ["First Light (Dubplate Mix)", null],
    ["Tools of the Trade", null],
  ])("%s → %s", (title, kind) => {
    expect(versionKind(title)).toBe(kind);
  });
});

describe("songTitle / sameSong", () => {
  it("drops version credits, remix credits and quotes", () => {
    expect(songTitle("DON’T BELIEVE IT (Acapella)")).toBe(songTitle("DON'T BELIEVE IT"));
    expect(songTitle("Warehouse Prayer (DJ Tool)")).toBe("warehouse prayer");
    expect(songTitle("Witch Doctor (Hot Since 82 Remix)")).toBe("witch doctor");
  });

  it("needs the same song and a shared artist", () => {
    expect(sameSong({ title: "Concrete Bloom", artist: "Mara Vey" }, { title: "Concrete Bloom (Acapella)", artist: "Mara Vey, Duskline" })).toBe(true);
    expect(sameSong({ title: "Concrete Bloom", artist: "Mara Vey" }, { title: "Concrete Bloom (Acapella)", artist: "Somebody Else" })).toBe(false);
    expect(sameSong({ title: "Concrete Bloom", artist: "Mara Vey" }, { title: "Concrete Blooms", artist: "Mara Vey" })).toBe(false);
  });
});

describe("beatportSearch", () => {
  it("searches the song's acapella and vocal mix, or its tool and instrumental", () => {
    const track = { title: "Late Checkout (Extended Mix)", artist: "Kilo Harbor, Mara Vey" };
    expect(beatportSearch(track, "vocals")).toEqual([
      { kind: "acapella", url: "https://www.beatport.com/search/tracks?q=Kilo%20Harbor%20Late%20Checkout%20Acapella" },
      { kind: "vocal_mix", url: "https://www.beatport.com/search/tracks?q=Kilo%20Harbor%20Late%20Checkout%20Vocal%20mix" },
    ]);
    expect(beatportSearch(track, "instrumentals").map((l) => l.kind)).toEqual(["tool", "instrumental"]);
  });
});
