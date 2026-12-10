import { describe, expect, it } from "vitest";
import { parseMusicalKeyString } from "@/lib/camelot";
import { effectiveBpmDelta, keyCompatBetween, keyLabelOf, keyRelation, MIX_BADGES, mixBadge, type MixBadgeKind } from "@/lib/mix-badges";

const t = (bpm: number | null, camelot: string | null) => ({ bpm, camelot });
const kind = (fromBpm: number, fromKey: string, toBpm: number, toKey: string) =>
  mixBadge(t(fromBpm, fromKey), t(toBpm, toKey))?.kind;
const key = (label: string) => parseMusicalKeyString(label)!;

describe("keyRelation", () => {
  it.each([
    ["8A", "8A", "compatible"],
    ["8A", "8B", "compatible"],
    ["8A", "9A", "compatible"],
    ["8A", "7A", "compatible"],
    ["12B", "1B", "compatible"],
    ["8A", "9B", "adjacent"],
    ["8A", "7B", "adjacent"],
    ["8A", "10A", "adjacent"],
    ["8A", "6B", "adjacent"],
    ["8A", "11A", "clash"],
    ["8A", "2B", "clash"],
  ])("%s → %s is %s", (a, b, relation) => expect(keyRelation(key(a), key(b))).toBe(relation));
});

describe("effectiveBpmDelta", () => {
  it("is the plain difference, rounded to 0.1", () => {
    expect(effectiveBpmDelta(124, 126)).toBe(2);
    expect(effectiveBpmDelta(124, 121.04)).toBe(-3);
    expect(effectiveBpmDelta(122.4, 125.66)).toBe(3.3);
  });
  it("matches half and double time", () => {
    expect(effectiveBpmDelta(128, 64)).toBe(0);
    expect(effectiveBpmDelta(64, 130)).toBe(1);
    expect(effectiveBpmDelta(140, 72)).toBe(4);
  });
});

describe("mixBadge — every rule in the table", () => {
  const cases: [string, number, string, number, string, MixBadgeKind][] = [
    // |Δ| < 3
    ["small change, same key", 124, "8A", 126, "8A", "smooth_mix"],
    ["small change, relative key", 124, "8A", 122, "8B", "smooth_mix"],
    ["small change, +1 on the wheel", 124, "8A", 124, "9A", "smooth_mix"],
    ["2.9 up still counts as small", 124, "8A", 126.9, "8A", "smooth_mix"],
    ["small change, diagonal key", 124, "8A", 125, "9B", "subtle_shift"],
    ["small change, two steps round", 124, "8A", 123, "10A", "subtle_shift"],
    ["small change, clash", 124, "8A", 124, "2B", "hard_transition"],
    // +3 ≤ Δ < +6
    ["exactly +3, compatible", 122, "8A", 125, "9A", "building_energy"],
    ["+5.9, compatible", 122, "8A", 127.9, "8B", "building_energy"],
    ["+4, adjacent", 122, "8A", 126, "9B", "energy_push"],
    ["+4, clash", 122, "8A", 126, "3A", "hard_transition"],
    // −6 < Δ ≤ −3
    ["exactly −3, compatible", 126, "8A", 123, "8A", "wind_down"],
    ["−5, adjacent", 126, "8A", 121, "7B", "wind_down"],
    ["−4, clash", 126, "8A", 122, "2A", "hard_transition"],
    // ≥ 6 either way
    ["exactly +6, compatible", 122, "8A", 128, "8A", "hard_transition"],
    ["+10, adjacent", 120, "8A", 130, "9B", "hard_transition"],
    ["exactly −6, compatible key (the drop is the only change)", 130, "8A", 124, "8A", "energy_drop"],
    ["−12, relative key", 134, "5A", 122, "5B", "energy_drop"],
    ["−8, adjacent key", 130, "8A", 122, "9B", "hard_transition"],
    ["−8, clash", 130, "8A", 122, "1B", "hard_transition"],
    // half time
    ["half-time listing of the same tempo", 128, "8A", 64, "8A", "smooth_mix"],
  ];

  it.each(cases)("%s", (_name, fromBpm, fromKey, toBpm, toKey, expected) => {
    expect(kind(fromBpm, fromKey, toBpm, toKey)).toBe(expected);
  });

  it("carries label, tone, delta, relation and a tooltip", () => {
    expect(mixBadge(t(122, "8A"), t(126, "9A"))).toEqual({
      kind: "building_energy",
      label: "Building Energy",
      tone: "good",
      bpmDelta: 4,
      keyRelation: "compatible",
      tooltip: `+4 BPM · 8A → 9A · Building Energy: ${MIX_BADGES.building_energy.description}`,
    });
    expect(mixBadge(t(126, "8A"), t(126, "8A"))?.tooltip).toMatch(/^±0 BPM · 8A → 8A · Smooth Mix/);
    expect(mixBadge(t(130, "8A"), t(124, "8A"))?.tooltip).toMatch(/^−6 BPM/);
  });

  it("reads musical keys and parsed keys when there's no Camelot label", () => {
    expect(mixBadge({ bpm: 124, camelot: null, musical_key: "Am" }, { bpm: 124, camelot: key("8B") })?.kind).toBe("smooth_mix");
  });

  it("gives no badge without BPM and key on both sides", () => {
    expect(mixBadge(t(null, "8A"), t(124, "8A"))).toBeNull();
    expect(mixBadge(t(124, "8A"), t(124, null))).toBeNull();
    expect(mixBadge(t(124, "8A"), t(124, "not a key"))).toBeNull();
  });

  it("has one entry per kind with a tone", () => {
    expect(Object.keys(MIX_BADGES).sort()).toEqual(
      ["building_energy", "energy_drop", "energy_push", "hard_transition", "smooth_mix", "subtle_shift", "wind_down"]
    );
  });
});

