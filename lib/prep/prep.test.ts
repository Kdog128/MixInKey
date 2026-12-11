import { describe, expect, it } from "vitest";
import { toPoolTrack } from "@/lib/dig/model";
import { prepChecklist } from "@/lib/prep/checklist";
import { gigPrepPatchSchema, mergePrep, prepSubject, readPrep, transitionKey, type GigPrep } from "@/lib/prep/model";
import { scanPatch } from "@/lib/prep/scan";
import type { SetlistTrack } from "@/lib/setlist";

const pool = (id: string, bpm: number | null, camelot: string | null, extra: Record<string, unknown> = {}) =>
  toPoolTrack({ id: `row-${id}`, spotify_id: id, title: `Track ${id}`, artist: `Artist ${id}`, bpm, camelot, position: 0, confidence: "high", ...extra });

const setRow = (id: string, bpm: number | null, camelot: string | null): SetlistTrack => ({
  spotify_id: id,
  position: 1,
  name: `Track ${id}`,
  artist: `Artist ${id}`,
  album: "",
  image: null,
  bpm,
  original_bpm: bpm,
  musical_key: null,
  camelot_label: camelot,
  duration_ms: 300000,
});

const EMPTY: GigPrep = { acknowledged: [], owned: [], scanned: null, exported: null };
const AT = "2026-12-09T21:30:00.000Z";

describe("readPrep / mergePrep", () => {
  it("reads what's valid and empties the rest", () => {
    expect(readPrep(null)).toEqual(EMPTY);
    expect(readPrep({ owned: ["a"], acknowledged: "nope", exported: { format: "csv", at: AT }, other: 1 })).toEqual({
      ...EMPTY,
      owned: ["a"],
      exported: { format: "csv", at: AT },
    });
  });

  it("merges a patch key by key, leaving the other keys", () => {
    const stored = { owned: ["a", "b"], acknowledged: ["a>b"], exported: null };
    expect(mergePrep(stored, { exported: { format: "rekordbox", at: AT } })).toEqual({
      ...EMPTY,
      owned: ["a", "b"],
      acknowledged: ["a>b"],
      exported: { format: "rekordbox", at: AT },
    });
  });

  it("adds and removes acknowledgements as deltas on the stored list", () => {
    const stored = { acknowledged: ["a>b", "b>c"] };
    expect(mergePrep(stored, { acknowledge: ["c>d", "a>b"] }).acknowledged).toEqual(["a>b", "b>c", "c>d"]);
    expect(mergePrep(stored, { unacknowledge: ["a>b"] }).acknowledged).toEqual(["b>c"]);
    const full = { acknowledged: Array.from({ length: 300 }, (_, i) => `k${i}`) };
    const added = mergePrep(full, { acknowledge: ["new"] }).acknowledged;
    expect(added).toHaveLength(300);
    expect(added.at(-1)).toBe("new");
    expect(readPrep({ acknowledged: added }).acknowledged).toEqual(added);
    expect(gigPrepPatchSchema.parse({ acknowledge: ["x>y"] })).toEqual({ acknowledge: ["x>y"] });
  });

  it("patches carry only the keys sent, and reject unknown ones", () => {
    expect(gigPrepPatchSchema.parse({ owned: ["x"] })).toEqual({ owned: ["x"] });
    expect(gigPrepPatchSchema.safeParse({ prepped: true }).success).toBe(false);
    expect(gigPrepPatchSchema.safeParse({ exported: { format: "zip", at: AT } }).success).toBe(false);
  });
});

describe("prepSubject", () => {
  it("is the set when one is linked, merged with pool rows, and the pool fills the rest of `all`", () => {
    const subject = prepSubject([setRow("b", 124, "8A"), setRow("x", null, null)], [pool("a", 122, "8A"), pool("b", null, "9A", { confidence: "low" })]);
    expect(subject.kind).toBe("set");
    expect(subject.tracks.map((t) => [t.key, t.inSet, t.inPool, t.bpm, t.camelot, t.poolRowId])).toEqual([
      ["b", true, true, 124, "9A", "row-b"],
      ["x", true, false, null, null, null],
    ]);
    expect(subject.tracks[0].confidence).toBe("low");
    expect(subject.all.map((t) => t.key)).toEqual(["b", "x", "a"]);
  });

  it("is the pool without a set", () => {
    const subject = prepSubject(null, [pool("a", 122, "8A")]);
    expect(subject).toMatchObject({ kind: "pool", tracks: [{ key: "a", inPool: true, inSet: false }] });
    expect(prepSubject([], [pool("a", 122, "8A")]).kind).toBe("pool");
  });
});

