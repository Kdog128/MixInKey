import { describe, expect, it } from "vitest";
import { emptyLearned, learnFromReaction, learnedView, readLearned, tasteFingerprint, tasteFragments, tasteWeights } from "@/lib/dig/taste";
import { rankContext, scoreTrack } from "@/lib/dig/rank";
import type { TrackSnapshot } from "@/lib/perform/model";
import { applySetSignals, MAX_PLAY_WEIGHT, MAX_SET_ARTISTS, SET_ARTIST_LIMIT, setSignals } from "@/lib/review/feed";
import { readSetLog, type LogEvent } from "@/lib/review/log";
import { setPatterns, type ReviewedSet } from "@/lib/review/patterns";

const MIN = 60_000;
const T0 = Date.parse("2026-11-20T22:00:00Z");
const NOW = new Date("2026-12-09T12:00:00Z");

const snap = (id: string, bpm: number, key: string, artist: string): TrackSnapshot => ({ spotify_id: id, name: `Track ${id}`, artist, image: null, bpm, camelot_label: key, duration_ms: 5 * MIN });

/** A 15-track, 75-minute set ramping 120 → 134 BPM around 8A/9A, the last `off` tracks off-plan, `cold` iced by the crowd at position 3. */
function set(gig: string, { artist = "Dex Carrow", off = 2, cold = false, rating = null as number | null } = {}): ReviewedSet {
  const bpms = [120, 121, 122, 122, 123, 124, 124, 125, 126, 127, 128, 130, 132, 133, 134];
  const keys = ["8A", "9A", "9A", "10A", "8A", "9A", "8A", "9A", "10A", "11A", "8A", "9A", "8A", "9A", "10A"];
  const tracks = bpms.map((bpm, i) => (i === 3 && cold ? snap("cold", bpm, keys[i], "Odessa Kline") : snap(`${gig}${i}`, bpm, keys[i], i < 3 ? artist : `Someone ${gig}${i}`)));
  const events: LogEvent[] = tracks.flatMap((track, position) => [
    { type: "track_started", at: T0 + position * 5 * MIN, position, spotify_id: track.spotify_id, track, payload: position >= 15 - off ? { off_plan: "pool" } : {} },
    ...(track.spotify_id === "cold" ? [{ type: "crowd_reaction", at: T0 + position * 5 * MIN + MIN, position, spotify_id: "cold", track: null, payload: { counts: { fire: 0, ice: 5, hands: 1 } } }] : []),
  ]);
  events.push({ type: "session_ended", at: T0 + 75 * MIN, position: null, spotify_id: null, track: null, payload: {} });
  const log = readSetLog({ plan: tracks.slice(0, 15 - off) }, events);
  return { gig_id: gig, name: gig, date: null, rating, log, pool: [], iced: [] };
}

