import { describe, expect, it } from "vitest";
import { POOL_SORTS, sortPool } from "@/lib/dig/sort";

const track = (title: string, position: number, bpm: number | null, energy: number | null, camelot: string | null) => ({
  title,
  position,
  bpm,
  energy,
  camelot,
});

const pool = [
  track("C", 2, 126, 0.8, "9B"),
  track("A", 0, 124, 0.6, "8A"),
  track("E", 4, null, null, null),
  track("B", 1, 122, 0.4, "12A"),
  track("D", 3, 124, 0.6, "2A"),
];
const titles = (list: { title: string }[]) => list.map((t) => t.title).join("");

describe("sortPool", () => {
  it("lists the four orders with Krate's labels plus Current order", () => {
    expect(POOL_SORTS.map((s) => s.label)).toEqual([
      "Current order",
      "By BPM, low to high",
      "By energy, warm-up to peak",
      "Around the Camelot wheel",
    ]);
  });

  it("current: by position", () => expect(titles(sortPool(pool, "current"))).toBe("ABCDE"));

  it("bpm: low to high, ties in current order, unknown last", () => {
    expect(titles(sortPool(pool, "bpm"))).toBe("BADCE");
  });

  it("energy: warm-up to peak, ties by BPM then current order, unknown last", () => {
    expect(titles(sortPool(pool, "energy"))).toBe("BADCE");
    const ties = [track("X", 0, 126, 0.5, "1A"), track("Y", 1, 120, 0.5, "1A")];
    expect(titles(sortPool(ties, "energy"))).toBe("YX");
  });

  it("camelot: around the wheel from the first track's key, unknown last", () => {
    // Start 8A: 8A, then 9B (9 step, other letter), 12A, 2A (wraps), E has no key.
    expect(titles(sortPool(pool, "camelot"))).toBe("ACBDE");
    const fromB = [track("P", 0, 120, null, "5B"), track("Q", 1, 120, null, "5A"), track("R", 2, 120, null, "4B")];
    expect(titles(sortPool(fromB, "camelot"))).toBe("PQR");
  });

  it("is stable, doesn't mutate, and falls back to current order with no keys", () => {
    const copy = [...pool];
    sortPool(pool, "bpm");
    expect(pool).toEqual(copy);
    const keyless = [track("B", 1, 120, null, null), track("A", 0, 121, null, null)];
    expect(titles(sortPool(keyless, "camelot"))).toBe("AB");
  });
});
