import { describe, expect, it } from "vitest";
import { applyListening, emptyLearned, listeningSignals, type LearnedSignals, type QuizAnswers } from "@/lib/dig/taste";
import { artistAffinities, type FestivalTaste } from "@/lib/festival/affinity";
import { parseLineup } from "@/lib/festival/lineup";
import { festivalMatch, matchBasis, type ActMatch, type ArtistFacts, type FestivalMatch } from "@/lib/festival/match";
import type { TrackMark } from "@/lib/graveyard/model";
import type { ReviewedSet } from "@/lib/review/patterns";

type Play = [artist: string, title: string, taps?: [fire: number, ice: number, hands: number]];

function set(name: string, rating: number | null, plays: Play[]): ReviewedSet {
  return {
    gig_id: `gig-${name}`,
    name,
    date: "2026-11-01",
    rating,
    pool: [],
    iced: [],
    log: {
      plan: [],
      played: plays.map(([artist, title, taps = [0, 0, 0]], position) => ({
        position,
        track: { spotify_id: `sp-${title}`, name: title, artist, image: null, bpm: 124, camelot_label: "8A", duration_ms: 300_000 },
        at: position * 300_000,
        offset: position * 300_000,
        ms: 300_000,
        source: "plan" as const,
        plan_index: position,
        picked_from: null,
        request: null,
        reactions: { fire: taps[0], ice: taps[1], hands: taps[2] },
      })),
      started_at: 0,
      ended_at: 3_600_000,
      skipped: [],
      swapped: [],
      requests: [],
      reactions: { fire: 0, ice: 0, hands: 0 },
    },
  };
}

const mark = (list: "never" | "always", artist: string, title: string): TrackMark => ({
  list, spotify_id: `sp-${title}`, track_key: `${artist}|${title}`, title, artist, context: "pool", created_at: "2026-11-01T00:00:00Z", track: {},
});

function taste(over: Partial<FestivalTaste> = {}): FestivalTaste {
  return { answers: {}, learned: emptyLearned(), sets: [], lists: { never: [], always: [] }, favorites: [], ...over };
}

const withSpotify = (artists: string[], learned: LearnedSignals = emptyLearned()) =>
  applyListening(learned, "spotify", listeningSignals("spotify", { artists: artists.map((name) => ({ name, genres: [] })), period: "medium_term" }));

/** Quiz: UK garage yes, afro house yes, disco no, four-on-the-floor only. */
const QUIZ: QuizAnswers = { q2: "b", q5: "b", q7: "b", q8: "a" };

const find = (match: FestivalMatch, name: string): ActMatch => {
  const act = [...match.must_see, ...match.maybe, ...match.skip].find((a) => a.name === name);
  if (!act) throw new Error(`no ${name}`);
  return act;
};
const facts = (entries: Record<string, ArtistFacts>) => new Map(Object.entries(entries).map(([k, v]) => [k.toLowerCase(), v]));

