import { describe, expect, it } from "vitest";
import { DJ_SETS } from "@/lib/recs/mock/fixtures";
import {
  extractTracklist,
  isTracklistHost,
  parseTracklistLine,
  parseTracklistText,
  rankSetCooccurrence,
  sameSong,
  setReason,
  songKeys,
  type DjSet,
  type SetTrack,
} from "@/lib/recs/sets";

const SEED = { title: "DON’T BELIEVE IT", artist: "John Summit, Absolutely" };
const NOW = Date.parse("2026-12-09");

describe("songKeys / sameSong", () => {
  it("matches across tracklist spellings of the same song", () => {
    expect(sameSong(SEED, { title: "Don't Believe It (Extended Mix)", artist: "John Summit & Absolutely" })).toBe(true);
    expect(sameSong(SEED, { title: "DON'T BELIEVE IT", artist: "Absolutely" })).toBe(true);
    expect(sameSong(SEED, { title: "Believe", artist: "John Summit" })).toBe(false);
  });

  it("splits mashup lines so either song matches", () => {
    expect(songKeys("Witch Doctor / U Won't C Me", "Nic Fanciulli")).toEqual([
      "witch doctor::nic fanciulli",
      "u won't c me::nic fanciulli",
    ]);
  });
});

describe("rankSetCooccurrence", () => {
  it("ranks played-right-after highest and names the strongest set", () => {
    const [top, ...rest] = rankSetCooccurrence(DJ_SETS, [SEED], NOW);
    expect(top).toMatchObject({ title: "Static Bloom", after: 3 });
    expect(top.sets[0].title).toBe("Defected Ibiza 2026");
    expect(setReason(top)).toBe("Played right after it in 3 sets, including Defected Ibiza 2026");
    expect(rest.every((n) => n.score <= top.score)).toBe(true);
  });

  it("weights recent, notable sets above old, obscure ones", () => {
    const make = (url: string, date: string, notability: number): DjSet => ({
      url,
      title: url,
      dj: null,
      date,
      notability,
      origin: "research",
      tracks: [SEED, { title: url === "a" ? "Fresh" : "Stale", artist: "Xan" }],
    });
    const ranked = rankSetCooccurrence([make("a", "2026-11-01", 1), make("b", "2021-01-01", 0.3)], [SEED], NOW);
    expect(ranked.map((n) => n.title)).toEqual(["Fresh", "Stale"]);
    expect(ranked[0].score / ranked[1].score).toBeGreaterThan(3);
  });

  it("counts a set once per track and ignores IDs", () => {
    const set: DjSet = {
      url: "s",
      title: "s",
      dj: null,
      date: null,
      notability: 0.5,
      origin: "pasted",
      tracks: [SEED, { title: "Repeat", artist: "Y" }, { title: "ID", artist: "ID" }, { title: "Repeat", artist: "Y" }],
    };
    const ranked = rankSetCooccurrence([set, set], [SEED], NOW);
    expect(ranked.map((n) => [n.title, n.after, n.sets.length])).toEqual([["Repeat", 1, 1]]);
  });

  it("doesn't count the track after an unknown ID as played right after the seed", () => {
    const set: DjSet = {
      url: "s",
      title: "s",
      dj: null,
      date: null,
      notability: 0.5,
      origin: "pasted",
      tracks: parseTracklistText(`John Summit - DON'T BELIEVE IT\nID - ID\nKilo Harbor - Static Bloom`),
    };
    const [static_] = rankSetCooccurrence([set], [SEED], NOW);
    expect(static_).toMatchObject({ title: "Static Bloom", after: 0, before: 0 });
  });

  it("counts one collaboration credited in two artist orders as one neighbour", () => {
    const set = (url: string, artist: string): DjSet => ({
      url,
      title: url,
      dj: null,
      date: null,
      notability: 0.5,
      origin: "pasted",
      tracks: [SEED, { title: "Fever Logic", artist }],
    });
    const ranked = rankSetCooccurrence([set("a", "Mara Vey & Duskline"), set("b", "Duskline & Mara Vey")], [SEED], NOW);
    expect(ranked.map((n) => [n.title, n.after])).toEqual([["Fever Logic", 2]]);
  });

  it("merges neighbours a joint credit connects: A, then B, then A & B is one song in three sets", () => {
    const set = (url: string, artist: string): DjSet => ({
      url,
      title: url,
      dj: null,
      date: null,
      notability: 0.5,
      origin: "pasted",
      tracks: [SEED, { title: "Fever Logic", artist }],
    });
    const ranked = rankSetCooccurrence([set("a", "Mara Vey"), set("b", "Duskline"), set("c", "Mara Vey & Duskline")], [SEED], NOW);
    expect(ranked.map((n) => [n.title, n.after, n.sets.length])).toEqual([["Fever Logic", 3, 3]]);
    expect(ranked[0].score).toBeCloseTo(3 * rankSetCooccurrence([set("a", "Mara Vey")], [SEED], NOW)[0].score, 6);
  });

  it("keeps both adjacencies of a track between two seeds when merging its credits", () => {
    const other = { title: "Late Checkout", artist: "Kilo Harbor" };
    const set = (url: string, tracks: SetTrack[]): DjSet => ({ url, title: url, dj: null, date: null, notability: 0.5, origin: "pasted", tracks });
    const ranked = rankSetCooccurrence(
      [
        // Fever Logic, credited to Mara Vey, sits right after one seed and right before the other.
        set("a", [SEED, { title: "Fever Logic", artist: "Mara Vey" }, other]),
        set("b", [SEED, { title: "Fever Logic", artist: "Duskline" }]),
        set("c", [SEED, { title: "Fever Logic", artist: "Mara Vey & Duskline" }]),
      ],
      [SEED, other],
      NOW
    );
    expect(ranked.find((n) => n.title === "Fever Logic")).toMatchObject({ after: 3, before: 1 });
  });

  it("names a set where the relation actually happened", () => {
    const base = { title: "T", artist: "A", score: 1, strength: 0.3, after: 0, before: 1 };
    const sets = [
      { title: "Big Festival", url: "a", dj: null, date: null, relation: "same" as const },
      { title: "Club Night", url: "b", dj: null, date: null, relation: "before" as const },
    ];
    expect(setReason({ ...base, sets })).toBe("Played right before it in Club Night");
  });

  it("phrases before / same-set reasons", () => {
    const base = { title: "T", artist: "A", score: 1, strength: 0.3, after: 0, before: 0 };
    const set = { title: "Boiler Room", url: "u", dj: null, date: null, relation: "before" as const };
    expect(setReason({ ...base, before: 2, sets: [set, set] })).toBe("Played right before it in 2 sets, including Boiler Room");
    expect(setReason({ ...base, sets: [{ ...set, relation: "same" }] })).toBe("Played in the same set, Boiler Room");
  });
});

