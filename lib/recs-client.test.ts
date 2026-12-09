import { describe, expect, it } from "vitest";
import { markKey, readMarks } from "@/lib/graveyard/model";
import { applyTrackLists } from "@/lib/recs-client";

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
