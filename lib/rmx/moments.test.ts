import { describe, expect, it } from "vitest";
import { parseMusicalKeyString } from "@/lib/camelot";
import {
  MAX_MASHUP_MOMENTS,
  findRmxMoments,
  parseStudioTask,
  taskTrackMismatch,
  studioTaskHref,
  type RmxTrack,
} from "@/lib/rmx/moments";

let n = 0;
const t = (key: string | null, bpm: number | null = 124, minutes = 6): RmxTrack => ({
  id: `t${++n}`,
  name: `Track ${n}`,
  artist: "Artist",
  bpm,
  key: key ? parseMusicalKeyString(key) : null,
  durationMs: minutes * 60_000,
});
const kinds = (tracks: RmxTrack[]) => findRmxMoments(tracks).map((m) => [m.kind, m.position]);

describe("clash rescue", () => {
  it("fixes a clash with a key shift when one is small enough", () => {
    const [m] = findRmxMoments([t("4A", 124), t("10A", 125)]);
    expect(m).toMatchObject({ kind: "clash", position: 0, effort: "none", impact: 3 });
    expect(m.title).toBe("#1 → #2: 4A into 10A clashes");
    expect(m.fix).toBe("Shift #2 +1 semitone, then 4A → 5A is an energy boost. Key lock on, nothing to prep.");
  });

  it("falls back to a Studio mashup: the incoming vocal over the outgoing instrumental", () => {
    const set = [t("8A"), t("9B")];
    const [m] = findRmxMoments(set);
    expect(m).toMatchObject({ kind: "clash", effort: "studio", impact: 3 });
    expect(m.studio).toMatchObject({ mode: "mashup", a: { title: set[1].name, key: "9B" }, b: { title: set[0].name, key: "8A" } });
  });

  it("ignores transitions with a missing key", () => {
    expect(kinds([t(null), t("2B")])).toEqual([]);
  });
});