describe("parsing tracklists", () => {
  it.each([
    ["01. John Summit & Absolutely - DON'T BELIEVE IT [EXPERTS ONLY]", { artist: "John Summit & Absolutely", title: "DON'T BELIEVE IT" }],
    ["[12:34] Kilo Harbor – Static Bloom (Extended Mix)", { artist: "Kilo Harbor", title: "Static Bloom (Extended Mix)" }],
    ["1:02:03 Duskline - Hold The Floor", { artist: "Duskline", title: "Hold The Floor" }],
    ["w/ Mara Vey - Fever Logic", { artist: "Mara Vey", title: "Fever Logic" }],
    ["12) Oto Ferro — Pressure Point", { artist: "Oto Ferro", title: "Pressure Point" }],
  ])("%s", (line, track) => {
    expect(parseTracklistLine(line)).toEqual(track);
  });

  it("keeps ID rows as placeholders, and skips headers and chatter", () => {
    expect(parseTracklistLine("ID - ID")).toEqual({ artist: "ID", title: "ID" });
    expect(parseTracklistLine("Tracklist:")).toBeNull();
    expect(parseTracklistLine("Follow me on Instagram")).toBeNull();
  });

  it("parses a pasted description", () => {
    const text = "Live from Ibiza!\n\nTracklist:\n00:00 A - One\n03:10 ID - ID\n06:20 B - Two\n";
    expect(parseTracklistText(text)).toEqual([
      { artist: "A", title: "One" },
      { artist: "ID", title: "ID" },
      { artist: "B", title: "Two" },
    ]);
  });

  it("only fetches from known public tracklist hosts", () => {
    expect(isTracklistHost(new URL("https://www.1001tracklists.com/tracklist/x"))).toBe(true);
    expect(isTracklistHost(new URL("https://m.youtube.com/watch?v=1"))).toBe(true);
    expect(isTracklistHost(new URL("http://169.254.169.254/latest"))).toBe(false);
    expect(isTracklistHost(new URL("file:///etc/passwd"))).toBe(false);
  });
});

