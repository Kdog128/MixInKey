import { describe, expect, it } from "vitest";
import { candidateKey, dedupeCandidates, parseCandidates, type Candidate } from "@/lib/dig/candidates";

const item = (extra: Record<string, unknown> = {}) => ({
  artist: "Amani Sol",
  title: "Umoya",
  why_it_fits: "Warm afro house for golden hour",
  wildcard: false,
  ...extra,
});

describe("parseCandidates", () => {
  it("reads the structured answer into candidates with a web reading", () => {
    const { candidates, notes } = parseCandidates(
      {
        tracks: [
          item({
            mix: "Extended Mix",
            label: "Sol Records",
            year: 2022,
            bpm: 122,
            key: "A minor",
            genre: "Afro House",
            energy: 6.4,
            sources: [{ label: "Beatport", url: "https://www.beatport.com/track/umoya/1" }],
          }),
        ],
        notes: "Afro house is deep this year.",
      },
      "underground"
    );
    expect(notes).toBe("Afro house is deep this year.");
    expect(candidates).toEqual([
      {
        artist: "Amani Sol",
        title: "Umoya",
        mix: "Extended Mix",
        label: "Sol Records",
        year: 2022,
        genre: "Afro House",
        energy: 6,
        why: "Warm afro house for golden hour",
        wildcard: false,
        sources: [{ label: "Beatport", url: "https://www.beatport.com/track/umoya/1" }],
        readings: [{ angle: "underground", label: "Beatport", bpm: 122, camelot: "8A" }],
        angles: ["underground"],
      },
    ]);
  });

  it("splits versions out of titles, drops bad items and bad fields, tolerates nulls", () => {
    const { candidates } = parseCandidates(
      {
        tracks: [
          item({ title: "Heads Will Roll (A-Trak Remix)", artist: "Yeah Yeah Yeahs", bpm: 999, key: "H minor", sources: [{ label: "x", url: "javascript:alert(1)" }] }),
          item({ title: "Body Language - Club Mix", mix: null, year: null }),
          { artist: "", title: "No artist" },
          "not an object",
          item({ wildcard: true, bpm: 62, key: "8A" }),
        ],
      },
      "edits"
    );
    expect(candidates.map((c) => [c.title, c.mix])).toEqual([
      ["Heads Will Roll", "A-Trak Remix"],
      ["Body Language", "Club Mix"],
      ["Umoya", null],
    ]);
    expect(candidates[0]).toMatchObject({ readings: [], sources: [] });
    expect(candidates[2]).toMatchObject({ wildcard: true, readings: [{ label: "Web research", bpm: 62, camelot: "8A" }] });
  });

  it("keeps a SoundCloud or Hypeddit page when trimming sources to four, upgraded to https", () => {
    const page = (label: string, n: number) => ({ label, url: `https://www.${label.toLowerCase()}.com/track/${n}` });
    const { candidates } = parseCandidates(
      {
        tracks: [
          item({
            sources: [
              page("Beatport", 1),
              page("Traxsource", 2),
              page("Discogs", 3),
              page("Juno", 4),
              { label: "SoundCloud", url: "http://soundcloud.com/amani-sol/umoya#t=0:30" },
              { label: "Hypeddit", url: "https://hypeddit.com.evil.io/amanisol/umoya" },
            ],
          }),
        ],
      },
      "underground"
    );
    expect(candidates[0].sources).toEqual([page("Beatport", 1), page("Traxsource", 2), page("Discogs", 3), { label: "SoundCloud", url: "https://soundcloud.com/amani-sol/umoya" }]);
  });

  it("throws when the answer isn't a track list", () => {
    expect(() => parseCandidates({ songs: [] }, "era")).toThrow();
    expect(() => parseCandidates("nope", "era")).toThrow();
  });
});

describe("dedupe", () => {
  const c = (artist: string, title: string, mix: string | null, extra: Partial<Candidate> = {}): Candidate => ({
    artist,
    title,
    mix,
    label: null,
    year: null,
    genre: null,
    energy: null,
    why: "",
    wildcard: false,
    sources: [],
    readings: [],
    angles: ["edits"],
    ...extra,
  });

  it("folds accents, case, feat. credits and generic versions", () => {
    expect(candidateKey(c("Beyoncé", "Halo (feat. X)", "Extended Mix"))).toBe(candidateKey(c("BEYONCE", "Halo", null)));
    expect(candidateKey(c("Odessa Kline, Guest", "Hold the Light", "Radio Edit"))).toBe(candidateKey(c("Odessa Kline", "Hold the Light", "Original Mix")));
    expect(candidateKey(c("Yeah Yeah Yeahs", "Heads Will Roll", "A-Trak Remix"))).not.toBe(candidateKey(c("Yeah Yeah Yeahs", "Heads Will Roll", null)));
  });

  it("keeps different non-Latin tracks apart instead of merging them", () => {
    expect(candidateKey(c("サカナクション", "東京", null))).not.toBe(candidateKey(c("サカナクション", "大阪", null)));
    expect(dedupeCandidates([[c("Кино", "Звезда", null), c("Кино", "Кукушка", null)]])).toHaveLength(2);
  });

  it("takes the lists round-robin and merges duplicates into the first", () => {
    const edits = [
      c("A", "One", null, { sources: [{ label: "Beatport", url: "https://b/1" }], readings: [{ angle: "edits", label: "Beatport", bpm: 124, camelot: "8A" }] }),
      c("B", "Two", null),
    ];
    const underground = [
      c("C", "Three", null, { angles: ["underground"] }),
      c("a", "one", "Extended Mix", {
        angles: ["underground"],
        wildcard: true,
        year: 2020,
        sources: [{ label: "Beatport", url: "https://b/1" }, { label: "Juno", url: "https://j/1" }],
        readings: [{ angle: "underground", label: "Juno", bpm: 124, camelot: "8A" }],
      }),
    ];
    const merged = dedupeCandidates([edits, underground]);
    expect(merged.map((m) => m.title)).toEqual(["One", "Three", "Two"]);
    expect(merged[0]).toMatchObject({
      angles: ["edits", "underground"],
      wildcard: true,
      year: 2020,
      mix: "Extended Mix",
      sources: [{ label: "Beatport", url: "https://b/1" }, { label: "Juno", url: "https://j/1" }],
    });
    expect(merged[0].readings).toHaveLength(2);
    expect(dedupeCandidates([])).toEqual([]);
  });

  it("keeps link-out pages when merged sources pass six", () => {
    const pages = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => ({ label: `${prefix}${i}`, url: `https://${prefix}.example/${i}` }));
    const merged = dedupeCandidates([
      [c("A", "One", null, { sources: pages("a", 4) })],
      [c("A", "One", null, { sources: [...pages("b", 3), { label: "Hypeddit", url: "https://hypeddit.com/a/one" }] })],
    ]);
    expect(merged[0].sources).toHaveLength(6);
    expect(merged[0].sources.at(-1)).toEqual({ label: "Hypeddit", url: "https://hypeddit.com/a/one" });
  });
});