describe("setSignals", () => {
  it("is null below 2 played sets", () => {
    expect(setSignals(setPatterns([]), NOW)).toBeNull();
    expect(setSignals(setPatterns([set("a")]), NOW)).toBeNull();
  });

  it("leans into the most-played artists and away from always-iced tracks, within ±3", () => {
    const signals = setSignals(setPatterns(["a", "b", "c", "d", "e", "f"].map((g) => set(g, { cold: true }))), NOW)!;
    expect(signals.set_count).toBe(6);
    expect(signals.artists["dex carrow"]).toBe(MAX_PLAY_WEIGHT);
    // Played in every set (+2), iced by the crowd every time (−1).
    expect(signals.artists["odessa kline"]).toBe(1);
    expect(Object.keys(signals.artists).length).toBeLessThanOrEqual(MAX_SET_ARTISTS + 1);
    expect(signals.updated_at).toBe(NOW.toISOString());
    const iced = setSignals(setPatterns(["a", "b"].map((g) => set(g, { artist: "Dex Carrow", cold: true }))), NOW)!;
    // Odessa Kline: played in 2 sets (+1) and iced every time (−1).
    expect(iced.artists["odessa kline"]).toBeUndefined();
    expect(iced.artists["dex carrow"]).toBe(1);
    // Five tracks by one artist, iced by the crowd in both sets: 1 − 5, held at −3.
    const grim = (g: string) => {
      const base = set(g);
      const tracks = Array.from({ length: 5 }, (_, i) => snap(`grim${i}`, 124, "8A", "Grim"));
      const events: LogEvent[] = tracks.flatMap((track, position) => [
        { type: "track_started", at: T0 + position * 5 * MIN, position, spotify_id: track.spotify_id, track, payload: {} },
        { type: "crowd_reaction", at: T0 + position * 5 * MIN + MIN, position, spotify_id: track.spotify_id, track: null, payload: { counts: { fire: 0, ice: 3, hands: 0 } } },
      ]);
      return { ...base, log: readSetLog({ plan: tracks }, events) };
    };
    expect(setSignals(setPatterns([grim("a"), grim("b")]), NOW)!.artists.grim).toBe(-SET_ARTIST_LIMIT);
  });

  it("writes plain-English lines from the insights that passed, marking early reads", () => {
    const strong = setSignals(setPatterns(["a", "b", "c"].map((g) => set(g, { cold: true }))), NOW)!;
    expect(strong.lines).toEqual([
      "Home keys 9A, 8A; most mixes go one step up (+1)",
      expect.stringMatching(/^Ramps 120 → 134 BPM, peaking ~9\d% of the way in$/),
      "Plays most: Dex Carrow, Odessa Kline",
      "Leaves the plan most in the last 20 minutes",
      "Iced every time: “Track cold” (Odessa Kline)",
    ]);
    const early = setSignals(setPatterns(["a", "b"].map((g) => set(g))), NOW)!;
    expect(early.lines[0]).toBe("Home keys 9A, 8A; most mixes go one step up (+1) (early read)");
    expect(early.lines.length).toBeLessThanOrEqual(6);
  });

  it("carries rating correlations", () => {
    const sets = [set("a", { rating: 5, off: 0 }), set("b", { rating: 5, off: 0 }), set("c", { rating: 2, off: 6 }), set("d", { rating: 3, off: 6 })];
    expect(setSignals(setPatterns(sets), NOW)!.lines).toContain("5-star sets stick closer to the plan (early read)");
  });
});

describe("the taste profile's set feed", () => {
  const signals = setSignals(setPatterns(["a", "b", "c"].map((g) => set(g, { cold: true }))), NOW)!;
  const learned = applySetSignals(learnFromReaction(emptyLearned(), { artist: "Dex Carrow", title: "Pager", genres: ["uk garage"] }, "fire"), signals);

  it("adds the sets' artist weights to ranking", () => {
    const weights = tasteWeights({}, learned);
    expect(weights.artists.get("dex carrow")).toBe(1 + 2);
    expect(weights.artists.get("odessa kline")).toBe(signals.artists["odessa kline"]);
    const ctx = rankContext({}, learned, {});
    const bench = (artist: string) => scoreTrack({ artist, genres: [], popularity: null }, ctx).score;
    expect(bench("Dex Carrow")).toBeGreaterThan(bench("Nobody"));
  });

  it("adds one research prompt line and changes the fingerprint", () => {
    expect(tasteFragments({}, learned).at(-1)).toBe(`From their played sets (3): ${signals.lines.join("; ")}`);
    expect(tasteFingerprint({}, learned)).not.toBe(tasteFingerprint({}, applySetSignals(learned, null)));
    // Without a feed the fingerprint is what it was before Phase 6 (brief cache keys stay valid).
    expect(tasteFingerprint({}, emptyLearned())).toBe(JSON.stringify(["----------", [], []]));
  });

  it("shows on the Taste page view, survives reactions and storage, and Reset clears it", () => {
    expect(learnedView(learned).sets).toMatchObject({ set_count: 3, lines: signals.lines, artists: expect.arrayContaining([{ name: "dex carrow", score: 2 }]) });
    expect(learnFromReaction(learned, { artist: "X", title: "Y", genres: [] }, "ice").sets).toBe(signals);
    expect(readLearned(JSON.parse(JSON.stringify(learned)))).toEqual(learned);
    expect(emptyLearned().sets).toBeNull();
    expect(learnedView(emptyLearned()).sets).toBeNull();
  });

  it("reads a malformed feed as none, and clamps stored weights", () => {
    expect(readLearned({ sets: "x" }).sets).toBeNull();
    expect(readLearned({ sets: { lines: ["a"] } }).sets).toBeNull();
    expect(readLearned({ sets: { set_count: 2, artists: { a: 99, b: "x" }, lines: ["l", 3] } }).sets).toEqual({ set_count: 2, artists: { a: 5 }, lines: ["l"], updated_at: "" });
  });
});
