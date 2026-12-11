import { describe, expect, it } from "vitest";
import { artistTokens, duplicateGroups, planMerge, RecordingIndex, rowScore, sameRecording } from "./dedupe";
import type { CacheRow } from "./schema";

const row = (spotify_id: string, title: string, artist: string, extra: Partial<CacheRow> = {}): CacheRow => ({
  spotify_id,
  title,
  artist,
  bpm: null,
  musical_key: null,
  camelot_label: null,
  source: null,
  popularity: null,
  genres: null,
  artwork_url: null,
  release_date: null,
  cached_at: null,
  lookup_attempted_at: null,
  essentia_attempted_at: null,
  ...extra,
});

/** The production case: the Spotify row with SoundNet BPM/key, and an iTunes fallback row without. */
const spotifyRow = row("5TbTOkgK8UAjtjIuIVPAjE", "DON'T BELIEVE IT", "John Summit, Absolutely", {
  bpm: 128,
  musical_key: "E Major",
  camelot_label: "4B",
  source: "soundnet",
  artwork_url: "https://i.scdn.co/image/abc",
});
const itunesRow = row("1790000001", "DON’T BELIEVE IT", "John Summit & Absolutely", {
  release_date: "2026-04-10",
  genres: ["tech house"],
});

describe("sameRecording", () => {
  it("matches across quote styles, credit formats and versions", () => {
    expect(sameRecording({ title: "DON’T BELIEVE IT", artist: "John Summit & Absolutely" }, { title: "DON'T BELIEVE IT", artist: "John Summit, Absolutely" })).toBe(true);
    expect(sameRecording({ title: "Where You Are - Extended Mix", artist: "John Summit, HAYLA" }, { title: "Where You Are (Radio Edit)", artist: "John Summit" })).toBe(true);
    expect(sameRecording({ title: "What A Life (feat. Stevie Appleton)", artist: "John Summit, Guz" }, { title: "What A Life", artist: "Guz" })).toBe(true);
  });

  it("keeps remixes, different songs and different artists apart", () => {
    expect(sameRecording({ title: "Shiver", artist: "John Summit" }, { title: "Shiver - Wilkinson Remix", artist: "John Summit" })).toBe(false);
    expect(sameRecording({ title: "Flowers", artist: "Sweet Female Attitude" }, { title: "Flowers", artist: "Miley Cyrus" })).toBe(false);
  });

  it("matches on a shared ISRC whatever the titles; different ISRCs don't keep versions of one song apart", () => {
    expect(sameRecording({ title: "A", artist: "X", isrc: "GBCPZ2221183" }, { title: "B", artist: "Y", isrc: "gbcpz2221183" })).toBe(true);
    expect(
      sameRecording(
        { title: "Losing It - Extended Mix", artist: "FISHER", isrc: "AUUM71800474" },
        { title: "Losing It (Radio Edit)", artist: "FISHER", isrc: "AUUM71800473" }
      )
    ).toBe(true);
  });

  it("tells a VIP/dub qualifier from the same word in the song's name", () => {
    expect(sameRecording({ title: "Dub Be Good To Me (VIP)", artist: "Beats International" }, { title: "Dub Be Good To Me", artist: "Beats International" })).toBe(false);
    expect(sameRecording({ title: "Dub Be Good To Me (Radio Edit)", artist: "Beats International" }, { title: "Dub Be Good To Me", artist: "Beats International" })).toBe(true);
  });

  it("keeps VIP and dub mixes apart from the original", () => {
    expect(sameRecording({ title: "Pictures In My Head - MJ Cole VIP Mix", artist: "MJ Cole" }, { title: "Pictures In My Head", artist: "MJ Cole" })).toBe(false);
    expect(sameRecording({ title: "Waiting For The Day - Dub", artist: "MJ Cole" }, { title: "Waiting For The Day", artist: "MJ Cole" })).toBe(false);
  });
});

describe("artistTokens", () => {
  it("splits every credit form", () => {
    expect([...artistTokens("Black Coffee, David Guetta feat. Delilah Montagu")]).toEqual(["black coffee", "david guetta", "delilah montagu"]);
    expect([...artistTokens("Shanks & Bigfoot")]).toEqual(["shanks", "bigfoot"]);
    expect([...artistTokens("Eliza Rose x Interplanetary Criminal")]).toEqual(["eliza rose", "interplanetary criminal"]);
  });
});