describe("artistAffinities", () => {
  it("reads listening ranks, played sets with crowd taps and ratings, lists, favorites and Dig reactions", () => {
    const learned = withSpotify(["Kayla Strand", "Dex Carrow", "Amani Sol", "Zuri Nkosana", "Rina Okoro"]);
    learned.artists = { "shy margate": 3, "gloria starling": -2 };
    const affinities = artistAffinities(
      taste({
        learned,
        sets: [
          set("Blue Light Friday", 5, [["Dex Carrow", "Pager", [5, 0, 2]], ["Kayla Strand, Dex Carrow", "Two Step Romance", [4, 0, 3]]]),
          set("Rooftop", 4, [["Dex Carrow", "Pager"], ["Mo Bassington", "Wobble", [0, 6, 1]]]),
          set("Warehouse", 2, [["Mo Bassington", "Wobble", [1, 3, 0]]]),
        ],
        lists: { always: [mark("always", "Amani Sol", "Umoya"), mark("always", "Amani Sol", "Glasshouse")], never: [mark("never", "Felix Ambrose", "Le Weekend")] },
        favorites: [{ artist: "Rina Okoro", name: "Say It Twice" }],
      })
    );

    const dex = affinities.get("dex carrow")!;
    expect(dex.signals.map((s) => s.kind)).toEqual(["listening", "played", "crowd", "rating"]);
    expect(dex.signals[0].text).toBe("Your #2 Spotify artist (last 6 months)");
    expect(dex.signals[1].text).toBe("You've played 2 of their tracks in 2 of your 3 sets");
    expect(dex.signals.find((s) => s.kind === "crowd")?.text).toBe("Your crowds loved them: 14 🔥/🙌 to 0 ❄️");
    expect(dex.signals.find((s) => s.kind === "rating")?.text).toBe("Played in your 5-star set “Blue Light Friday”"); // 5★ and 4★ average 4.5
    expect(dex.score).toBe(3 + 1.5 + 1 + 0.5);
    expect(affinities.get("kayla strand")!.signals.find((s) => s.kind === "rating")?.text).toBe("Played in your 5-star set “Blue Light Friday”");

    const mo = affinities.get("mo bassington")!;
    expect(mo.signals.find((s) => s.kind === "crowd")).toMatchObject({ points: -1.5, text: "Your crowds iced them: 9 ❄️ to 2 🔥/🙌" });
    expect(mo.signals.find((s) => s.kind === "rating")).toBeUndefined(); // 4★ and 2★ average 3
    expect(affinities.get("amani sol")!.signals.find((s) => s.kind === "lists")).toMatchObject({ points: 2.5, text: "2 of their tracks are on your always-play list" });
    expect(affinities.get("felix ambrose")).toMatchObject({ name: "Felix Ambrose", score: -2, signals: [{ text: "“Le Weekend” is on your never-play list" }] });
    expect(affinities.get("rina okoro")!.signals.map((s) => s.text)).toEqual(["Your #5 Spotify artist (last 6 months)", "“Say It Twice” is in your favorites"]);
    expect(affinities.get("shy margate")).toMatchObject({ name: "Shy Margate", signals: [{ kind: "reactions", text: "You've 🔥'd their tracks in Dig (3×)" }] });
    expect(affinities.get("gloria starling")!.score).toBe(-1.2);
  });

  it("caps the score at ±6 and reads the sets feed only when there are no set logs", () => {
    const learned = withSpotify(["Amani Sol"]);
    learned.artists = { "amani sol": 5 };
    learned.sets = { set_count: 4, artists: { "amani sol": 2, "zuri nkosana": 1 }, lines: [], updated_at: "" };
    const lists = { always: [mark("always", "Amani Sol", "A"), mark("always", "Amani Sol", "B"), mark("always", "Amani Sol", "C")], never: [] };
    const affinities = artistAffinities(taste({ learned, lists }));
    expect(affinities.get("amani sol")!.score).toBe(6);
    expect(affinities.get("zuri nkosana")).toMatchObject({ score: 1, signals: [{ text: "A regular in your reviewed sets" }] });
    const withLogs = artistAffinities(taste({ learned, lists, sets: [set("One", null, [["Zuri Nkosana", "Thandeka"]])] }));
    expect(withLogs.get("zuri nkosana")!.signals.map((s) => s.text)).toEqual(["You've played one of their tracks in your set"]);
  });
});

