import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findSetsWithSong, resetSetStore, saveSets } from "@/lib/recs/set-store";
import type { DjSet, SetTrack } from "@/lib/recs/sets";

const URL = "https://www.1001tracklists.com/tracklist/abc";
const tracks = (n: number, from = 0): SetTrack[] => Array.from({ length: n }, (_, i) => ({ title: `Track ${from + i}`, artist: `Artist ${from + i}` }));
const set = (origin: DjSet["origin"], list: SetTrack[]): DjSet => ({ url: URL, title: "Defected Ibiza 2026", dj: "Marta Spins", date: null, notability: 1, origin, tracks: list });

beforeEach(() => {
  resetSetStore();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("set store", () => {
  it("a research window never replaces a pasted tracklist of the same page", async () => {
    await saveSets([set("pasted", tracks(30))]);
    await saveSets([set("research", tracks(13, 0))]);
    // Track 25 is only in the pasted set, outside the researched window.
    expect(await findSetsWithSong("Track 25", "Artist 25")).toMatchObject([{ url: URL, origin: "pasted", tracks: tracks(30) }]);
    // A song in both comes back once, as the full pasted set.
    expect(await findSetsWithSong("Track 3", "Artist 3")).toMatchObject([{ url: URL, origin: "pasted" }]);
  });

  it("windows of the same page that both hold the song come back joined at it, so the next track is there", async () => {
    // The song ends the first window and sits mid-way in the second.
    await saveSets([set("research", tracks(13, 0))]);
    await saveSets([set("research", tracks(13, 6))]);
    const [found, ...rest] = await findSetsWithSong("Track 12", "Artist 12");
    expect(rest).toEqual([]);
    expect(found).toMatchObject({ url: URL, origin: "research", tracks: tracks(19, 0) });
  });

  it("windows that hold different plays of a repeated song aren't spliced together", async () => {
    const t = (name: string): SetTrack => ({ title: name, artist: "Marta Spins" });
    const first = [t("A"), t("S"), t("B"), t("C"), t("D")];
    await saveSets([set("research", first)]);
    await saveSets([set("research", [t("B"), t("C"), t("D"), t("S"), t("E"), t("F")])]);
    // S then B…D in one window, B…D then S in the other: two different plays of S, so one window comes back intact.
    expect(await findSetsWithSong("S", "Marta Spins")).toMatchObject([{ url: URL, tracks: first }]);
  });

  it("a mashup's two halves found in different windows aren't spliced together", async () => {
    const t = (name: string): SetTrack => ({ title: name, artist: "Marta Spins" });
    await saveSets([set("research", [t("P"), t("One")])]);
    await saveSets([set("research", [t("Two"), t("Q"), t("R")])]);
    const [found, ...rest] = await findSetsWithSong("One / Two", "Marta Spins");
    expect(rest).toEqual([]);
    expect(found.tracks).toEqual([t("Two"), t("Q"), t("R")]);
  });

  it("windows from the same page around different songs are all kept", async () => {
    await saveSets([set("research", tracks(13, 0))]);
    await saveSets([set("research", tracks(13, 40))]);
    expect(await findSetsWithSong("Track 2", "Artist 2")).toMatchObject([{ url: URL, origin: "research", tracks: tracks(13, 0) }]);
    expect(await findSetsWithSong("Track 45", "Artist 45")).toMatchObject([{ url: URL, origin: "research", tracks: tracks(13, 40) }]);
  });
});
