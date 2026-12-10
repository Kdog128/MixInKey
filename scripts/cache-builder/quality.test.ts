import { describe, expect, it } from "vitest";
import { canonicalVersion, consensus, foldBpm, rejectReason } from "./quality";

const reject = (title: string, artist = "Some Artist", extra: { album?: string; durationMs?: number } = {}) =>
  rejectReason({ title, artist, ...extra });

describe("rejectReason", () => {
  it("passes real releases, remixes and edits", () => {
    for (const title of [
      "DON'T BELIEVE IT",
      "Where You Are - Extended Mix",
      "Shiver - Wilkinson Remix",
      "Witch Doctor (Hot Since 82 Remix)",
      "Assumptions (Kaytranada Edit)",
      "24/7",
      "Live Your Life",
    ]) {
      expect(reject(title), title).toBeNull();
    }
  });

  it("rejects radio shows, stream uploads and catalogue tags", () => {
    expect(reject("Shivers (ASOT 1200) **Tune Of The Week**")).toBe("non_release");
    expect(reject("Opus [ARMADA STREAM]")).toBe("non_release");
    expect(reject("Witch Doctor - TR587")).toBeNull();
    expect(reject("Track [DEF123]")).toBe("non_release");
    expect(reject("Song #1")).toBe("non_release");
  });

  it("rejects DJ-mix segments and mashups", () => {
    expect(reject("Thin Line - Extended Mix (Mixed)")).toBe("mix_segment");
    expect(reject("Cola - Mixed")).toBe("mix_segment");
    expect(reject("Cola", "CamelPhat", { album: "Defected In The House Ibiza 2026 (DJ Mix)" })).toBe("mix_segment");
    expect(reject("Summer Megamix 2026")).toBe("mix_segment");
    expect(reject("Witch Doctor (Hot Since 82 Remix) / U Won't C Me (Accapella)")).toBe("mashup");
    expect(reject("One More Time x Lose Yourself (Bootleg Edit)")).toBe("mashup");
    expect(reject("Club Mashup")).toBe("mashup");
  });

  it("rejects karaoke, covers, sped-up and live versions", () => {
    expect(reject("Padam Padam (Karaoke Version)")).toBe("karaoke");
    expect(reject("Padam Padam", "Pop Hits Tribute Band")).toBe("karaoke");
    expect(reject("Padam Padam (In the Style of Kylie Minogue)")).toBe("karaoke");
    expect(reject("Water (Cover)")).toBe("cover");
    expect(reject("Water (Piano Cover)")).toBe("cover");
    expect(reject("Water (Sped Up)")).toBe("sped_up");
    expect(reject("Water - slowed + reverb")).toBe("sped_up");
    expect(reject("Water (Live at Coachella)")).toBe("live");
    expect(reject("Water - Live")).toBe("live");
    expect(reject("Water (Acapella)")).toBe("acapella");
    expect(reject("Interlude")).toBe("skit");
  });

  it("rejects snippets and full mixes by length", () => {
    expect(reject("Intro Tool", "A", { durationMs: 45_000 })).toBe("too_short");
    expect(reject("Two Hour Session", "A", { durationMs: 2 * 3_600_000 })).toBe("too_long");
    expect(reject("Normal", "A", { durationMs: 360_000 })).toBeNull();
  });
});

describe("canonicalVersion", () => {
  it("prefers the extended or original mix, then the plain title, then edits", () => {
    const versions = [
      { title: "Where You Are (Radio Edit)", popularity: 70 },
      { title: "Where You Are", popularity: 50 },
      { title: "Where You Are - Extended Mix", popularity: 10 },
    ];
    expect(canonicalVersion(versions).title).toBe("Where You Are - Extended Mix");
    expect(canonicalVersion(versions.slice(0, 2)).title).toBe("Where You Are");
  });

  it("keeps the radio edit when it's the only version, the most popular copy on ties", () => {
    expect(canonicalVersion([{ title: "Song - Radio Edit", popularity: 3 }]).title).toBe("Song - Radio Edit");
    expect(canonicalVersion([{ title: "Song", popularity: 3 }, { title: "Song", popularity: 40 }]).popularity).toBe(40);
  });
});

