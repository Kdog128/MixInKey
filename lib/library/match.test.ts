import { describe, expect, it } from "vitest";
import { isOwned, matchLibrary, type MatchTarget } from "@/lib/library/match";
import type { LibraryFile } from "@/lib/library/scan";

const file = (title: string, artist: string, extra: Partial<LibraryFile> = {}): LibraryFile => ({
  path: `${artist} - ${title}.mp3`,
  size: 1000,
  lastModified: 0,
  title,
  artist,
  mix: null,
  album: null,
  bpm: null,
  key: null,
  camelot: null,
  source: "tags",
  ...extra,
});

const target = (title: string, artist: string, extra: Partial<MatchTarget> = {}): MatchTarget => ({ key: `${artist}|${title}`, title, artist, ...extra });

const matchOne = (t: MatchTarget, files: LibraryFile[]) => matchLibrary([t], files).get(t.key) ?? null;

describe("matchLibrary versions", () => {
  it.each([
    ["Umoya", "Umoya", "exact"],
    ["Umoya", "Umoya (Original Mix)", "equivalent"],
    ["Umoya (Extended Mix)", "Umoya (Extended Mix)", "exact"],
    ["Umoya - Extended Mix", "Umoya [Extended Mix]", "exact"],
    ["Umoya (Extended Mix)", "Umoya (Original Mix)", "equivalent"],
    ["Umoya (Club Mix)", "Umoya", "equivalent"],
    ["Umoya (Main Mix)", "Umoya (Extended)", "equivalent"],
    ["Umoya - 2011 Remaster", "Umoya", "equivalent"],
    ["Umoya (Black Coffee Remix)", "Umoya (Black Coffee Extended Remix)", "equivalent"],
    ["Umoya (Black Coffee Remix)", "Umoya (Remix by Black Coffee)", "equivalent"],
    ["Umoya (Black Coffee Remix)", "Umoya (Black Coffee Rmx)", "equivalent"],
    ["Umoya (Black Coffee Remix)", "Umoya (Extended Mix)", "different"],
    ["Umoya (Black Coffee Remix)", "Umoya (Shimza Remix)", "different"],
    // Remixers told apart only by an initial.
    ["Umoya (DJ A Remix)", "Umoya (DJ B Remix)", "different"],
    ["Umoya (DJ A Remix)", "Umoya (DJ A Extended Remix)", "equivalent"],
    ["Umoya (Black Coffee Remix)", "Umoya (Black Coffee Dub)", "different"],
    ["Umoya (Radio Edit)", "Umoya", "different"],
    ["Umoya (Dub)", "Umoya (Dub Mix)", "equivalent"],
    ["Umoya (VIP)", "Umoya (VIP Mix)", "equivalent"],
    ["Umoya (Remix)", "Umoya", "different"],
    ["Umoya (Remix)", "Umoya (Extended Remix)", "equivalent"],
  ])("%s vs %s → %s", (targetTitle, fileTitle, version) => {
    expect(matchOne(target(targetTitle, "Amani Sol"), [file(fileTitle, "Amani Sol")])?.version).toBe(version);
  });

  it("reads a target's or file's separate mix field", () => {
    expect(matchOne(target("Umoya", "Amani Sol", { mix: "Extended Mix" }), [file("Umoya", "Amani Sol", { mix: "Extended Mix" })])?.version).toBe("exact");
    expect(matchOne(target("Umoya", "Amani Sol", { mix: "Black Coffee Remix" }), [file("Umoya", "Amani Sol", { mix: "Original Mix" })])?.version).toBe("different");
  });
});