describe("RecordingIndex", () => {
  it("finds a known recording by ISRC or by title and a shared artist", () => {
    const index = new RecordingIndex<string>();
    index.add({ title: "Where You Are", artist: "John Summit, HAYLA", isrc: "USUG12301338" }, "a");
    expect(index.find({ title: "Totally different", artist: "?", isrc: "usug12301338" })).toBe("a");
    expect(index.find({ title: "Where You Are - Extended Mix", artist: "HAYLA" })).toBe("a");
    expect(index.find({ title: "Where You Are", artist: "Someone Else" })).toBeUndefined();
  });
});

describe("duplicateGroups and planMerge", () => {
  it("merges the DON'T BELIEVE IT pair into the Spotify row with BPM/key, filling its gaps", () => {
    const groups = duplicateGroups([spotifyRow, itunesRow, row("x", "Shiver", "John Summit")]);
    expect(groups).toHaveLength(1);
    const plan = planMerge(groups[0]);
    expect(plan.keep).toBe("5TbTOkgK8UAjtjIuIVPAjE");
    expect(plan.duplicates).toEqual(["1790000001"]);
    expect(plan.patch).toEqual({ release_date: "2026-04-10", genres: ["tech house"] });
  });

  it("takes version facts (ISRC, length, Deezer id) only from the same version, song facts from any", () => {
    const extended = row("0aL5jEWqfIwNDB3tdzyzH4", "Cola - Extended Mix", "CamelPhat", { bpm: 122, camelot_label: "2B" });
    const radio = row("1aL5jEWqfIwNDB3tdzyzH4", "Cola (Radio Edit)", "CamelPhat", { isrc: "GBCPZ1700001", duration_ms: 180_000, deezer_id: "1", release_date: "2017-06-23" });
    expect(planMerge([radio, extended]).patch).toEqual({ release_date: "2017-06-23" });
    const sameVersion = row("1790000003", "Cola – Extended Mix", "CamelPhat", { isrc: "GBCPZ1700002", duration_ms: 400_000 });
    expect(planMerge([sameVersion, extended]).patch).toEqual({ isrc: "GBCPZ1700002", duration_ms: 400_000 });
  });

  it("never touches the kept row's own values", () => {
    const plan = planMerge([itunesRow, { ...spotifyRow, release_date: "2026-04-09" }]);
    expect(plan.patch.release_date).toBeUndefined();
  });

  it("groups by ISRC even when titles differ, and skips rows already merged", () => {
    const a = row("a", "Song (Original Mix)", "X", { isrc: "QM4651800103" });
    const b = row("b", "Song - From The Album", "Y", { isrc: "QM4651800103" });
    const merged = row("c", "Song", "X", { canonical_id: "a" });
    expect(duplicateGroups([a, b, merged]).map((g) => g.map((r) => r.spotify_id))).toEqual([["a", "b"]]);
  });

  it("keeps the only row with BPM/key even when the other scores higher on everything else", () => {
    const complete = row("1790000002", "Song (2019 Master)", "X", { bpm: 124, camelot_label: "8A" });
    const bare = row("0aL5jEWqfIwNDB3tdzyzH4", "Song - Extended Mix", "X", { genres: ["house"], artwork_url: "a", release_date: "2026", popularity: 90 });
    expect(planMerge([bare, complete]).keep).toBe(complete.spotify_id);
  });

  it("prefers BPM/key, then a Spotify id, then the canonical version", () => {
    expect(rowScore(spotifyRow)).toBeGreaterThan(rowScore(itunesRow));
    const extended = row("0aL5jEWqfIwNDB3tdzyzH4", "Cola - Extended Mix", "CamelPhat", { bpm: 122, camelot_label: "2B" });
    const radio = row("1aL5jEWqfIwNDB3tdzyzH4", "Cola - Radio Edit", "CamelPhat", { bpm: 122, camelot_label: "2B" });
    expect(planMerge([radio, extended]).keep).toBe(extended.spotify_id);
  });
});
