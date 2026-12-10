import { describe, expect, it } from "vitest";
import { assessConfidence, providerLabel, type Reading } from "@/lib/dig/confidence";

const provider = (label: string, bpm: number | null, camelot: string | null): Reading => ({ kind: "provider", label, bpm, camelot });
const web = (label: string, bpm: number | null, camelot: string | null): Reading => ({ kind: "web", label, bpm, camelot });

describe("assessConfidence", () => {
  it("high: a provider and the web agree on both", () => {
    const c = assessConfidence([provider("ReccoBeats", 124, "8A"), web("Beatport", 124, "Am")]);
    expect(c).toMatchObject({ level: "high", score: 1, bpm: 124, camelot: "8A", bpmFrom: "ReccoBeats", keyFrom: "ReccoBeats", fromProvider: true });
    expect(c.checks).toEqual([{ label: "Beatport", kind: "web", bpm: "agree", key: "agree", said: { bpm: 124, camelot: "8A" } }]);
    expect(c.reason).toBe("ReccoBeats: 124 BPM, 8A. Beatport agrees.");
  });

  it("high: a half-time web listing is the same tempo", () => {
    const c = assessConfidence([provider("ReccoBeats", 134, "6A"), web("Beatport", 67, "6A")]);
    expect(c).toMatchObject({ level: "high", score: 0.95 });
    expect(c.reason).toBe("ReccoBeats: 134 BPM, 6A. Beatport lists it at 67 BPM (half/double time).");
  });

  it("medium: a provider on its own", () => {
    const c = assessConfidence([provider("GetSongBPM", 126, "7A")]);
    expect(c).toMatchObject({ level: "medium", score: 0.5 });
    expect(c.reason).toBe("GetSongBPM: 126 BPM, 7A. No second source to confirm it.");
  });

  it("medium: relative key or a BPM within 3", () => {
    expect(assessConfidence([provider("ReccoBeats", 124, "8B"), web("Beatport", 124, "8A")])).toMatchObject({ level: "medium", score: 0.85 });
    const near = assessConfidence([provider("ReccoBeats", 126, "7A"), provider("GetSongBPM", 124, "7A")]);
    expect(near).toMatchObject({ level: "medium", score: 0.85 });
    expect(near.reason).toBe("ReccoBeats: 126 BPM, 7A. GetSongBPM says 124 BPM.");
  });

  it("low: a clashing key from another source", () => {
    const c = assessConfidence([provider("ReccoBeats", 122, "8A"), web("Traxsource", 122, "2B")]);
    expect(c).toMatchObject({ level: "low", score: 0.45 });
    expect(c.reason).toBe("ReccoBeats: 122 BPM, 8A. Traxsource says 2B.");
  });

  it("mixed: one source agrees, another disagrees", () => {
    const c = assessConfidence([provider("ReccoBeats", 124, "9A"), web("Beatport", 124, "9A"), provider("GetSongBPM", 124, "11A")]);
    expect(c).toMatchObject({ level: "medium", score: 0.85 });
    expect(c.reason).toBe("ReccoBeats: 124 BPM, 9A. Beatport agrees. GetSongBPM says 11A.");
  });

  it("web only: medium when two web sources agree, low with one", () => {
    const two = assessConfidence([web("Beatport", 122, "8A"), web("Traxsource", 122, "8A")]);
    expect(two).toMatchObject({ level: "medium", score: 0.75, fromProvider: false, bpmFrom: "Beatport" });
    expect(two.reason).toBe("Web only: 122 BPM, 8A from Beatport; no MixInKey provider knows it yet. Traxsource agrees.");
    expect(assessConfidence([web("Beatport", 122, "8A")])).toMatchObject({ level: "low", score: 0.25 });
  });

  it("web only: one page cited by several searches is still one source", () => {
    // Three search angles quoting the same Beatport page used to read as three agreeing sources (0.75, medium).
    expect(assessConfidence([web("Beatport", 122, "8A"), web("Beatport", 122, "8A"), web("Beatport", 122, "8A")])).toMatchObject({ level: "low", score: 0.25 });
  });

  it("web only: the most-cited value wins", () => {
    const c = assessConfidence([web("A", 120, "5A"), web("B", 122, "5A"), web("C", 122, "5A")]);
    expect(c).toMatchObject({ bpm: 122, bpmFrom: "B", camelot: "5A", keyFrom: "A" });
  });

  it("splits BPM and key across providers, and falls back to the web per dimension", () => {
    const c = assessConfidence([provider("SoundNet", 128, null), web("Beatport", 128, "4A")]);
    expect(c).toMatchObject({ bpm: 128, camelot: "4A", bpmFrom: "SoundNet", keyFrom: "Beatport", level: "medium", score: 0.65 });
    expect(c.reason).toBe("SoundNet (BPM) and Beatport (key): 128 BPM, 4A. Beatport agrees.");
  });

  it("nothing known", () => {
    expect(assessConfidence([web("Beatport", null, null)])).toMatchObject({
      level: "low",
      score: 0,
      bpm: null,
      camelot: null,
      reason: "No BPM or key from any source yet.",
    });
    expect(assessConfidence([])).toMatchObject({ level: "low", checks: [] });
  });

  it("ignores unparseable keys", () => {
    const c = assessConfidence([provider("ReccoBeats", 124, "8A"), web("Beatport", null, "H minor")]);
    expect(c.checks).toEqual([]);
    expect(c.level).toBe("medium");
  });

  it("labels providers", () => {
    expect(providerLabel("reccobeats")).toBe("ReccoBeats");
    expect(providerLabel("getsongbpm")).toBe("GetSongBPM");
    expect(providerLabel("Beatport")).toBe("Beatport");
  });
});
