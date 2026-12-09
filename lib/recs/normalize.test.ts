import { describe, expect, it } from "vitest";
import {
  cleanTitle,
  foldText,
  primaryArtist,
  splitArtists,
  straightenQuotes,
  titleVariants,
  trackKey,
} from "@/lib/recs/normalize";
import { TRACK_1, TRACK_2 } from "@/lib/recs/mock/fixtures";

describe("straightenQuotes", () => {
  it("replaces curly quotes and apostrophes", () => {
    expect(straightenQuotes("DON’T “BELIEVE” IT")).toBe(`DON'T "BELIEVE" IT`);
  });
});

describe("cleanTitle", () => {
  it.each([
    ["Song - Mixed", "Song"],
    ["Song - Original Mix", "Song"],
    ["Song (Extended Mix)", "Song"],
    ["Song (Radio Edit)", "Song"],
    ["Song [Extended Mix] - Mixed", "Song"],
    ["Song (feat. Someone)", "Song"],
    ["Song feat. Someone", "Song"],
    ["Song ft. Someone - Radio Edit", "Song"],
    ["Song - 2012 Remaster", "Song"],
    ["U Won’t C Me (Accapella)", "U Won't C Me"],
  ])("%s → %s", (raw, clean) => {
    expect(cleanTitle(raw)).toBe(clean);
  });

  it("keeps remix credits unless asked to drop them", () => {
    expect(cleanTitle("Witch Doctor (Hot Since 82 Remix)")).toBe("Witch Doctor (Hot Since 82 Remix)");
    expect(cleanTitle("Witch Doctor (Hot Since 82 Remix)", { dropRemix: true })).toBe("Witch Doctor");
    expect(cleanTitle("Witch Doctor - Hot Since 82 Remix", { dropRemix: true })).toBe("Witch Doctor");
  });

  it("never returns an empty title", () => {
    expect(cleanTitle("(Extended Mix)")).toBe("(Extended Mix)");
  });

  it("cleans the production pair", () => {
    expect(cleanTitle(TRACK_2.name)).toBe("DON'T BELIEVE IT");
    expect(cleanTitle(TRACK_1.name)).toBe("Witch Doctor (Hot Since 82 Remix) / U Won't C Me");
  });
});

describe("titleVariants", () => {
  it("tries the credited title, then the original song", () => {
    expect(titleVariants("Witch Doctor (Hot Since 82 Remix) - Mixed")).toEqual([
      "Witch Doctor (Hot Since 82 Remix)",
      "Witch Doctor",
    ]);
    expect(titleVariants("DON’T BELIEVE IT")).toEqual(["DON'T BELIEVE IT"]);
  });
});

describe("artists", () => {
  it("splits Spotify credits and featured artists", () => {
    expect(splitArtists(TRACK_1.artists.join(", "))).toEqual(TRACK_1.artists);
    expect(splitArtists("A feat. B")).toEqual(["A", "B"]);
    expect(primaryArtist("John Summit, Absolutely")).toBe("John Summit");
  });

  it("keeps ampersands inside one artist name", () => {
    expect(primaryArtist("Above & Beyond")).toBe("Above & Beyond");
  });
});

describe("trackKey / foldText", () => {
  it("ignores case, quotes, accents and versions", () => {
    expect(trackKey("DON’T BELIEVE IT", "John Summit, Absolutely")).toBe(
      trackKey("Don't Believe It (Extended Mix)", "john summit")
    );
    expect(foldText("Beyoncé")).toBe("beyonce");
  });
});