describe("festivalMatch", () => {
  const LINEUP = `Friday
Main Stage
Dex Carrow
Kayla Strand & Friends
Amani Sol b2b Unknown Newcomer
Shy Margate
Gloria Starling
Felix Ambrose
Rina Okoro
Nova Reyes
Ezra Holm`;
  const djTaste = () => {
    const learned = withSpotify(["Dex Carrow", "Kayla Strand"]);
    return taste({
      answers: QUIZ,
      learned,
      sets: [set("Blue Light Friday", 5, [["Dex Carrow", "Pager", [5, 0, 2]]]), set("Rooftop", 4, [["Amani Sol", "Umoya"], ["Dex Carrow", "Pager"]])],
      lists: { always: [mark("always", "Amani Sol", "Umoya")], never: [mark("never", "Felix Ambrose", "Le Weekend")] },
    });
  };
  const lastfm = facts({
    "dex carrow": { genres: ["uk garage", "2-step"], similar: [{ name: "Shy Margate", match: 1 }] },
    "kayla strand & friends": { genres: [], similar: [] },
    "kayla strand": { genres: ["uk garage", "vocal house"], similar: [] },
    "amani sol": { genres: ["afro house"], similar: [] },
    "unknown newcomer": { genres: [], similar: [] },
    "shy margate": { genres: ["uk garage", "2-step"], similar: [{ name: "Dex Carrow", match: 0.9 }, { name: "Kayla Strand", match: 0.6 }] },
    "gloria starling": { genres: ["disco house", "nu disco", "electronic"], similar: [] },
    "felix ambrose": { genres: ["french house", "filter house"], similar: [] },
    "rina okoro": { genres: ["uk garage", "uk funky"], similar: [] },
    "nova reyes": { genres: [], similar: [] },
    "ezra holm": { genres: ["tech house", "minimal tech house"], similar: [] },
  });

  it("scores each side of an & billing with its own Last.fm facts, never one side's affinity with the other's sound", () => {
    const acts = parseLineup("Gloria Starling & Kayla Strand\nKayla Strand").acts;
    const { match } = festivalMatch(acts, djTaste(), lastfm, { lastfm: true });
    const pair = find(match, "Gloria Starling & Kayla Strand");
    const solo = find(match, "Kayla Strand");
    expect(pair.tier).toBe(solo.tier);
    expect(pair.score).toBe(solo.score);
    expect(pair.reasons.map((r) => r.text)).not.toContainEqual(expect.stringMatching(/outside your lanes/));
  });

  it("scores a b2b on its best artist: a never-play artist doesn't drag an unknown partner into skip", () => {
    const { match } = festivalMatch(parseLineup("Felix Ambrose b2b Unknown Newcomer").acts, djTaste(), new Map(), { lastfm: false });
    const act = find(match, "Felix Ambrose b2b Unknown Newcomer");
    expect(act.tier).toBe("maybe");
    expect(act.reasons.map((r) => r.text)).toContain("Felix Ambrose: “Le Weekend” is on your never-play list");
  });

  it("an unknown partner isn't a skip because the other's sound is outside the DJ's lanes, in either order", () => {
    const acts = parseLineup("Ezra Holm b2b Nova Reyes\nNova Reyes b2b Ezra Holm\nNova Reyes\nEzra Holm").acts;
    const { match } = festivalMatch(acts, djTaste(), lastfm, { lastfm: true });
    expect(find(match, "Ezra Holm").tier).toBe("skip");
    expect(find(match, "Nova Reyes").tier).toBe("maybe");
    expect(find(match, "Ezra Holm b2b Nova Reyes").tier).toBe("maybe");
    expect(find(match, "Nova Reyes b2b Ezra Holm").tier).toBe("maybe");
  });

  it("sorts the lineup into must-see, maybe and skip with reasons and confidence", () => {
    const { match } = festivalMatch(parseLineup(LINEUP).acts, djTaste(), lastfm, { lastfm: true });
    expect(match.must_see.map((a) => a.name)).toEqual(["Dex Carrow", "Amani Sol b2b Unknown Newcomer", "Kayla Strand & Friends"]);
    expect(match.maybe.map((a) => a.name)).toEqual(["Shy Margate", "Rina Okoro", "Nova Reyes"]); // resemblance alone is a maybe
    expect(match.skip.map((a) => a.name)).toEqual(["Felix Ambrose", "Gloria Starling", "Ezra Holm"]);

    const dex = find(match, "Dex Carrow");
    expect(dex).toMatchObject({ tier: "must_see", confidence: "high", day: "Friday", stage: "Main Stage", genres: ["uk garage", "2-step"] });
    expect(dex.reasons.map((r) => r.text)).toEqual([
      "Your #1 Spotify artist (last 6 months)",
      "You've played one of their tracks in all 2 of your sets",
      "Your crowds loved them: 7 🔥/🙌 to 0 ❄️",
      "Played in your 5-star set “Blue Light Friday”",
      "Their sound fits your taste: uk garage",
    ]);

    const shy = find(match, "Shy Margate");
    expect(shy.reasons[0]).toEqual({ text: "Similar to Dex Carrow (your #1 Spotify artist) and Kayla Strand (your #2 Spotify artist)", tone: "plus" });
    expect(shy).toMatchObject({ tier: "maybe", score: 2.3, confidence: "medium" });

    expect(find(match, "Kayla Strand & Friends").reasons[0].text).toBe("Kayla Strand: Your #2 Spotify artist (last 6 months)");
    expect(find(match, "Amani Sol b2b Unknown Newcomer").reasons.map((r) => r.text)).toEqual([
      "Amani Sol: “Umoya” is on your always-play list",
      "Amani Sol: You've played one of their tracks in 1 of your 2 sets",
      "Amani Sol: Their sound fits your taste: afro house",
      "Unknown Newcomer: No data on them yet: they're not in your history, and Last.fm doesn't know them.",
    ]);

    expect(find(match, "Felix Ambrose")).toMatchObject({ tier: "skip", reasons: [{ text: "“Le Weekend” is on your never-play list", tone: "minus" }] });
    expect(find(match, "Gloria Starling").reasons).toEqual([{ text: "Their sound is outside your lanes: disco house, nu disco", tone: "minus" }]);
    expect(find(match, "Ezra Holm").reasons).toEqual([{ text: "Their sound (tech house, minimal tech house) isn't in your taste profile", tone: "info" }]);
    expect(find(match, "Rina Okoro")).toMatchObject({ tier: "maybe", confidence: "low", reasons: [{ text: "Their sound fits your taste: uk garage", tone: "plus" }] });
    expect(find(match, "Nova Reyes")).toMatchObject({ tier: "maybe", confidence: "low", unknown: true, evidence: 0 });
  });

  it("without a taste profile, unknown sounds stay maybe and say how to sharpen the match", () => {
    const { match, basis } = festivalMatch(parseLineup("Ezra Holm\nNova Reyes").acts, taste(), lastfm, { lastfm: true });
    expect(match.must_see).toEqual([]);
    expect(match.skip).toEqual([]);
    expect(find(match, "Ezra Holm").reasons[0].text).toBe("Last.fm tags them tech house, minimal tech house. Take the taste quiz to match on sound.");
    expect(basis).toEqual({ quiz: 0, listening: [], reactions: 0, sets: 0, lists: 0, favorites: 0, thin: true });
  });

  it("says when Last.fm wasn't asked or the lineup was too long to look everyone up", () => {
    const acts = parseLineup("Nova Reyes").acts;
    expect(festivalMatch(acts, taste(), new Map(), { lastfm: false }).match.maybe[0].reasons[0].text).toBe("No data on them yet: they're not in your history or lists.");
    expect(festivalMatch(acts, taste(), new Map(), { lastfm: true }).match.maybe[0].reasons[0].text).toMatch(/too long to look them all up/);
  });

  it("is deterministic and keeps billing order on ties", () => {
    const acts = parseLineup("B Artist\nA Artist\nC Artist").acts;
    const first = festivalMatch(acts, taste(), new Map(), { lastfm: false });
    expect(first.match.maybe.map((a) => a.name)).toEqual(["B Artist", "A Artist", "C Artist"]);
    expect(festivalMatch(acts, taste(), new Map(), { lastfm: false })).toEqual(first);
  });

  it("matchBasis counts what the match could read", () => {
    const basis = matchBasis(djTaste());
    expect(basis).toMatchObject({ quiz: 4, listening: ["Spotify top artists · last 6 months"], sets: 2, lists: 2, thin: false });
  });
});
