import { describe, expect, it } from "vitest";
import { markKey, readMarks } from "@/lib/graveyard/model";
import { applyTrackLists, seedRuns } from "@/lib/recs-client";

const mark = (reaction: string, title: string, artist: string, spotify_id: string | null) => ({ reaction, title, artist, spotify_id, track_key: markKey({ title, artist }), created_at: "2026-12-01" });

describe("applyTrackLists (our side of the recommendation call)", () => {
  const pick = (spotify_id: string, title: string, artist: string) => ({ spotify_id, title, artist });
  const picks = [pick("a", "Lane", "Dex Carrow"), pick("b", "Drop", "Big Room Bro"), pick("c", "Fade", "Kings of Tomorrow"), pick("d", "Glow", "Amani Sol"), pick("e", "Finally", "Kings of Tomorrow")];

  it("drops never-play picks and moves always-play tracks and artists first, keeping the engine's order", () => {
    const lists = readMarks([mark("never", "Drop", "Big Room Bro", null), mark("always", "Finally", "Kings of Tomorrow", "e")]);
    expect(applyTrackLists(picks, lists).map((p) => p.spotify_id)).toEqual(["c", "e", "a", "d"]);
  });

  it("leaves the engine's picks alone without lists", () => {
    expect(applyTrackLists(picks, readMarks([]))).toEqual(picks);
  });
});

describe("seedRuns (personal seeds from the DJ's Spotify)", () => {
  const seed = (spotify_id: string | null, title: string, bpm: number | null = 124, camelot: string | null = "8A") => ({ spotify_id, title, artist: "A", album: "", bpm, camelot, release_date: null });

  it("gives the last of three slots to the DJ's first usable personal seed", () => {
    const { runs, skipped } = seedRuns([seed("a", "One"), seed("b", "Two"), seed("c", "Three"), seed(null, "No id")], [seed("p0", "No key", 124, null), seed("p1", "Mine")]);
    expect(runs.map((r) => r.label)).toEqual(["A — One", "A — Two", "Your Spotify: A — Mine"]);
    expect(skipped).toEqual(["A — No id"]);
  });

  it("skips a personal seed the caller already passed, and changes nothing without personal seeds", () => {
    expect(seedRuns([seed("a", "One")], [seed("a", "One"), seed("p", "Mine")]).runs.map((r) => r.label)).toEqual(["A — One", "Your Spotify: A — Mine"]);
    expect(seedRuns([seed("a", "One"), seed("b", "Two"), seed("c", "Three")]).runs).toHaveLength(3);
    expect(seedRuns([], [seed("p", "Mine")]).runs.map((r) => r.label)).toEqual(["Your Spotify: A — Mine"]);
  });
});
