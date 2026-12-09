import { describe, expect, it } from "vitest";
import { rankOffPlan } from "@/lib/perform/off-plan";
import type { FitCandidate, FitSource } from "@/lib/plan/fits";

const c = (title: string, bpm: number, camelot: string, source: FitSource = "pool"): FitCandidate => ({
  spotify_id: `id-${title}`,
  title,
  artist: `${title} artist`,
  bpm,
  camelot,
  artwork_url: null,
  source,
});

const playing = { bpm: 124, camelot: "8A" };

describe("rankOffPlan", () => {
  it("ranks like 'Tracks that would fit your set' from the playing track: perfect match first, hard transitions and 🧊 out", () => {
    const picks = rankOffPlan(playing, null, [c("Adjacent", 124, "9B"), c("Perfect", 124, "8A", "recs"), c("Clash", 124, "2B"), c("Iced", 124, "8A")], {
      feedback: { "id-Iced": "ice" },
    });
    expect(picks.map((p) => p.track.title)).toEqual(["Perfect", "Adjacent"]);
    expect(picks[0]).toMatchObject({ badge: { label: "Smooth Mix" }, key: { score: 100 }, direction: "holding", rejoin: null });
  });

  it("sinks picks that would leave a hard transition back into the planned up next, keeping the order otherwise", () => {
    // From 8A: 7A at the same tempo outranks 9A a BPM up, but 7A → 10A clashes and 9A → 10A doesn't.
    const picks = rankOffPlan(playing, { bpm: 124, camelot: "10A" }, [c("Up one", 125, "9A"), c("Down one", 124, "7A"), c("Perfect", 124, "8A")]);
    expect(picks.map((p) => [p.track.title, p.rejoin?.tone === "hard"])).toEqual([
      ["Perfect", false],
      ["Up one", false],
      ["Down one", true],
    ]);
    expect(rankOffPlan(playing, null, [c("Up one", 125, "9A"), c("Down one", 124, "7A")]).map((p) => p.track.title)).toEqual(["Down one", "Up one"]);
  });

  it("filters first (a fatigue alert's contrast), excludes the set and limits", () => {
    const pool = [c("Calm", 122, "8A"), c("Same", 124, "8A"), c("Calmer", 122, "9A", "bench")];
    const breather = rankOffPlan(playing, null, pool, { filter: (t) => (t.bpm ?? 0) < 123 });
    expect(breather.map((p) => p.track.title)).toEqual(["Calm", "Calmer"]);
    expect(rankOffPlan(playing, null, pool, { exclude: ["id-Same"], limit: 1 }).map((p) => p.track.title)).toEqual(["Calm"]);
  });
});
