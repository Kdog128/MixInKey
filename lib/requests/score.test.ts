import { describe, expect, it } from "vitest";
import { bestSlot, scoreRequest, WAIT_COST } from "@/lib/requests/score";

const t = (name: string, bpm: number | null, camelot: string | null) => ({ name, bpm, camelot_label: camelot });

// Playing 8A at 124, then a planned walk 8A → 9A → 10A, a clash into 3A, and 3A again.
const ORDER = [t("played", 122, "7A"), t("playing", 124, "8A"), t("next", 124, "9A"), t("then", 125, "10A"), t("late", 126, "3A"), t("last", 126, "3A")];
const FROM = 2;

describe("bestSlot", () => {
  it("puts a track that blends with now playing up next", () => {
    expect(bestSlot(ORDER, FROM, t("req", 124, "8A"))).toMatchObject({ position: 2, wait: 0, into: { kind: "smooth_mix" } });
  });

  it("puts a track next to its own key later in the set, as early as that costs nothing extra", () => {
    // Before "late": the 10A → 3A clash is the plan's own; the request adds nothing to it.
    expect(bestSlot(ORDER, FROM, t("req", 126, "3A"))).toMatchObject({ position: 4, wait: 2, out: { kind: "smooth_mix" }, cost: 2 * WAIT_COST });
  });

  it("finds the gap a track bridges (negative cost: it fixes a rough mix)", () => {
    const jump = [t("playing", 120, "8A"), t("next", 120, "8A"), t("jump", 128, "8A")];
    const slot = bestSlot(jump, 1, t("bridge", 124, "8A"));
    expect(slot).toMatchObject({ position: 2, into: { kind: "building_energy" }, out: { kind: "building_energy" } });
    expect(slot.cost).toBeLessThan(0);
  });

  it("prefers sooner when two slots cost the same, and charges WAIT_COST per track of waiting", () => {
    const flat = [t("a", 124, "8A"), t("b", 124, "8A"), t("c", 124, "8A"), t("d", 124, "8A")];
    const slot = bestSlot(flat, 1, t("x", 124, "8A"));
    expect(slot).toMatchObject({ position: 1, wait: 0, cost: 0 });
    const later = bestSlot(flat.slice(0, 2), 2, t("x", 124, "8A"));
    expect(later).toMatchObject({ position: 2, out: null });
    expect(WAIT_COST).toBeGreaterThan(0);
  });

  it("appends at the end when nothing is left, and starts the set when nothing played", () => {
    expect(bestSlot([t("a", 124, "8A")], 1, t("x", 124, "8A"))).toMatchObject({ position: 1, out: null });
    expect(bestSlot([], 0, t("x", 124, "8A"))).toMatchObject({ position: 0, into: null, out: null, cost: 0 });
  });

  it("clamps `from` into the order", () => {
    expect(bestSlot(ORDER, 99, t("x", 124, "8A")).position).toBe(ORDER.length);
    expect(bestSlot(ORDER, -3, t("x", 122, "7A")).position).toBeGreaterThanOrEqual(0);
  });
});

describe("scoreRequest", () => {
  it("scores a perfect blend with now playing near 100 and says it fits now", () => {
    const fit = scoreRequest(ORDER, FROM, t("req", 124, "8A"));
    expect(fit.verdict).toBe("fits_now");
    expect(fit.now?.kind).toBe("smooth_mix");
    expect(fit.score).toBeGreaterThanOrEqual(90);
  });

  it("scores a track that clashes now but has a good slot later as fits later, below a fits-now", () => {
    const later = scoreRequest(ORDER, FROM, t("req", 126, "3A"));
    expect(later.now?.tone).toBe("hard");
    expect(later.verdict).toBe("fits_later");
    expect(later.score).toBeLessThan(scoreRequest(ORDER, FROM, t("req", 124, "8A")).score);
    expect(later.score).toBeGreaterThan(scoreRequest(ORDER, FROM, t("req", 140, "1B")).score);
  });

  it("calls a clash with everything tricky and scores it low", () => {
    const fit = scoreRequest([t("playing", 124, "8A"), t("next", 124, "8A")], 1, t("req", 140, "1B"));
    expect(fit.verdict).toBe("tricky");
    expect(fit.score).toBeLessThan(40);
  });

  it("says when a request has no BPM/key, with a middling score", () => {
    const fit = scoreRequest(ORDER, FROM, t("req", null, null));
    expect(fit.verdict).toBe("unknown");
    expect(fit.score).toBeGreaterThan(40);
    expect(fit.score).toBeLessThan(80);
  });

  it("before the set starts, judges by the best slot alone", () => {
    const fit = scoreRequest([t("a", 124, "8A")], 0, t("req", 124, "8A"));
    expect(fit.now).toBeNull();
    expect(fit.verdict).toBe("fits_now");
    expect(fit.score).toBe(100);
  });

  it("stays within 0–100", () => {
    for (const bpm of [60, 90, 124, 170, 200]) for (const key of ["1A", "6B", "8A", "12B"]) {
      const { score } = scoreRequest(ORDER, FROM, t("x", bpm, key));
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });
});
