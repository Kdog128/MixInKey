import { describe, expect, it } from "vitest";
import { getCamelotKey, getKeyCompatibility, parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";
import {
  ENERGY_MOVES,
  MAX_KEY_SHIFT,
  MIXABLE_KEY_SCORE,
  describeBeatmatchDrift,
  describeFaderMove,
  describeKeyShift,
  faderPercent,
  formatPercent,
  formatSemitones,
  getEnergyMoves,
  keysClash,
  semitonesBetween,
  shiftKey,
  stepKey,
  suggestKeyShift,
  tempoSemitones,
  transitionKeyShift,
} from "@/lib/key-shift";

const key = (label: string) => parseMusicalKeyString(label)!;
const mod12 = (n: number) => ((n % 12) + 12) % 12;
const SHIFTS = Array.from({ length: 25 }, (_, i) => i - 12);

const ALL_KEYS: Array<{ pitch: number; mode: number; key: CamelotKey }> = [];
for (let pitch = 0; pitch < 12; pitch++) {
  for (const mode of [0, 1]) ALL_KEYS.push({ pitch, mode, key: getCamelotKey(pitch, mode)! });
}
const PAIRS = ALL_KEYS.flatMap((a) => ALL_KEYS.map((b) => [a.key, b.key] as const));

describe("shiftKey", () => {
  it("matches the pitch-class table for every key and every shift from −12 to +12", () => {
    for (const { pitch, mode, key: k } of ALL_KEYS) {
      for (const s of SHIFTS) {
        expect(shiftKey(k, s).label).toBe(getCamelotKey(mod12(pitch + s), mode)!.label);
      }
    }
  });

  it("moves 7 steps per semitone, so ±2 semitones is ±2 steps", () => {
    expect(shiftKey(key("8A"), 1).label).toBe("3A"); // Am → Bbm
    expect(shiftKey(key("8A"), -1).label).toBe("1A"); // Am → G#m
    expect(shiftKey(key("8A"), 2).label).toBe("10A"); // Am → Bm
    expect(shiftKey(key("8B"), -2).label).toBe("6B"); // C → Bb
    expect(shiftKey(key("4A"), 12).label).toBe("4A");
  });
});

describe("stepKey", () => {
  it("wraps round the wheel and keeps the letter for every key and step", () => {
    for (const { key: k } of ALL_KEYS) {
      for (const steps of SHIFTS) {
        const moved = stepKey(k, steps);
        expect(moved.letter).toBe(k.letter);
        expect(moved.number).toBe(mod12(k.number - 1 + steps) + 1);
      }
    }
    expect(stepKey(key("12A"), 1).label).toBe("1A");
    expect(stepKey(key("1B"), -1).label).toBe("12B");
  });
});

describe("semitonesBetween", () => {
  it("finds the shift in −5…+6 for every same-letter pair and null across letters", () => {
    for (const [from, to] of PAIRS) {
      const s = semitonesBetween(from, to);
      if (from.letter !== to.letter) {
        expect(s).toBeNull();
        continue;
      }
      expect(s).not.toBeNull();
      expect(s!).toBeGreaterThanOrEqual(-5);
      expect(s!).toBeLessThanOrEqual(6);
      expect(shiftKey(from, s!).label).toBe(to.label);
    }
  });
});

describe("faderPercent and tempoSemitones", () => {
  it("converts semitones to pitch-fader percent with key lock off", () => {
    expect(faderPercent(0)).toBe(0);
    expect(faderPercent(12)).toBeCloseTo(100);
    expect(faderPercent(-12)).toBeCloseTo(-50);
    expect(faderPercent(1)).toBeCloseTo(5.946, 3);
    expect(faderPercent(-1)).toBeCloseTo(-5.613, 3);
    expect(faderPercent(2)).toBeCloseTo(12.246, 3);
    expect(faderPercent(-2)).toBeCloseTo(-10.91, 3);
  });

  it("round-trips through tempoSemitones for every shift", () => {
    for (const s of SHIFTS) {
      expect(tempoSemitones(124, 124 * (1 + faderPercent(s) / 100))).toBeCloseTo(s, 9);
    }
  });

  it("measures how far beatmatching drags the key with key lock off", () => {
    expect(tempoSemitones(128, 124)).toBeCloseTo(-0.55, 2);
    expect(tempoSemitones(124, 124)).toBe(0);
  });
});

describe("suggestKeyShift", () => {
  it("returns the smallest mixing shift for every ordered pair (brute-force oracle)", () => {
    for (const [from, to] of PAIRS) {
      const shift = suggestKeyShift(from, to);
      if (!keysClash(from, to)) {
        expect(shift).toBeNull();
        continue;
      }
      const working = SHIFTS.filter(
        (s) =>
          s !== 0 &&
          Math.abs(s) <= MAX_KEY_SHIFT &&
          getKeyCompatibility(from, shiftKey(to, s)).score >= MIXABLE_KEY_SCORE
      );
      if (working.length === 0) {
        expect(shift).toBeNull();
        continue;
      }
      const smallest = Math.min(...working.map(Math.abs));
      expect(shift).not.toBeNull();
      expect(Math.abs(shift!.semitones)).toBe(smallest);
      expect(shift!.key.label).toBe(shiftKey(to, shift!.semitones).label);
      expect(shift!.compat).toEqual(getKeyCompatibility(from, shift!.key));
      expect(shift!.compat.score).toBeGreaterThanOrEqual(MIXABLE_KEY_SCORE);
      // The other direction at the same size never gives a better blend.
      const other = -shift!.semitones;
      if (working.includes(other)) {
        expect(getKeyCompatibility(from, shiftKey(to, other)).score).toBeLessThanOrEqual(
          shift!.compat.score
        );
      }
    }
  });

  it("fixes every same-letter clash within ±2 semitones", () => {
    for (const [from, to] of PAIRS) {
      if (from.letter !== to.letter || !keysClash(from, to)) continue;
      expect(Math.abs(suggestKeyShift(from, to)!.semitones)).toBeLessThanOrEqual(2);
    }
  });

  it("fixes a cross-letter clash only when the relative key is in reach", () => {
    for (const [from, to] of PAIRS) {
      if (from.letter === to.letter || !keysClash(from, to)) continue;
      const toRelative = semitonesBetween(to, key(`${from.number}${to.letter}`))!;
      const shift = suggestKeyShift(from, to);
      if (Math.abs(toRelative) <= MAX_KEY_SHIFT) {
        expect(shift!.semitones).toBe(toRelative);
        expect(shift!.compat.type).toBe("relative");
      } else {
        expect(shift).toBeNull();
      }
    }
  });

  it.each([
    // [outgoing, incoming, semitones, shifted key, result]
    ["4A", "10A", 1, "5A", "energy_boost"], // the brief's example
    ["8A", "10A", -2, "8A", "perfect"], // a +2 jump undone
    ["8A", "3A", -1, "8A", "perfect"], // a semitone apart
    ["8A", "3B", -1, "8B", "relative"],
    ["8B", "2B", 1, "9B", "energy_boost"], // tritone: up beats down at the same size
    ["5A", "12A", -1, "5A", "perfect"],
  ] as const)("%s → %s: shift %i to %s (%s)", (from, to, semitones, shifted, type) => {
    const shift = suggestKeyShift(key(from), key(to))!;
    expect(shift.semitones).toBe(semitones);
    expect(shift.key.label).toBe(shifted);
    expect(shift.compat.type).toBe(type);
  });

  it.each([
    ["8A", "9B"], // diagonal: relative is 5 semitones away
    ["8A", "2B"],
    ["1B", "9A"],
  ])("%s → %s has no shift within ±3", (from, to) => {
    expect(suggestKeyShift(key(from), key(to))).toBeNull();
  });

  it("never suggests anything for keys that already mix", () => {
    for (const pair of [["8A", "8A"], ["8A", "8B"], ["8A", "9A"], ["8A", "7A"]]) {
      expect(suggestKeyShift(key(pair[0]), key(pair[1]))).toBeNull();
    }
  });

  it("respects a custom maximum", () => {
    expect(suggestKeyShift(key("8A"), key("10A"), null, 1)).toBeNull();
    expect(suggestKeyShift(key("8A"), key("3B"), null, 0)).toBeNull();
  });

  it("carries the key-lock-off tempo cost", () => {
    const up = suggestKeyShift(key("4A"), key("10A"), 124)!;
    expect(up.faderPercent).toBeCloseTo(5.946, 3);
    expect(up.faderBpm).toBeCloseTo(131.37, 2);
    expect(up.tempoRange).toBe(6);
    const down = suggestKeyShift(key("8A"), key("10A"), 124)!;
    expect(down.faderPercent).toBeCloseTo(-10.91, 3);
    expect(down.tempoRange).toBe(16);
    expect(suggestKeyShift(key("4A"), key("10A"))!.faderBpm).toBeNull();
  });
});

describe("getEnergyMoves", () => {
  it("lands each reachable move on its target for every pair", () => {
    for (const [from, to] of PAIRS) {
      const moves = getEnergyMoves(from, to, 126);
      expect(moves.map((m) => m.steps)).toEqual(ENERGY_MOVES.map((m) => m.steps));
      for (const move of moves) {
        expect(move.target.label).toBe(stepKey(from, move.steps).label);
        const s = semitonesBetween(to, move.target);
        if (s == null || Math.abs(s) > MAX_KEY_SHIFT) {
          expect(move.shift).toBeNull();
          continue;
        }
        expect(move.shift!.semitones).toBe(s);
        expect(move.shift!.key.label).toBe(move.target.label);
      }
    }
  });

  it("reports a +2 jump as two semitones up from a matching key", () => {
    const jump = getEnergyMoves(key("8A"), key("8A")).find((m) => m.steps === 2)!;
    expect(jump.target.label).toBe("10A");
    expect(jump.shift!.semitones).toBe(2);
  });

  it("reports a move the incoming track already makes as a zero shift", () => {
    const jump = getEnergyMoves(key("8A"), key("10A")).find((m) => m.steps === 2)!;
    expect(jump.shift!.semitones).toBe(0);
    expect(jump.shift!.faderPercent).toBe(0);
  });

  it("puts every move out of reach across letters", () => {
    expect(getEnergyMoves(key("8A"), key("8B")).every((m) => m.shift === null)).toBe(true);
  });
});

describe("transitionKeyShift", () => {
  it("reads Camelot labels first, then musical keys", () => {
    const viaLabel = transitionKeyShift(
      { bpm: 124, camelot_label: "4A" },
      { bpm: 126, camelot_label: "10A", musical_key: "C" }
    )!;
    expect(viaLabel.from.label).toBe("4A");
    expect(viaLabel.shift.key.label).toBe("5A");
    expect(viaLabel.shift.faderBpm).toBeCloseTo(126 * 2 ** (1 / 12), 6);

    const viaKey = transitionKeyShift(
      { bpm: 124, camelot_label: null, musical_key: "Fm" },
      { bpm: null, camelot_label: null, musical_key: "Bm" }
    )!;
    expect(viaKey.from.label).toBe("4A");
    expect(viaKey.shift.semitones).toBe(1);
    expect(viaKey.shift.faderBpm).toBeNull();
  });

  it("is null when a key is missing or the keys already mix", () => {
    expect(transitionKeyShift({ bpm: 124, camelot_label: null }, { bpm: 124, camelot_label: "8A" })).toBeNull();
    expect(transitionKeyShift({ bpm: 124, camelot_label: "8A" }, { bpm: 124, camelot_label: "9A" })).toBeNull();
  });
});

describe("copy", () => {
  it("formats signed values with a true minus sign", () => {
    expect(formatSemitones(1)).toBe("+1");
    expect(formatSemitones(-2)).toBe("−2");
    expect(formatPercent(5.946)).toBe("+5.9%");
    expect(formatPercent(-10.91)).toBe("−10.9%");
  });

  it("describes the brief's example", () => {
    const shift = suggestKeyShift(key("4A"), key("10A"), 124)!;
    expect(describeKeyShift(key("4A"), shift)).toBe(
      "Shift Track 2 +1 semitone, then 4A → 5A is an energy boost."
    );
    expect(describeFaderMove(shift, 124)).toBe(
      "+5.9% on the pitch fader, 124 → 131.4 BPM (±6% range)."
    );
  });

  it("pluralizes, names the track and picks the fader range", () => {
    const shift = suggestKeyShift(key("8A"), key("10A"), 123.5)!;
    expect(describeKeyShift(key("8A"), shift, "the next track")).toBe(
      "Shift the next track −2 semitones, then 8A → 8A is a perfect match."
    );
    expect(describeFaderMove(shift, 123.5)).toBe(
      "−10.9% on the pitch fader, 123.5 → 110.0 BPM (±16% range)."
    );
    const wide = getEnergyMoves(key("8A"), key("1A")).find((m) => m.steps === 2)!;
    expect(wide.shift!.semitones).toBe(3);
    expect(describeFaderMove(wide.shift!, null)).toBe("+18.9% on the pitch fader (WIDE range).");
  });

  it("explains how a key-lock-off beatmatch drags the key", () => {
    expect(describeBeatmatchDrift(124, 128)).toBe(
      "Beatmatching it to 124 BPM moves its key −0.5 semitones on its own."
    );
    expect(describeBeatmatchDrift(124, 117.5)).toBe(
      "Beatmatching it to 124 BPM moves its key +0.9 semitones on its own."
    );
    expect(describeBeatmatchDrift(124, 125)).toBeNull();
  });

  it("spots a beatmatch that makes the suggested shift for free", () => {
    const shift = suggestKeyShift(key("4A"), key("10A"), 117)!;
    expect(shift.semitones).toBe(1);
    expect(describeBeatmatchDrift(124, 117, shift)).toBe(
      "Beatmatching it to 124 BPM makes this shift for you."
    );
    expect(describeBeatmatchDrift(124, 124, shift)).toBeNull();
  });
});
