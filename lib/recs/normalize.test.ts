import { describe, expect, it } from "vitest";
import {
  cleanTitle,
  displayTitle,
  foldText,
  isNonRelease,
  versionRank,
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
  it("drops a bracketed remix credit with a dash inside it whole", () => {
    expect(cleanTitle("Song (Artist - Club Remix)", { dropRemix: true })).toBe("Song");
    expect(trackKey("Static Bloom [Duskline - Club Remix]", "Kilo Harbor")).toBe(trackKey("Static Bloom", "Kilo Harbor"));
    expect(cleanTitle("Song (Artist - Club Remix)")).toBe("Song (Artist - Club Remix)");
  });

  it("drops a remix credit wherever the remix word sits in it", () => {
    // From the cache builder's panel: Padam Padam's own remix came back as a pick for Padam Padam.
    expect(trackKey("Padam Padam (ABSOLUTE. Padam All Weekend Remix Edit)", "Kylie Minogue, ABSOLUTE.")).toBe(trackKey("Padam Padam", "Kylie Minogue"));
    expect(trackKey("Static Bloom - Duskline Remix Edit", "Kilo Harbor")).toBe(trackKey("Static Bloom", "Kilo Harbor"));
    expect(trackKey("Static Bloom [Duskline Remix Extended]", "Kilo Harbor")).toBe(trackKey("Static Bloom", "Kilo Harbor"));
    // Kept when asked to, and words that only contain a remix word aren't credits.
    expect(cleanTitle("Padam Padam (ABSOLUTE. Padam All Weekend Remix Edit)")).toBe("Padam Padam (ABSOLUTE. Padam All Weekend Remix Edit)");
    expect(cleanTitle("Remixed Feelings (Live)", { dropRemix: true })).toBe("Remixed Feelings (Live)");
  });

  it("drops a dash-separated remix credit with a hyphen in the remixer's name", () => {
    expect(trackKey("Static Bloom - Kilo-Harbor Remix", "Mara Vey")).toBe(trackKey("Static Bloom", "Mara Vey"));
    expect(cleanTitle("Static Bloom - Kilo-Harbor Remix")).toBe("Static Bloom - Kilo-Harbor Remix");
  });

  it("ignores case, quotes, accents and versions", () => {
    expect(trackKey("DON’T BELIEVE IT", "John Summit, Absolutely")).toBe(
      trackKey("Don't Believe It (Extended Mix)", "john summit")
    );
    expect(foldText("Beyoncé")).toBe("beyonce");
  });
});

describe("releases vs uploads", () => {
  it.each([
    ["Reality (Armada Stream) [ANR039]", null],
    ["Track Name (ASOT 1200)", null],
    ["Track Name #1", null],
    ["Track Name **", null],
    ["Witch Doctor (Hot Since 82 Remix) / U Won't C Me - Mixed", null],
    ["Song (Mixed)", null],
    ["Song", "Defected In The House Ibiza 2026 (DJ Mix)"],
    ["Song", "A State Of Trance Episode 1200"],
  ])("%s / %s is not a release", (title, album) => {
    expect(isNonRelease(title, album)).toBe(true);
  });

  it.each(["Mixed Feelings", "Static Bloom (Extended Mix)", "Number One", "Song (Hot Since 82 Remix)"])("%s is a release", (title) => {
    expect(isNonRelease(title)).toBe(false);
  });

  it("ranks the original or extended mix first", () => {
    expect(["Song (Radio Edit)", "Song", "Song (Extended Mix)", "Song (Live)"].sort((a, b) => versionRank(a) - versionRank(b))).toEqual([
      "Song (Extended Mix)",
      "Song",
      "Song (Radio Edit)",
      "Song (Live)",
    ]);
  });

  it("cleans titles for display but keeps the mix name", () => {
    expect(displayTitle("PREMIERE: Static Bloom (Extended Mix) [FREE DL] [HSR012]")).toBe("Static Bloom (Extended Mix)");
    expect(displayTitle("Pressure Point (BBC Radio 1 Rip) **")).toBe("Pressure Point");
  });
});
