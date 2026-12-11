import { describe, expect, it } from "vitest";
import { DEFAULT_THRESHOLDS, clockMinutes, formatClock, pacingAlerts, parseThresholds, type PacingTrack } from "@/lib/plan/pacing";

const MIN = 60_000;
const t = (name: string, bpm: number | null, camelot: string | null, minutes = 6): PacingTrack => ({ name, bpm, camelot, duration_ms: minutes * MIN });
const kinds = (tracks: PacingTrack[], options?: Parameters<typeof pacingAlerts>[1]) => pacingAlerts(tracks, options).map((a) => a.kind);

/** Warm-up at 120–123 around 8A–11A, a 5-track peak at 130–131 in 4A–7A, then a comedown. */
const SET: PacingTrack[] = [
  t("Warm 1", 120, "8A"),
  t("Warm 2", 121, "9A"),
  t("Warm 3", 123, "10A"),
  t("Warm 4", 123, "11A"),
  t("Peak 1", 130, "4A"),
  t("Peak 2", 131, "5A"),
  t("Peak 3", 131, "6A"),
  t("Peak 4", 130, "7A"),
  t("Peak 5", 131, "6A"),
  t("Down 1", 124, "8A"),
  t("Down 2", 122, "8A"),
];

describe("set fatigue", () => {
  it("flags more than 15 minutes of peak-energy tracks in a row", () => {
    const [alert] = pacingAlerts(SET).filter((a) => a.kind === "set");
    expect(alert).toMatchObject({ from: 4, to: 8, severity: "warn", title: "30 min at peak" });
    expect(alert.detail).toMatch(/#5–#9 stay at peak energy \(129\+ BPM\) for 30 min, over your 15/);
  });

  it("suggests moving a calmer track in from elsewhere, into the middle of the run", () => {
    const [alert] = pacingAlerts(SET).filter((a) => a.kind === "set");
    if (alert.fix?.kind !== "move") throw new Error("expected a move");
    const { from, to, label } = alert.fix;
    expect(SET[from].bpm).toBeLessThan(129);
    expect(label).toMatch(/^Move #\d+ .+ in as a breather$/);
    const moved = [...SET];
    moved.splice(to, 0, ...moved.splice(from, 1));
    expect([moved[to - 1].name, moved[to + 1].name].every((name) => name.startsWith("Peak"))).toBe(true);
    // The 30-minute run is split; the longer half (18 min) still flags, one breather at a time.
    expect(pacingAlerts(moved).filter((a) => a.kind === "set").map((a) => a.title)).toEqual(["18 min at peak"]);
  });

  it("stays quiet at exactly the threshold and honours a custom one", () => {
    const peakOnly = [t("a", 120, "8A"), t("b", 130, "8A", 7.5), t("c", 131, "9A", 7.5)];
    expect(kinds(peakOnly)).not.toContain("set");
    expect(kinds(peakOnly, { thresholds: { ...DEFAULT_THRESHOLDS, peakMinutes: 10 } })).toContain("set");
  });

  it("a set that barely moves has no peak, so no set fatigue", () => {
    expect(kinds(Array.from({ length: 6 }, (_, i) => t(`f${i}`, 124, i % 2 ? "8A" : "3B")))).not.toContain("set");
  });

  it("says what kind of track breaks the run (for searching the pool)", () => {
    const [alert] = pacingAlerts(SET).filter((a) => a.kind === "set");
    expect(alert.contrast?.({ bpm: 122, camelot: "8A" })).toBe(true);
    expect(alert.contrast?.({ bpm: 130, camelot: "8A" })).toBe(false);
    expect(alert.contrast?.({ bpm: null, camelot: "8A" })).toBe(false);
  });

  it("offers gap filling when the set has no calmer track to move", () => {
    const allPeak = [t("a", 120, "8A", 1), ...Array.from({ length: 4 }, (_, i) => t(`p${i}`, 130, "8A"))];
    const [alert] = pacingAlerts(allPeak).filter((a) => a.kind === "set");
    expect(alert.fix).toMatchObject({ kind: "move", from: 0 });
    const noCalm = [...Array.from({ length: 4 }, (_, i) => t(`p${i}`, 130 + (i % 2), "8A")), t("z", 129, "9A", 1)];
    const [gap] = pacingAlerts(noCalm, { thresholds: { ...DEFAULT_THRESHOLDS, peakMinutes: 10 } }).filter((a) => a.kind === "set");
    expect(gap.fix).toEqual({ kind: "gap_fill", label: "Find a breather in the pool", index: 2 });
  });
});

describe("BPM fatigue", () => {
  it("flags more than 30 minutes within ±2 BPM", () => {
    const flat = Array.from({ length: 6 }, (_, i) => t(`f${i}`, 124 + (i % 3), i % 2 ? "8A" : "3B"));
    const [alert] = pacingAlerts(flat).filter((a) => a.kind === "bpm");
    expect(alert).toMatchObject({ from: 0, to: 5, title: "36 min at 124–126 BPM" });
    expect(alert.fix).toEqual({ kind: "gap_fill", label: "Find a tempo change in the pool", index: 3 });
  });

  it("a run breaks at a tempo change or a missing BPM", () => {
    const broken = [...Array.from({ length: 3 }, (_, i) => t(`a${i}`, 124, "8A")), t("x", null, "8A"), ...Array.from({ length: 3 }, (_, i) => t(`b${i}`, 124, "8A"))];
    expect(kinds(broken)).not.toContain("bpm");
  });

  it("live (trailing): a long run that ends at the last track is reported even where it overlaps an earlier one", () => {
    // 120–124 for 30+ min, then 124–128 for 30+ min ending now: the second run overlaps the first at the 124s.
    const played = [120, 122, 124, 124, 124, 124, 126, 128, 128, 126, 128].map((bpm, i) => t(`p${i}`, bpm, "8A"));
    const window = { ...DEFAULT_THRESHOLDS, keyMinutes: 999, setMinutes: 999 };
    const last = played.length - 1;
    expect(pacingAlerts(played, { thresholds: window }).some((a) => a.kind === "bpm" && a.to === last)).toBe(false);
    const live = pacingAlerts(played, { thresholds: window, trailing: true }).filter((a) => a.kind === "bpm" && a.to === last);
    expect(live).toHaveLength(1);
    expect(live[0].from).toBeLessThan(last - 3);
  });

  it("live (trailing): the run ending at the last track is the longest one, not the forward scan's shorter tail", () => {
    // 120s then 124s (one forward run), then 126–128 to the end: the forward scan's last run starts at the 126s,
    // but the longest run ending now reaches back into the 124s.
    const played = [120, 120, 120, 120, 120, 124, 124, 124, 124, 126, 128, 128, 126, 128, 128].map((bpm, i) => t(`p${i}`, bpm, "8A"));
    const window = { ...DEFAULT_THRESHOLDS, keyMinutes: 999, setMinutes: 999 };
    const last = played.length - 1;
    const forward = pacingAlerts(played, { thresholds: window }).find((a) => a.kind === "bpm" && a.to === last);
    expect(forward?.from).toBe(9);
    const live = pacingAlerts(played, { thresholds: window, trailing: true }).filter((a) => a.kind === "bpm" && a.to === last);
    expect(live).toHaveLength(1);
    expect(live[0].from).toBe(5);
  });

  it("a suggested tempo change actually breaks the run (the same span limit detection uses)", () => {
    const flat = Array.from({ length: 6 }, (_, i) => t(`f${i}`, 120, "8A"));
    const [alert] = pacingAlerts(flat).filter((a) => a.kind === "bpm");
    // ±2 BPM means a 4 BPM span: 123 would still sit inside it, 125 wouldn't.
    expect(alert.contrast?.({ bpm: 123, camelot: "8A" })).toBe(false);
    expect(alert.contrast?.({ bpm: 125, camelot: "8A" })).toBe(true);
    expect(alert.contrast?.({ bpm: 115, camelot: "8A" })).toBe(true);
  });

  it("a wider window catches more", () => {
    expect(kinds(SET.slice(0, 4).concat(SET.slice(9)), { thresholds: { ...DEFAULT_THRESHOLDS, bpmWindow: 2, bpmMinutes: 20 } })).toContain("bpm");
  });
});

describe("key fatigue", () => {
  it("flags more than 25 minutes in one area of the wheel, with a key change to move in", () => {
    const stuck = [t("k1", 120, "8A"), t("k2", 121, "9A"), t("k3", 122, "8B"), t("k4", 124, "9B"), t("k5", 126, "8A"), t("out", 128, "3A")];
    const [alert] = pacingAlerts(stuck).filter((a) => a.kind === "key");
    expect(alert).toMatchObject({ from: 0, to: 4, title: "30 min around 8/9" });
    expect(alert.fix).toMatchObject({ kind: "move", from: 5 });
  });

  it("wraps around the wheel (12 and 1 are neighbours)", () => {
    const wrap = [t("a", 120, "12A"), t("b", 121, "1A"), t("c", 122, "12B"), t("d", 123, "1B"), t("e", 124, "12A")];
    expect(pacingAlerts(wrap).find((a) => a.kind === "key")?.title).toBe("30 min around 1/12");
  });

  it("a key span of 0 means one number", () => {
    const one = Array.from({ length: 5 }, (_, i) => t(`o${i}`, 120 + i * 3, i % 2 ? "8A" : "8B"));
    expect(kinds(one, { thresholds: { ...DEFAULT_THRESHOLDS, keySpan: 0 } })).toContain("key");
    expect(kinds(SET, { thresholds: { ...DEFAULT_THRESHOLDS, keySpan: 0 } })).not.toContain("key");
  });
});

describe("time awareness", () => {
  const gig = { start_time: "22:00", end_time: "02:00", peak_time: "00:30" };

  it("says where the peak lands against the planned peak hour, and offers a reorder", () => {
    const alert = pacingAlerts(SET, { gig }).find((a) => a.id === "time-peak")!;
    // The peak (#5–#9) runs 24–54 min into a set starting 22:00: it lands at 22:39.
    expect(alert).toMatchObject({ severity: "warn", title: "Peak 111 min early" });
    expect(alert.detail).toMatch(/22:39.*the set ends at 23:06|The set ends at 23:06, before the planned peak at 00:30; its peak lands at 22:39/);
    expect(alert.fix).toEqual({ kind: "reorder", label: "Reorder to peak at the end", peakAt: 1 });
  });

  it("is reassuring when the peak lands within the tolerance", () => {
    const alert = pacingAlerts(SET, { gig: { start_time: "22:00", end_time: "23:30", peak_time: "22:45" } }).find((a) => a.id === "time-peak")!;
    expect(alert).toMatchObject({ severity: "ok", title: "Peak at 22:39, on time", fix: null });
  });

  it("asks for a reorder to the peak hour when it's inside the set", () => {
    const alert = pacingAlerts(SET, { gig: { start_time: "22:00", end_time: null, peak_time: "23:00" } }).find((a) => a.id === "time-peak")!;
    expect(alert.title).toBe("Peak 21 min early");
    expect(alert.fix).toMatchObject({ kind: "reorder", label: "Reorder to peak at 23:00" });
    if (alert.fix?.kind === "reorder") expect(alert.fix.peakAt).toBeCloseTo(60 / 66, 5);
  });

  it("without a peak hour, it just says when the peak lands", () => {
    expect(pacingAlerts(SET, { gig: { start_time: "21:00", end_time: null, peak_time: null } }).find((a) => a.id === "time-peak")).toMatchObject({ severity: "ok", title: "Peak at 21:39" });
  });

  it("flags a set that runs past the end and jumps to the first track past it", () => {
    const alert = pacingAlerts(SET, { gig: { start_time: "22:00", end_time: "22:45", peak_time: null } }).find((a) => a.id === "time-end")!;
    expect(alert).toMatchObject({ severity: "warn", title: "21 min over", from: 8, fix: { kind: "jump", index: 8 } });
  });

  it("handles a slot past midnight and no gig times at all", () => {
    expect(pacingAlerts(SET, { gig: { start_time: "23:30", end_time: "01:30", peak_time: null } }).find((a) => a.id === "time-end")).toBeUndefined();
    expect(pacingAlerts(SET, { gig: { start_time: "23:30", end_time: "00:30", peak_time: null } }).find((a) => a.id === "time-end")?.title).toBe("6 min over");
    // One track can already overrun a short slot: the panel shows it for a one-track set too.
    expect(pacingAlerts([t("Long mix", 124, "8A", 75)], { gig: { start_time: "22:00", end_time: "23:00", peak_time: null } }).find((a) => a.id === "time-end")).toBeDefined();
    expect(kinds(SET, { gig: { start_time: null, end_time: "02:00", peak_time: "00:30" } })).not.toContain("time");
    expect(kinds(SET)).not.toContain("time");
  });
});

describe("helpers", () => {
  it("parses stored thresholds, clamping and stepping each value", () => {
    expect(parseThresholds(null)).toEqual(DEFAULT_THRESHOLDS);
    expect(parseThresholds({ peakMinutes: 12, bpmWindow: 9, keySpan: -1, junk: 1, keyMinutes: "x" })).toEqual({
      ...DEFAULT_THRESHOLDS,
      peakMinutes: 10,
      bpmWindow: 5,
      keySpan: 0,
    });
  });

  it("reads and formats the venue clock", () => {
    expect(clockMinutes("22:30")).toBe(1350);
    expect(clockMinutes("22:30:00")).toBe(1350);
    expect(clockMinutes("25:00")).toBeNull();
    expect(clockMinutes(null)).toBeNull();
    expect(formatClock(1350 + 120)).toBe("00:30");
    expect(formatClock(-30)).toBe("23:30");
  });

  it("an empty set has no alerts", () => {
    expect(pacingAlerts([], { gig: { start_time: "22:00", end_time: "23:00", peak_time: "22:30" } })).toEqual([]);
  });

  it("unknown durations count as 6 minutes", () => {
    const tracks = Array.from({ length: 3 }, (_, i) => ({ name: `n${i}`, bpm: 130 + i, camelot: "8A" }));
    const alert = pacingAlerts([{ name: "w", bpm: 120, camelot: "8A" }, ...tracks], { thresholds: { ...DEFAULT_THRESHOLDS, peakMinutes: 10 } }).find((a) => a.kind === "set");
    expect(alert?.title).toBe("18 min at peak");
  });
});