describe("energy lift", () => {
  it("lifts the track after four at the same tempo and key with a +2 jump", () => {
    const set = [t("8A"), t("8A"), t("8B"), t("8A"), t("8A", 126)];
    const lift = findRmxMoments(set).find((m) => m.kind === "lift")!;
    expect(lift).toMatchObject({ position: 3, effort: "none", impact: 2 });
    expect(lift.title).toBe("#1–#4: 4 tracks at the same tempo and key");
    expect(lift.fix).toMatch(/^Lift the room: shift #5 \+2 semitones for a \+2 jump \(8A → 10A\)\./);
  });

  it("notes when the next track already makes the move", () => {
    const set = [t("8A"), t("8A"), t("8A"), t("8A"), t("9A")];
    expect(findRmxMoments(set).find((m) => m.kind === "lift")!.fix).toBe(
      "#5 already lands a +1 boost (8A → 9A). Make it count: cut on the drop."
    );
  });

  it("suggests a drum-only intro when no energy move is reachable by key shift", () => {
    const set = [t("8A"), t("8A"), t("8A"), t("8A"), t("8B", 127)];
    const lift = findRmxMoments(set).find((m) => m.kind === "lift")!;
    expect(lift).toMatchObject({ effort: "studio", studio: { mode: "edit", preset: "drum-intro", a: { title: set[4].name } } });
  });

  it("needs a track after the plateau, and four tracks in it", () => {
    expect(findRmxMoments([t("8A"), t("8A"), t("8A"), t("8A")]).some((m) => m.kind === "lift")).toBe(false);
    expect(findRmxMoments([t("8A"), t("8A"), t("8A"), t("9A", 128)]).some((m) => m.kind === "lift")).toBe(false);
  });
});

describe("track-length moments", () => {
  it("extends radio edits and trims long tracks", () => {
    const set = [t("8A", 124, 3.35), t("3B", 124, 6), t("10B", 124, 8.7)];
    const ms = findRmxMoments(set);
    expect(ms.find((m) => m.kind === "extend")).toMatchObject({
      position: 0,
      title: `#1 ${set[0].name} is a radio edit (3:21)`,
      studio: { mode: "edit", preset: "radio-to-extended" },
    });
    expect(ms.find((m) => m.kind === "trim")).toMatchObject({
      position: 2,
      title: `#3 ${set[2].name} runs 8:42`,
      studio: { preset: "trim-breakdown" },
    });
  });
});

describe("mashup drops", () => {
  it("pairs neighbours in the same or relative key within 3%, closest tempo first, at most three", () => {
    const set = [t("8A", 124), t("8A", 124.5), t("8B", 125), t("8A", 128), t("8A", 128.2), t("8B", 128.2)];
    const mashups = findRmxMoments(set).filter((m) => m.kind === "mashup");
    expect(mashups.map((m) => m.position)).toEqual([0, 3, 4]);
    expect(mashups).toHaveLength(MAX_MASHUP_MOMENTS);
    expect(mashups[0].studio).toMatchObject({ mode: "mashup", a: { title: set[1].name }, b: { title: set[0].name } });
  });

  it("skips pairs too far apart in tempo", () => {
    expect(findRmxMoments([t("8A", 120), t("8A", 126)]).some((m) => m.kind === "mashup")).toBe(false);
  });
});

describe("ranking and ids", () => {
  it("puts clashes first, then no-prep fixes before Studio work, then set order", () => {
    const set = [t("8A", 124, 3), t("8A"), t("8A"), t("8A", 124, 9), t("9A", 126), t("3A", 126)];
    const ms = findRmxMoments(set);
    expect(ms.map((m) => [m.kind, m.position])).toEqual([
      ["clash", 4],
      ["lift", 3],
      ["extend", 0],
      ["mashup", 0],
      ["mashup", 1],
      ["mashup", 2],
      ["trim", 3],
    ]);
    expect(new Set(ms.map((m) => m.id)).size).toBe(ms.length);
    expect(findRmxMoments(set).map((m) => m.id)).toEqual(ms.map((m) => m.id));
  });

  it("returns nothing for an empty or one-track set", () => {
    expect(findRmxMoments([])).toEqual([]);
    expect(findRmxMoments([t("8A")])).toEqual([]);
  });
});

describe("Studio task links", () => {
  it("round-trips through the query string", () => {
    const task = { mode: "edit" as const, a: { title: "A & B?", artist: "X", bpm: 124, key: "8A" }, preset: "radio-to-extended" as const, note: "n" };
    const href = studioTaskHref(task);
    expect(href.startsWith("/studio?task=")).toBe(true);
    expect(parseStudioTask(new URL(href, "http://x").searchParams.get("task"))).toEqual(task);
  });

  it("rejects missing or malformed tasks", () => {
    for (const raw of [null, "", "{", "{}", "null", "42", JSON.stringify({ mode: "x", a: { title: "t" }, note: "" }), JSON.stringify({ mode: "edit", a: {}, note: "" })]) {
      expect(parseStudioTask(raw)).toBeNull();
    }
  });

  it("rejects a crafted link whose fields the Studio would render with the wrong type", () => {
    const track = { title: "T", artist: "A", bpm: 124, key: "8A" };
    const crafted = [
      { mode: "edit", a: { ...track, bpm: { evil: true } }, note: "" },
      { mode: "edit", a: { ...track, key: ["8A"] }, note: "" },
      { mode: "edit", a: { title: "T", bpm: 124, key: "8A" }, note: "" },
      { mode: "mashup", a: track, b: { ...track, artist: 7 }, note: "" },
      { mode: "edit", a: track, preset: "delete-everything", note: "" },
      { mode: "edit", a: track, source: { x: 1 }, note: "" },
    ];
    for (const task of crafted) expect(parseStudioTask(JSON.stringify(task)), JSON.stringify(task)).toBeNull();
    // Unknown BPM and key are fine.
    expect(parseStudioTask(JSON.stringify({ mode: "edit", a: { ...track, bpm: null, key: null }, note: "" }))).not.toBeNull();
  });
});

describe("radio edit titles", () => {
  it("never reads a length as 3:60", () => {
    const radio = { ...t("8A"), durationMs: 239_600 };
    const moment = findRmxMoments([t("8A"), radio, t("8A")]).find((m) => m.kind === "extend");
    expect(moment?.title).toMatch(/\(4:00\)$/);
  });
});

describe("taskTrackMismatch", () => {
  const expected = { title: "T", artist: "A", bpm: 124, key: "8A" };

  it("compares whatever BPM and key the deck has, analysed or corrected by hand", () => {
    expect(taskTrackMismatch(expected, { bpm: 124, key: "8A" })).toBeNull();
    expect(taskTrackMismatch(expected, { bpm: 124.5, key: "8A" })).toBeNull();
    expect(taskTrackMismatch(expected, { bpm: 130, key: "8A" })).toMatch(/reads 130 BPM, the set has 124/);
    expect(taskTrackMismatch(expected, { bpm: null, key: "9A" })).toMatch(/reads 9A, the set has 8A/);
    expect(taskTrackMismatch(expected, { bpm: null, key: null })).toBeNull();
  });
});