describe("prepChecklist", () => {
  // a → b smooth, b → c clash (8A → 3B), c → d +10 BPM jump.
  const subject = prepSubject(null, [pool("a", 124, "8A"), pool("b", 124, "8A"), pool("c", 125, "3B"), pool("d", 135, "3B"), pool("e", null, "3B", { confidence: "low" })]);

  it("starts with nothing done", () => {
    const list = prepChecklist(subject, EMPTY);
    expect(list.items.map((i) => [i.id, i.done])).toEqual([
      ["owned", false],
      ["analysed", false],
      ["transitions", false],
      ["exported", false],
    ]);
    expect(list.items[0].detail).toBe("Scan your music folder to see what you already own.");
    expect(list.items[1].detail).toBe("1 track without a BPM or key.");
    expect(list.hard.map((t) => [t.key, t.badge.label])).toEqual([
      ["b>c", "Hard Transition"],
      ["c>d", "Hard Transition"],
    ]);
    expect(list.items[2].detail).toBe("2 hard transitions to fix or acknowledge.");
    expect(list.complete).toBe(false);
  });

  it("counts owned tracks from the last scan", () => {
    const list = prepChecklist(subject, { ...EMPTY, owned: ["a", "b", "c"], scanned: { folder: "Music", at: AT, owned: 3, total: 5 } });
    expect(list.items[0]).toMatchObject({ done: false, detail: "You own 3 of 5; 2 to buy." });
    expect(list.toBuy.map((t) => t.key)).toEqual(["d", "e"]);
  });

  it("takes acknowledgements from the gig and from elsewhere (RMX)", () => {
    const list = prepChecklist(subject, { ...EMPTY, acknowledged: [transitionKey({ spotify_id: "b", artist: "", title: "", mix: null }, { spotify_id: "c", artist: "", title: "", mix: null })] }, new Set(["c>d"]));
    expect(list.hard.every((t) => t.acknowledged)).toBe(true);
    expect(list.items[2]).toMatchObject({ done: true, detail: "2 hard transitions, all acknowledged." });
  });

  it("is complete when every item is done, and lists low confidence without blocking", () => {
    const ready = prepSubject(null, [pool("a", 124, "8A"), pool("b", 125, "8A", { confidence: "low" })]);
    const list = prepChecklist(ready, { acknowledged: [], owned: ["a", "b"], scanned: { folder: "Music", at: AT, owned: 2, total: 2 }, exported: { format: "rekordbox", at: AT } });
    expect(list.items.map((i) => i.detail)).toEqual([
      "You own all 2.",
      "Every track has both; 1 low-confidence reading worth a check.",
      "No hard transitions.",
      "Downloaded.",
    ]);
    expect(list.complete).toBe(true);
    expect(list.lowConfidence.map((t) => t.key)).toEqual(["b"]);
  });

  it("ticks nothing but the export without tracks, and is never complete", () => {
    const list = prepChecklist(prepSubject(null, []), { ...EMPTY, scanned: { folder: "M", at: AT, owned: 0, total: 0 }, exported: { format: "csv", at: AT } });
    expect(list.items.map((i) => [i.id, i.done])).toEqual([["owned", false], ["analysed", false], ["transitions", false], ["exported", true]]);
    expect(list.items[1].detail).toBe("No tracks to check yet.");
    expect(list.complete).toBe(false);
  });
});

describe("a linked set that didn't load", () => {
  it("leaves nothing to check, so the pool's checklist can't stand in for it and promote the gig", () => {
    const tracks = [pool("a", 122, "8A"), pool("b", 123, "8A")];
    const prep: GigPrep = { ...EMPTY, owned: ["a", "b"], scanned: { folder: "Music", at: AT, owned: 2, total: 2 }, exported: { format: "rekordbox", at: AT } };
    expect(prepChecklist(prepSubject(null, tracks), prep).complete).toBe(true);

    const failed = prepSubject("failed", tracks);
    expect(failed).toMatchObject({ kind: "set", tracks: [] });
    expect(failed.all.map((t) => t.key)).toEqual(["a", "b"]);
    expect(prepChecklist(failed, prep).complete).toBe(false);
  });
});

describe("scanPatch", () => {
  const scan = { folder: "Music", at: AT };
  const owns = (key: string) => key !== "c";
  const saved: GigPrep = { ...EMPTY, owned: ["a", "b"], scanned: { folder: "Music", at: AT, owned: 2, total: 3 } };

  it("saves the owned tracks and the scan's summary, counting each track once", () => {
    expect(scanPatch(EMPTY, ["a", "b", "c", "a"], owns, scan)).toEqual({ owned: ["a", "b"], scanned: { folder: "Music", at: AT, owned: 2, total: 3 } });
  });

  it("saves nothing when the gig already has this scan", () => {
    expect(scanPatch(saved, ["a", "b", "c"], owns, scan)).toBeNull();
  });

  it("saves the new count when a track that isn't owned is added or removed", () => {
    expect(scanPatch(saved, ["a", "b", "c", "d"], (key) => key === "a" || key === "b", scan)?.scanned?.total).toBe(4);
    expect(scanPatch(saved, ["a", "b"], owns, scan)?.scanned?.total).toBe(2);
  });
});