describe("badge wiring: every surface's track shape", () => {
  const setRow = (bpm: number | null, camelot_label: string | null, musical_key: string | null = null) => ({ bpm, camelot_label, musical_key });

  it("reads Set Planner rows (camelot_label, else musical_key) the same as pool tracks (camelot)", () => {
    expect(mixBadge(setRow(124, "8A"), setRow(126, "9A"))?.kind).toBe(mixBadge(t(124, "8A"), t(126, "9A"))?.kind);
    expect(mixBadge(setRow(124, null, "Am"), setRow(124, null, "C"))?.kind).toBe("smooth_mix");
    expect(mixBadge(setRow(124, "8A"), t(131, "8A"))?.kind).toBe("hard_transition");
    expect(mixBadge(setRow(null, "8A"), setRow(124, "8A"))).toBeNull();
  });

  it("replaces the old BPM-only labels: a clash is Hard Transition whatever the tempo, a 6 BPM drop on a matching key is Energy Drop", () => {
    expect(mixBadge(setRow(124, "8A"), setRow(124, "2A"))?.label).toBe("Hard Transition");
    expect(mixBadge(setRow(128, "8A"), setRow(120, "8B"))?.label).toBe("Energy Drop");
    expect(mixBadge(setRow(124, "8A"), setRow(120, "9A"))?.label).toBe("Wind Down");
  });

  it("keyCompatBetween tints Camelot badges from the keys alone (no BPM needed)", () => {
    expect(keyCompatBetween(setRow(null, "8A"), setRow(null, "9A"))?.type).toBe("energy_boost");
    expect(keyCompatBetween(setRow(124, "8A"), t(124, "8B"))?.type).toBe("relative");
    expect(keyCompatBetween(setRow(124, null), setRow(124, "8A"))).toBeNull();
  });
});

describe("keyLabelOf", () => {
  it("labels a track's key the way the badge reads it, a musical key included, so the badge never shows a blank end", () => {
    expect(keyLabelOf({ bpm: 124, camelot: "8A" })).toBe("8A");
    expect(keyLabelOf({ bpm: 124, camelot_label: "9B" })).toBe("9B");
    expect(keyLabelOf({ bpm: 124, musical_key: "A minor" })).toBe("8A");
    expect(keyLabelOf({ bpm: 124 })).toBeNull();
    const badge = mixBadge({ bpm: 124, musical_key: "A minor" }, { bpm: 124, camelot: "8A" });
    expect(badge).not.toBeNull();
    expect(badge!.tooltip).toContain(`${keyLabelOf({ bpm: 124, musical_key: "A minor" })} → 8A`);
  });
});
