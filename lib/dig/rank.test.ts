import { describe, expect, it } from "vitest";
import type { Candidate } from "@/lib/dig/candidates";
import { NEVER_PLAY_SCORE, orderCandidates, rankContext, rankTracks, scoreTrack } from "@/lib/dig/rank";
import { markKey, readMarks } from "@/lib/graveyard/model";
import { emptyLearned, learnFromReaction } from "@/lib/dig/taste";

const learned = learnFromReaction(
  learnFromReaction(emptyLearned(), { artist: "Amani Sol", title: "Umoya", genres: ["afro house"] }, "fire"),
  { artist: "Big Room Bro", title: "Drop", genres: ["big room"] },
  "ice"
);
const ctx = rankContext({ q7: "b" }, learned, { genres: ["UK Garage"], popularity: 30 });

describe("scoreTrack", () => {
  it("rewards 🔥 artists and styles, the brief's genres and the popularity target", () => {
    const fired = scoreTrack({ artist: "Amani Sol", genres: ["afro house"], popularity: 30, confidence_score: 1 }, ctx);
    expect(fired.reason).toBe("Right popularity for this gig");
    expect(fired.score).toBeCloseTo(0.6 + 0.5 + 1 + 0.5);
    const garage = scoreTrack({ artist: "Dex Carrow", genres: ["uk garage"], popularity: null }, ctx);
    expect(garage).toEqual({ score: 0.5, reason: "Matches the brief's genres" });
  });

  it("pushes 🧊 artists and styles down, except for wildcards' styles", () => {
    const iced = scoreTrack({ artist: "Big Room Bro", genres: ["big room"], popularity: null }, ctx);
    expect(iced.score).toBeCloseTo(-0.6 - 0.5);
    expect(iced.reason).toBe("Steering away from Big Room Bro");
    const trap = scoreTrack({ artist: "X", genres: ["trap"], popularity: null }, ctx);
    expect(trap).toEqual({ score: -0.5, reason: "Outside your usual trap" });
    expect(scoreTrack({ artist: "X", genres: ["trap"], popularity: null, is_wildcard: true }, ctx)).toEqual({
      score: 0,
      reason: "Wildcard · Fits the brief",
    });
  });

  it("ranks best first, stable on ties", () => {
    const ranked = rankTracks(
      [
        { id: 1, artist: "Big Room Bro", genres: [], popularity: null },
        { id: 2, artist: "Nobody", genres: [], popularity: null },
        { id: 3, artist: "Amani Sol", genres: [], popularity: null },
        { id: 4, artist: "Someone", genres: [], popularity: null },
      ],
      ctx
    );
    expect(ranked.map((t) => t.id)).toEqual([3, 2, 4, 1]);
    expect(ranked[0]).toMatchObject({ rank_score: 0.6, rank_reason: "You 🔥'd Amani Sol" });
  });
});

describe("orderCandidates", () => {
  const c = (title: string, angle: Candidate["angles"][number], extra: Partial<Candidate> = {}): Candidate => ({
    artist: "Someone",
    title,
    mix: null,
    label: null,
    year: null,
    genre: null,
    energy: null,
    why: "",
    wildcard: false,
    sources: [],
    readings: [],
    angles: [angle],
    ...extra,
  });

  it("puts wanted tracks first, leans by popularity, and lifts 🔥 artists", () => {
    const list = [c("E1", "edits"), c("U1", "underground"), c("R1", "era"), c("E2", "edits", { artist: "Amani Sol" }), c("W", "era", { wanted: true })];
    expect(orderCandidates(list, ctx).map((x) => x.title)).toEqual(["W", "U1", "E2", "R1", "E1"]);
    const mainstream = rankContext({}, emptyLearned(), { popularity: 100 });
    expect(orderCandidates(list, mainstream).map((x) => x.title)).toEqual(["W", "E1", "E2", "R1", "U1"]);
  });
});

describe("the never-play / always-play lists", () => {
  const lists = readMarks([
    { reaction: "never", title: "Drop", artist: "Big Room Bro", spotify_id: "sp-drop", track_key: markKey({ title: "Drop", artist: "Big Room Bro" }), created_at: "2026-12-01" },
    { reaction: "always", title: "Finally", artist: "Kings of Tomorrow", spotify_id: "sp-finally", track_key: markKey({ title: "Finally", artist: "Kings of Tomorrow" }), created_at: "2026-12-02" },
  ]);
  const marked = rankContext({ q7: "b" }, learned, { genres: ["UK Garage"], popularity: 30 }, lists);

  it("sinks a never-play track to the bottom of the bench and lifts always-play tracks and artists", () => {
    expect(scoreTrack({ spotify_id: "sp-drop", title: "Drop", artist: "Big Room Bro", genres: ["uk garage"], popularity: 30, confidence_score: 1 }, marked)).toEqual({ score: NEVER_PLAY_SCORE, reason: "On your never-play list" });
    expect(scoreTrack({ spotify_id: "sp-finally", title: "Finally", artist: "Kings of Tomorrow", genres: [], popularity: null }, marked)).toEqual({ score: 3, reason: "On your always-play list" });
    expect(scoreTrack({ spotify_id: "sp-other", title: "Fade", artist: "Kings of Tomorrow", genres: [], popularity: null }, marked)).toEqual({ score: 1, reason: "You always play Kings of Tomorrow" });
    const ranked = rankTracks(
      [
        { id: "never", spotify_id: "sp-drop", title: "Drop", artist: "Big Room Bro", genres: ["uk garage"], popularity: 30 },
        { id: "plain", artist: "Nobody", genres: [], popularity: null },
        { id: "always", spotify_id: "sp-finally", title: "Finally", artist: "Kings of Tomorrow", genres: [], popularity: null },
      ],
      marked
    );
    expect(ranked.map((t) => t.id)).toEqual(["always", "plain", "never"]);
    // Without the lists the same tracks rank as before.
    expect(scoreTrack({ spotify_id: "sp-finally", title: "Finally", artist: "Kings of Tomorrow", genres: [], popularity: null }, ctx).score).toBe(0);
  });

  it("drops never-play candidates before verification", () => {
    const candidate = (title: string, artist: string): Candidate => ({ artist, title, mix: null, label: null, year: null, genre: null, energy: null, why: "", wildcard: false, sources: [], readings: [], angles: ["era"] });
    expect(orderCandidates([candidate("Drop", "Big Room Bro"), candidate("Finally", "Kings of Tomorrow")], marked).map((x) => x.title)).toEqual(["Finally"]);
  });
});