describe("foldBpm", () => {
  it("fixes half- and double-time readings into the lane", () => {
    expect(foldBpm(64, "house")).toBe(128);
    expect(foldBpm(256, "tech house")).toBe(128);
    expect(foldBpm(66, "uk garage")).toBe(132);
    expect(foldBpm(124, "house")).toBe(124);
  });

  it("keeps off-lane club tempos and drops what isn't a club tempo", () => {
    expect(foldBpm(140, "house")).toBe(140);
    expect(foldBpm(174, "house")).toBeNull();
    expect(foldBpm(87, "afro house")).toBeNull();
  });

  it("leaves crowd-pleasers at their own tempo", () => {
    expect(foldBpm(90, "crowd")).toBe(90);
    expect(foldBpm(45, "crowd")).toBeNull();
  });
});

describe("consensus", () => {
  it("is high when two sources agree on BPM (±1) and Camelot key", () => {
    const c = consensus(
      [
        { source: "reccobeats", bpm: 125, camelot: "8A" },
        { source: "essentia", bpm: 125.6, camelot: "8A" },
      ],
      "house"
    );
    expect(c).toMatchObject({ bpm: 125, confidence: "high", disputed: false });
    expect(c.camelot?.label).toBe("8A");
    expect(c.keySources).toEqual(["reccobeats", "essentia"]);
  });

  it("counts a half-time reading as agreeing once folded", () => {
    const c = consensus(
      [
        { source: "reccobeats", bpm: 64, camelot: "4B" },
        { source: "essentia", bpm: 128, camelot: "4B" },
      ],
      "tech house"
    );
    expect(c).toMatchObject({ bpm: 128, confidence: "high" });
  });

  it("is low on a key split, keeping the higher-priority reading, and flags the dispute", () => {
    const c = consensus(
      [
        { source: "essentia", bpm: 124, camelot: "5A" },
        { source: "reccobeats", bpm: 124, camelot: "4B" },
        { source: "deezer", bpm: 124 },
      ],
      "house"
    );
    expect(c).toMatchObject({ bpm: 124, confidence: "low", disputed: true });
    expect(c.camelot?.label).toBe("4B");
    expect(c.bpmSources).toEqual(["reccobeats", "essentia", "deezer"]);
  });

  it("lets a tie-breaker settle a split", () => {
    const c = consensus(
      [
        { source: "reccobeats", bpm: 124, camelot: "4B" },
        { source: "essentia", bpm: 124, camelot: "5A" },
        { source: "soundnet", bpm: 124, camelot: "5A" },
      ],
      "house"
    );
    expect(c).toMatchObject({ confidence: "high" });
    expect(c.camelot?.label).toBe("5A");
  });

  it("needs the same two sources to agree on both BPM and key, not separate majorities", () => {
    const c = consensus(
      [
        { source: "reccobeats", bpm: 124, camelot: "4B" },
        { source: "essentia", bpm: 130, camelot: "4B" },
        { source: "deezer", bpm: 124 },
      ],
      "house"
    );
    expect(c).toMatchObject({ bpm: 124, bpmSources: ["reccobeats", "deezer"], keySources: ["reccobeats", "essentia"], confidence: "low" });
  });

  it("needs a second source: one reading alone is low; Deezer only votes on BPM", () => {
    expect(consensus([{ source: "reccobeats", bpm: 126, camelot: "9A" }], "house").confidence).toBe("low");
    const c = consensus(
      [
        { source: "reccobeats", bpm: 126, camelot: "9A" },
        { source: "deezer", bpm: 126 },
      ],
      "house"
    );
    expect(c).toMatchObject({ confidence: "low", bpmSources: ["reccobeats", "deezer"], keySources: ["reccobeats"] });
  });

  it("has no BPM when nothing folds into a club tempo", () => {
    expect(consensus([{ source: "reccobeats", bpm: 174, camelot: "1A" }], "house").bpm).toBeNull();
  });
});