describe("extractTracklist", () => {
  it("reads 1001Tracklists track rows", () => {
    const html = `<meta property="og:title" content="Marta Spins @ Defected Ibiza 2026-10-04 | 1001Tracklists">
      <div class="tlpItem"><meta itemprop="name" content="Oto Ferro - Pressure Point"></div>
      <div class="tlpItem"><meta itemprop="name" content="John Summit &amp; Absolutely - DON&#39;T BELIEVE IT"></div>`;
    const set = extractTracklist(new URL("https://www.1001tracklists.com/tracklist/abc"), html);
    expect(set.title).toBe("Marta Spins @ Defected Ibiza 2026-10-04");
    expect(set.date).toBe("2026-10-04");
    expect(set.tracks).toEqual([
      { artist: "Oto Ferro", title: "Pressure Point" },
      { artist: "John Summit & Absolutely", title: "DON'T BELIEVE IT" },
    ]);
  });

  it("keeps an apostrophe inside a double-quoted 1001Tracklists row", () => {
    const html = `<meta property="og:title" content="Don't Stop Sessions">
      <meta itemprop="name" content="Oto Ferro - Don't Stop">
      <meta itemprop="name" content='Mara Vey - The "Big" One'>`;
    const set = extractTracklist(new URL("https://www.1001tracklists.com/tracklist/abc"), html);
    expect(set.title).toBe("Don't Stop Sessions");
    expect(set.tracks).toEqual([
      { artist: "Oto Ferro", title: "Don't Stop" },
      { artist: "Mara Vey", title: 'The "Big" One' },
    ]);
  });

  it("keeps a 1001Tracklists row whose title has a > in it", () => {
    const html = `<meta itemprop="name" content="Oto Ferro - Back > Forth">
      <meta itemprop="name" content="Mara Vey - Fever Logic">`;
    const set = extractTracklist(new URL("https://www.1001tracklists.com/tracklist/abc"), html);
    expect(set.tracks).toEqual([
      { artist: "Oto Ferro", title: "Back > Forth" },
      { artist: "Mara Vey", title: "Fever Logic" },
    ]);
  });

  it("reads a YouTube description", () => {
    const html = `<meta property="og:title" content="Boiler Room Set">"shortDescription":"Tracklist:\\n00:00 A - One\\n04:00 B - Two","publishDate":"2026-09-01"`;
    const set = extractTracklist(new URL("https://www.youtube.com/watch?v=x"), html);
    expect(set).toMatchObject({ title: "Boiler Room Set", date: "2026-09-01", tracks: [{ artist: "A", title: "One" }, { artist: "B", title: "Two" }] });
  });

  it("reads the longest SoundCloud description", () => {
    const html = `"description":"short","description":"1. A - One\\n2. B - Two\\n3. C - Three","display_date":"2026-08-15T00:00:00Z"`;
    const set = extractTracklist(new URL("https://soundcloud.com/dj/set"), html);
    expect(set.tracks).toHaveLength(3);
    expect(set.date).toBe("2026-08-15");
  });
});
