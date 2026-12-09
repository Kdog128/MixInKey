import { describe, expect, it } from "vitest";
import {
  emptyLearned,
  foldName,
  isQuizComplete,
  learnedView,
  learnFromReaction,
  QUIZ,
  quizAnswersSchema,
  readAnswers,
  readLearned,
  splitArtistNames,
  tasteFingerprint,
  tasteFragments,
  tasteWeights,
} from "@/lib/dig/taste";

const umoya = { artist: "Amani Sol", title: "Umoya", genres: ["afro house", "deep afro house", "organic house", "house"] };

describe("QUIZ", () => {
  it("is Krate's ten questions in bundle order", () => {
    expect(QUIZ.map((q) => q.prompt)).toEqual([
      "Peak-time weapon of choice?",
      "Throwback era you reach for first?",
      "Vocals in your sets?",
      "Hip-hop / R&B edits?",
      "Disco, funk and nu-disco?",
      "Home tempo?",
      "Bass music moments (dubstep, trap, DnB)?",
      "Latin, reggaeton and afro house?",
      "Pop remixes and Top 40 bootlegs?",
      "How do you build a night?",
    ]);
    expect(QUIZ[0].a).toEqual({ label: "Big-room EDM drops", tags: ["big room", "festival EDM", "2010s EDM"] });
    expect(QUIZ[9].b).toEqual({ label: "Bangers from minute one", tags: ["high energy start", "peak-time only"] });
  });

  it("validates answers and knows when the quiz is complete", () => {
    const all = Object.fromEntries(QUIZ.map((q) => [q.id, "b"]));
    expect(isQuizComplete(quizAnswersSchema.parse(all))).toBe(true);
    expect(isQuizComplete({ q1: "a" })).toBe(false);
    expect(quizAnswersSchema.safeParse({ q11: "a" }).success).toBe(false);
    expect(quizAnswersSchema.safeParse({ q1: "c" }).success).toBe(false);
    expect(readAnswers({ q1: "a", q2: "x", q11: "b" })).toEqual({ q1: "a" });
  });
});

describe("learned signals", () => {
  it("🔥 adds to the artists and the first three styles, with a note", () => {
    const learned = learnFromReaction(emptyLearned(), umoya, "fire");
    expect(learned).toEqual({
      artists: { "amani sol": 1 },
      styles: { "afro house": 1, "deep afro house": 1, "organic house": 1 },
      notes: ["🔥 More like Amani Sol — Umoya (afro house, deep afro house, organic house)"],
    });
  });

  it("🧊 subtracts, undo reverses without a note, scores stay within ±5", () => {
    let learned = learnFromReaction(emptyLearned(), umoya, "ice");
    expect(learned.artists).toEqual({ "amani sol": -1 });
    expect(learned.notes[0]).toMatch(/^🧊 Less like Amani Sol/);
    learned = learnFromReaction(learned, umoya, "ice", { undo: true });
    expect(learned.artists).toEqual({});
    expect(learned.notes).toHaveLength(1);
    for (let i = 0; i < 8; i++) learned = learnFromReaction(learned, umoya, "fire");
    expect(learned.artists["amani sol"]).toBe(5);
  });

  it("splits artist credits but keeps duo names", () => {
    expect(splitArtistNames("Saffron Hill, Nadia Brightwater")).toEqual(["Saffron Hill", "Nadia Brightwater"]);
    expect(splitArtistNames("Tiller & Rook feat. Mo Bassington")).toEqual(["Tiller & Rook", "Mo Bassington"]);
    expect(foldName("Beyoncé & Co.")).toBe("beyonce and co");
  });

  it("reads stored values defensively and shows the top lists", () => {
    expect(readLearned({ artists: { a: 2, b: "x" }, notes: ["n", 3] })).toEqual({ artists: { a: 2 }, styles: {}, notes: ["n"] });
    expect(readLearned(undefined)).toEqual(emptyLearned());
    const view = learnedView({ artists: { a: 3, b: -2, c: 1 }, styles: { house: 2, trap: -1 }, notes: ["1", "2", "3", "4", "5", "6", "7"] });
    expect(view.leaningIn.artists).toEqual([{ name: "a", score: 3 }, { name: "c", score: 1 }]);
    expect(view.steeringAway).toEqual({ artists: [{ name: "b", score: -2 }], styles: [{ name: "trap", score: -1 }] });
    expect(view.notes).toHaveLength(6);
  });
});

describe("taste → prompts and ranking", () => {
  const answers = { q7: "b", q8: "a" } as const;

  it("prompt fragments name the chosen answers' tags and the learned lists", () => {
    const learned = learnFromReaction(learnFromReaction(emptyLearned(), umoya, "fire"), { artist: "Big Room Bro", title: "Drop", genres: ["big room"] }, "ice");
    expect(tasteFragments(answers, learned)).toEqual([
      "Bass music moments (dubstep, trap, DnB)? Keep it four-on-the-floor (four-on-the-floor only)",
      "Latin, reggaeton and afro house? Yes (latin house, reggaeton, afro house)",
      "Leaning in, from their 🔥 reactions: amani sol (+1), afro house (+1), deep afro house (+1), organic house (+1)",
      "Steering away, from their 🧊 reactions: big room bro (-1), big room (-1)",
    ]);
    expect(tasteFragments({}, emptyLearned())).toEqual([]);
  });

  it("weights: chosen tags +1, the other answer's −0.5, learned styles ×0.5", () => {
    const weights = tasteWeights(answers, learnFromReaction(emptyLearned(), umoya, "fire"));
    expect(weights.styles.get("trap")).toBe(-0.5);
    expect(weights.styles.get("four on the floor only")).toBe(1);
    expect(weights.styles.get("afro house")).toBe(1.5);
    expect(weights.artists.get("amani sol")).toBe(1);
  });

  it("fingerprint changes with answers and learned scores, not with notes", () => {
    const base = tasteFingerprint(answers, emptyLearned());
    expect(tasteFingerprint({ ...answers }, { ...emptyLearned(), notes: ["x"] })).toBe(base);
    expect(tasteFingerprint({ q7: "a" }, emptyLearned())).not.toBe(base);
    expect(tasteFingerprint(answers, learnFromReaction(emptyLearned(), umoya, "fire"))).not.toBe(base);
  });
});
