import { describe, expect, it } from "vitest";
import type { DigView, ResearchRunView } from "@/lib/dig/model";
import {
  REACTIONS,
  checkedCount,
  confidenceTooltip,
  countsLine,
  dropIndex,
  gigMetaLine,
  moveItem,
  previewLine,
  researchStatus,
  skeletonRows,
} from "@/lib/dig/view";

const run = (patch: Partial<ResearchRunView>): ResearchRunView => ({
  id: "r1",
  kind: "dig",
  status: "running",
  active: true,
  stage: "Checking BPM and key · 23/50 in the pool, 0 on the bench",
  log: [],
  counts: { candidates: 75, verified: 23, rejected: 2, pool: 23, bench: 0, wildcards: 1 },
  progress: { done: 25, total: 75 },
  notes: null,
  error_code: null,
  error: null,
  cached: false,
  created_at: "2026-12-09T05:00:00Z",
  started_at: "2026-12-09T05:00:00Z",
  finished_at: null,
  lease_expires_at: null,
  ...patch,
});

const dig = (patch: Partial<DigView>): Pick<DigView, "run" | "refill" | "refilling" | "pool"> => ({
  run: null,
  refill: null,
  refilling: false,
  pool: [],
  ...patch,
});

describe("researchStatus", () => {
  it("shows the stage while a dig runs", () => {
    expect(researchStatus(dig({ run: run({}) }))).toEqual({ tone: "busy", text: run({}).stage });
    expect(researchStatus(dig({ run: run({ stage: "" }) })).text).toBe("Researching…");
  });

  it("shows the refill when only the bench is working", () => {
    const refill = run({ kind: "refill", stage: "Refilling the bench from your 🔥" });
    expect(researchStatus(dig({ run: run({ status: "succeeded", active: false }), refill, refilling: true }))).toEqual({
      tone: "refilling",
      text: "Refilling the bench from your 🔥",
    });
  });

  it("shows the run's exact error when it failed", () => {
    const failed = run({ status: "failed", active: false, error_code: "nothing_verified", error: "Nothing verified. Check the research log, then re-dig." });
    expect(researchStatus(dig({ run: failed }))).toEqual({ tone: "failed", text: "Nothing verified. Check the research log, then re-dig." });
  });

  it("is idle before the first dig and ready after", () => {
    expect(researchStatus(dig({})).tone).toBe("idle");
    expect(researchStatus(dig({ run: run({ status: "succeeded", active: false }) }))).toEqual({ tone: "ready", text: "Pool ready" });
  });
});

describe("counts and skeletons", () => {
  it("writes Krate's counter line", () => {
    expect(countsLine({ pool: 50, bench: 10, wildcards: 3, fire: 2, locked: 1, target: 50 })).toBe(
      "50/50 pool · 10 bench · 3 ✨ · 2 🔥 · 1 locked"
    );
  });

  it("counts checked candidates as they land, ahead of the per-chunk cursor", () => {
    expect(checkedCount(run({ progress: { done: 8, total: 66 }, counts: { candidates: 66, verified: 13, rejected: 1, pool: 13, bench: 0, wildcards: 0 } }))).toBe(14);
    expect(checkedCount(run({ progress: { done: 66, total: 66 }, counts: { candidates: 66, verified: 60, rejected: 9, pool: 50, bench: 10, wildcards: 3 } }))).toBe(66);
  });

  it("adds up to four skeleton rows under a partial pool while research runs", () => {
    expect(skeletonRows(run({}), 0)).toBe(0);
    expect(skeletonRows(run({}), 14)).toBe(4);
    expect(skeletonRows(run({}), 48)).toBe(2);
    expect(skeletonRows(run({}), 50)).toBe(0);
    expect(skeletonRows(run({ active: false, status: "succeeded" }), 14)).toBe(0);
    expect(skeletonRows(null, 14)).toBe(0);
  });
});

describe("gigMetaLine", () => {
  it("follows Krate's header order and adds the popularity lean", () => {
    expect(
      gigMetaLine({ theme: "Halloween", crowdType: "House party", ageMin: 18, ageMax: 35, energyMin: 4, energyMax: 9, popularity: 70 }, "2026-10-31")
    ).toBe("Halloween · House party · 18–35 · energy 4→9 · Leaning mainstream · Oct 31");
  });

  it("says Gig with no theme and skips what isn't set", () => {
    expect(gigMetaLine({}, null)).toBe("Gig");
    expect(gigMetaLine({ theme: "No theme", ageMax: 60 }, null)).toBe("Gig · 18–60+");
  });
});

describe("labels", () => {
  it("keeps Krate's reaction order, labels and hints", () => {
    expect(REACTIONS.map((r) => `${r.emoji} ${r.label} · ${r.hint}`)).toEqual([
      "🔥 Fire · Keep + find more like this",
      "👍 Keep · Keep, no effect on curation",
      "👎 Skip · Remove, no effect on curation",
      "🧊 Ice · Remove + find less like this",
    ]);
    expect(REACTIONS.filter((r) => r.removes).map((r) => r.reaction)).toEqual(["skip", "ice"]);
  });

  it("explains confidence and names the preview", () => {
    expect(confidenceTooltip("low")).toMatch(/^BPM\/key confidence: low\./);
    expect(confidenceTooltip(null)).toBe("BPM/key confidence: unknown.");
    expect(previewLine({ preview_provider: "deezer", bpm: 123.6, camelot: "8A" })).toBe("30s preview · Deezer · 124 BPM · 8A (Am)");
    expect(previewLine({ preview_provider: null, bpm: null, camelot: null })).toBe("30s preview");
  });
});

describe("moveItem", () => {
  it("moves one item and leaves the input alone", () => {
    const list = ["a", "b", "c", "d"];
    expect(moveItem(list, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(list, 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(list).toEqual(["a", "b", "c", "d"]);
  });
});

describe("dropIndex", () => {
  const ids = (...list: string[]) => list.map((id) => ({ id }));
  it("lands a drop made on the board as shown right after the same track in the pool as it is now", () => {
    const shown = ids("a", "b", "c", "d");
    // "a" dropped between "c" and "d" (moveItem to 2): it follows "c".
    expect(dropIndex(shown, shown, 2, "a")).toBe(2);
    // Meanwhile a refill put "x" first and "b" was iced: it still follows "c".
    const live = ids("x", "a", "c", "d");
    expect(dropIndex(shown, live, 2, "a")).toBe(2); // live without "a": x, c, d → after "c"
    // A bench track dropped at the top stays at the top.
    expect(dropIndex(shown, live, 0)).toBe(0);
    // A bench track dropped after "b", which is gone: the same index.
    expect(dropIndex(shown, live, 2)).toBe(2);
    expect(dropIndex(shown, ids("a"), 3)).toBe(1);
  });
});