describe("matchLibrary titles and artists", () => {
  it.each([
    ["feat. in the title vs the artist line", target("Umoya (feat. Zola)", "Amani Sol"), file("Umoya", "Amani Sol feat. Zola")],
    ["a featured artist is an artist", target("Umoya", "Zola"), file("Umoya ft. Zola", "Amani Sol")],
    ["& vs and, order", target("Night Bus", "Dex Carrow & Kayla Strand"), file("Night Bus", "Kayla Strand and Dex Carrow")],
    ["x and vs lists", target("Night Bus", "Dex Carrow x Kayla Strand"), file("Night Bus", "Kayla Strand vs. Someone")],
    ["accents", target("Cafe del Mar", "Olafur Arnalds"), file("Café del Mar", "Ólafur Arnalds")],
    ["& in titles", target("Salt & Pepper", "Shy Margate"), file("Salt and Pepper", "Shy Margate")],
    ["a leading The", target("The Bells", "Jeff Mills"), file("Bells", "Jeff Mills")],
    ["no artist on the file", target("Umoya", "Amani Sol"), file("Umoya", "", { source: "filename" })],
    ["Various Artists", target("Umoya", "Amani Sol"), file("Umoya", "Various Artists")],
    ["non-Latin titles", target("東京", "坂本龍一"), file("東京", "坂本龍一")],
  ])("matches: %s", (_, t, f) => expect(matchOne(t, [f])?.version).toBe("exact"));

  it("keeps mixed-script titles apart: 東京 Love is not 大阪 Love", () => {
    expect(matchOne(target("東京 Love", "Neon Tokyo"), [file("大阪 Love", "Neon Tokyo")])).toBeNull();
    expect(matchOne(target("東京 Love", "Neon Tokyo"), [file("東京 Love", "Neon Tokyo")])).not.toBeNull();
  });

  it("treats trailing words of a longer (≥ 2-word) title as its version", () => {
    expect(matchOne(target("Move Your Body", "Marshall Jefferson"), [file("Move Your Body Extended Mix", "Marshall Jefferson")])?.version).toBe("equivalent");
    expect(matchOne(target("Strings of Life", "Rhythim Is Rhythim"), [file("Strings of Life Detroit Mix", "Rhythim Is Rhythim")])?.version).toBe("different");
    expect(matchOne(target("Night Bus Home", "Dex Carrow"), [file("Night Bus", "Dex Carrow")])?.version).toBe("different");
  });

  it.each([
    ["a one-word title plus words", target("Overtime", "Shy Margate"), file("Overtime Remix", "Shy Margate")],
    ["another artist's track", target("Overtime", "Shy Margate"), file("Overtime Remix", "Someone Else")],
    ["the same title by someone else", target("Umoya", "Amani Sol"), file("Umoya", "Black Coffee")],
    ["DJ is not a shared artist", target("Pick Up", "DJ Koze"), file("Pick Up", "DJ Snake")],
    ["different non-Latin titles", target("東京", "坂本龍一"), file("大阪", "坂本龍一")],
    ["a different title", target("Umoya", "Amani Sol"), file("Ubuntu", "Amani Sol")],
  ])("doesn't match: %s", (_, t, f) => expect(matchOne(t, [f])).toBeNull());

  it("surfaces another artist's remix of the track as a different version", () => {
    expect(matchOne(target("Overtime", "Shy Margate"), [file("Overtime (Someone Else Remix)", "Shy Margate, Someone Else")])?.version).toBe("different");
  });
});

describe("matchLibrary best file", () => {
  it("prefers exact, then equivalent, then different", () => {
    const files = [file("Umoya (Dub)", "Amani Sol"), file("Umoya (Original Mix)", "Amani Sol"), file("Umoya", "Amani Sol")];
    expect(matchOne(target("Umoya", "Amani Sol"), files)?.file).toBe(files[2]);
    expect(matchOne(target("Umoya", "Amani Sol"), files.slice(0, 2))?.file).toBe(files[1]);
  });

  it("prefers titles from tags, then BPM agreement (half/double too), then library order", () => {
    const fromName = file("Umoya", "Amani Sol", { source: "filename", bpm: 122 });
    const at128 = file("Umoya", "Amani Sol", { bpm: 128 });
    const at122 = file("Umoya", "Amani Sol", { bpm: 122.4 });
    expect(matchOne(target("Umoya", "Amani Sol", { bpm: 122 }), [fromName, at128, at122])?.file).toBe(at122);
    expect(matchOne(target("Umoya", "Amani Sol", { bpm: 61 }), [fromName, at128, at122])?.file).toBe(at122);
    expect(matchOne(target("Umoya", "Amani Sol"), [fromName, at128, at122])?.file).toBe(at128);
  });

  it("keys every target, null when nothing matches; isOwned counts exact and equivalent", () => {
    const files = [file("Umoya (Original Mix)", "Amani Sol"), file("Night Bus (Dub)", "Dex Carrow")];
    const targets = [target("Umoya", "Amani Sol"), target("Night Bus", "Dex Carrow"), target("Ubuntu", "Amani Sol")];
    const result = matchLibrary(targets, files);
    expect([...result.keys()]).toEqual(targets.map((t) => t.key));
    expect(targets.map((t) => result.get(t.key)?.version ?? null)).toEqual(["equivalent", "different", null]);
    expect(targets.map((t) => isOwned(result.get(t.key)))).toEqual([true, false, false]);
  });

  it("matches 100 targets against 10 000 files quickly", () => {
    const words = ["night", "bus", "love", "deep", "sun", "moon", "fire", "water", "city", "dream", "soul", "body", "rhythm", "light", "dark"];
    const files = Array.from({ length: 10_000 }, (_, i) =>
      file(`${words[i % 15]} ${words[(i * 7) % 15]} ${words[(i * 11) % 15]} ${i}`, `Artist ${i % 500}`, { mix: i % 3 ? "Extended Mix" : null }),
    );
    const targets = Array.from({ length: 100 }, (_, i) => target(`${words[(i * 97) % 15]} ${words[(i * 97 * 7) % 15]} ${words[(i * 97 * 11) % 15]} ${i * 97}`, `Artist ${(i * 97) % 500}`));
    const started = performance.now();
    const result = matchLibrary(targets, files);
    const ms = performance.now() - started;
    console.log(`matchLibrary: 100 targets × 10 000 files in ${ms.toFixed(0)} ms`);
    expect([...result.values()].filter(isOwned)).toHaveLength(100);
    expect(ms).toBeLessThan(1000);
  });
});
