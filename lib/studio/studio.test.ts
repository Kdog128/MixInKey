import { describe, expect, it } from "vitest";
import { parseMusicalKeyString } from "@/lib/camelot";
import {
  ECHO_TAIL_BARS,
  arrange,
  arrangedBars,
  describeEdit,
  drumLoopBars,
  echoTail,
  editsFor,
  radioToExtended,
  renderArrangement,
  rollIntoDrop,
  withEdits,
  type DeckEdits,
  type EditOp,
} from "@/lib/studio/edits";
import { STUDIO_FIXTURES, renderFixture } from "@/lib/studio/fixtures";
import {
  barCount,
  barSeconds,
  barToSeconds,
  energyEnvelope,
  estimateDownbeat,
  secondsToBar,
  shiftGrid,
} from "@/lib/studio/grid";
import { placementSamples, tempoMatch, vocalKeyShift } from "@/lib/studio/mashup";
import { exportFileName } from "@/lib/studio/naming";
import { barProfiles, describeSection, detectSections } from "@/lib/studio/structure";
import { encodeWav } from "@/lib/studio/wav";

const key = (label: string) => parseMusicalKeyString(label)!;
const mono = (l: Float32Array, r: Float32Array) => Float32Array.from(l, (v, i) => (v + r[i]) / 2);

describe("grid", () => {
  const grid = { bpm: 120, offset: 0.5 };

  it("converts bars and seconds both ways", () => {
    expect(barSeconds(120)).toBe(2);
    expect(barToSeconds(grid, 3)).toBe(6.5);
    expect(secondsToBar(grid, 6.5)).toBe(3);
    expect(barCount(grid, 8.5)).toBe(4);
    expect(barCount(grid, 0.2)).toBe(0);
  });

  it("shifts by beats and wraps inside one bar", () => {
    expect(shiftGrid(grid, 1).offset).toBeCloseTo(1);
    expect(shiftGrid(grid, -1).offset).toBeCloseTo(0);
    expect(shiftGrid(grid, -2).offset).toBeCloseTo(1.5);
    expect(shiftGrid(grid, 4).offset).toBeCloseTo(0.5);
  });

  it.each(Object.keys(STUDIO_FIXTURES) as (keyof typeof STUDIO_FIXTURES)[])(
    "finds the downbeat of %s, even when the file starts mid-bar",
    (name) => {
      const song = renderFixture(name);
      const { bpm } = STUDIO_FIXTURES[name];
      const hop = 441;
      const env = energyEnvelope(mono(song.left, song.right), hop);
      expect(estimateDownbeat(env, hop / song.sampleRate, bpm)).toBeCloseTo(0, 1);
      // Trim one and a half beats off the front: the next downbeat is 2.5 beats in.
      const trim = Math.round(1.5 * (60 / bpm) * song.sampleRate);
      const trimmed = energyEnvelope(mono(song.left.subarray(trim), song.right.subarray(trim)), hop);
      expect(estimateDownbeat(trimmed, hop / song.sampleRate, bpm)).toBeCloseTo(2.5 * (60 / bpm), 1);
    }
  );
});

describe("structure", () => {
  it("labels the instrumental fixture from its parts", () => {
    const song = renderFixture("instrumental-124-am");
    const grid = { bpm: 124, offset: 0 };
    const profiles = barProfiles(
      {
        mix: mono(song.left, song.right),
        drums: song.parts.drums,
        bass: song.parts.bass,
        other: song.parts.chords,
        vocals: song.parts.vocal,
      },
      song.sampleRate,
      grid,
      16
    );
    const sections = detectSections(profiles);
    expect(sections.map((s) => [s.label, s.start, s.bars, s.drums, s.vocals])).toEqual([
      ["intro", 0, 4, true, false],
      ["build", 4, 4, true, false],
      ["drop", 8, 4, true, false],
      ["outro", 12, 4, false, false],
    ]);
    expect(describeSection(sections[2])).toBe("drop, bars 9–12");
  });

  it("finds the vocal section of the vocal fixture", () => {
    const song = renderFixture("vocal-120-bm");
    const profiles = barProfiles(
      { mix: mono(song.left, song.right), drums: song.parts.drums, vocals: song.parts.vocal },
      song.sampleRate,
      { bpm: 120, offset: 0 },
      16
    );
    const vocal = detectSections(profiles).filter((s) => s.vocals);
    expect(vocal).toEqual([expect.objectContaining({ start: 4, bars: 8 })]);
  });

  it("works from loudness alone before separation", () => {
    const flat = Array.from({ length: 12 }, (_, i) => ({ energy: i < 4 ? 0.3 : i < 8 ? 1 : 0.3, drums: null, bass: null, other: null, vocals: null }));
    expect(detectSections(flat).map((s) => s.label)).toEqual(["intro", "drop", "outro"]);
  });
});

describe("mashup", () => {
  it("matches tempo the shortest way, including half and double time", () => {
    expect(tempoMatch(120, 124)).toEqual({ rate: 124 / 120, mode: "straight" });
    expect(tempoMatch(62, 124)).toEqual({ rate: 1, mode: "double" });
    expect(tempoMatch(170, 87)).toMatchObject({ mode: "half" });
  });

  it("pitches the vocal into the instrumental's key", () => {
    expect(vocalKeyShift(key("10A"), key("8A"))).toMatchObject({ semitones: -2, key: { label: "8A" } });
    expect(vocalKeyShift(key("8A"), key("8A")).semitones).toBe(0);
    // A relative key counts: 8A vocal over 8B instrumental needs no shift.
    expect(vocalKeyShift(key("8A"), key("8B"))).toMatchObject({ semitones: 0, compat: { type: "relative" } });
    for (const v of ["1A", "6B", "12A", "3B"]) {
      for (const i of ["8A", "8B", "11A", "2B"]) {
        const shift = vocalKeyShift(key(v), key(i));
        expect(Math.abs(shift.semitones)).toBeLessThanOrEqual(6);
        expect(["perfect", "relative"]).toContain(shift.compat.type);
      }
    }
  });

  it("places the vocal in samples on both grids", () => {
    const p = placementSamples(
      { vocalStart: 4, bars: 8, landing: 8, nudgeMs: 10 },
      { bpm: 120, offset: 0 },
      { bpm: 124, offset: 0.25 },
      44100
    );
    expect(p.from).toBe(8 * 44100);
    expect(p.to).toBe(24 * 44100);
    expect(p.at).toBe(Math.round((0.25 + 8 * (240 / 124) + 0.01) * 44100));
    expect(p.length).toBe(Math.round(8 * (240 / 124) * 44100));
  });
});

describe("edits", () => {
  it("extends the intro and outro by looping 8-bar phrases", () => {
    expect(arrange(64, [{ kind: "extend-intro", bars: 16 }])).toEqual([
      { source: "mix", from: 0, bars: 8 },
      { source: "mix", from: 0, bars: 8 },
      { source: "mix", from: 0, bars: 64 },
    ]);
    expect(arrange(64, [{ kind: "extend-outro", bars: 12 }]).slice(1)).toEqual([
      { source: "mix", from: 56, bars: 8 },
      { source: "mix", from: 56, bars: 4 },
    ]);
  });

  it("cuts a breakdown out of the original bars", () => {
    const segments = arrange(64, [{ kind: "extend-intro", bars: 8 }, { kind: "cut", from: 32, to: 48 }]);
    expect(segments).toEqual([
      { source: "mix", from: 0, bars: 8 },
      { source: "mix", from: 0, bars: 32 },
      { source: "mix", from: 48, bars: 16 },
    ]);
    expect(arrangedBars(segments)).toBe(56);
  });

  it("builds radio-to-extended from a drum loop and a longer outro", () => {
    const segments = arrange(48, radioToExtended(8));
    expect(segments.slice(0, 4).every((s) => s.source === "drums" && s.from === 8 && s.bars === 4)).toBe(true);
    expect(arrangedBars(segments)).toBe(48 + 32);
    expect(radioToExtended(8).map(describeEdit)).toEqual(["16-bar drum intro (from bar 9)", "Outro +16 bars (looped)"]);
  });

  it("uses shorter, phrase-sized loops on short tracks", () => {
    expect(arrange(16, [{ kind: "extend-intro", bars: 8 }])[0]).toEqual({ source: "mix", from: 0, bars: 4 });
    expect(arrange(15, [{ kind: "extend-intro", bars: 8 }])[0]).toEqual({ source: "mix", from: 0, bars: 2 });
    expect(arrange(15, [{ kind: "drum-intro", bars: 4, from: 0 }]).slice(0, 2)).toEqual([
      { source: "drums", from: 0, bars: 2 },
      { source: "drums", from: 0, bars: 2 },
    ]);
  });

  it("renders segments with crossfades and the right length", () => {
    const rate = 1000;
    const ramp = Float32Array.from({ length: 8000 }, (_, i) => i);
    const out = renderArrangement(
      [{ source: "mix", from: 2, bars: 1 }, { source: "drums", from: 0, bars: 1 }],
      { mix: { left: ramp, right: ramp }, drums: { left: ramp.map(() => 1), right: ramp.map(() => 1) } },
      { bpm: 120, offset: 0 },
      rate,
      2
    );
    expect(out.left).toHaveLength(4000);
    expect(out.left[1000]).toBe(5000);
    expect(out.left[0]).toBe(4000 * 0.5);
    expect(out.left[2000 + 1000]).toBe(1);
    expect(out.left[1999]).toBeCloseTo(5999 * 0.5);
  });
});

describe("loop rolls and echo-outs", () => {
  it("rolls single bars into the drop, wherever they sit after other edits", () => {
    const segments = arrange(32, [{ kind: "extend-intro", bars: 8 }, ...rollIntoDrop(16)]);
    expect(segments).toEqual([
      { source: "mix", from: 0, bars: 8 },
      { source: "mix", from: 0, bars: 14 },
      { source: "mix", from: 14, bars: 1, roll: 1 },
      { source: "mix", from: 15, bars: 1, roll: 0.5 },
      { source: "mix", from: 16, bars: 16 },
    ]);
    expect(arrangedBars(segments)).toBe(40);
    expect(rollIntoDrop(16).map(describeEdit)).toEqual(["Loop roll on bar 15 (1 beat)", "Loop roll on bar 16 (½ beat)"]);
  });

  it("never loops a drum intro past the track's end", () => {
    // From bar 63 of 64 only that bar exists: loop it, don't read three bars of silence after it.
    const segments = arrange(64, [{ kind: "drum-intro", from: 63, bars: 16 }]).filter((s) => s.source === "drums");
    expect(segments).toHaveLength(16);
    for (const s of segments) expect(s.from + s.bars).toBeLessThanOrEqual(64);
    expect(arrange(64, [{ kind: "drum-intro", from: 64, bars: 16 }])).toEqual([{ source: "mix", from: 0, bars: 64 }]);
    expect(drumLoopBars(64)).toBe(4);
  });

  it("ends on an echo-out after a roll on the same bar", () => {
    expect(arrange(32, [{ kind: "loop-roll", bar: 10, beats: 1 }, { kind: "echo-out", bar: 10, source: "mix" }])).toEqual([
      { source: "mix", from: 0, bars: 10 },
      { source: "mix", from: 10, bars: 1, roll: 1, echo: { source: "mix", bars: ECHO_TAIL_BARS } },
    ]);
  });

  it("keeps an echo-out's tail when a roll is added on that bar", () => {
    expect(arrange(32, [{ kind: "echo-out", bar: 10, source: "vocals" }, { kind: "loop-roll", bar: 10, beats: 0.5 }])).toEqual([
      { source: "mix", from: 0, bars: 10 },
      { source: "mix", from: 10, bars: 1, echo: { source: "vocals", bars: ECHO_TAIL_BARS }, roll: 0.5 },
    ]);
  });

  it("skips a roll on a bar that was cut", () => {
    expect(arrange(32, [{ kind: "cut", from: 8, to: 16 }, { kind: "loop-roll", bar: 10, beats: 1 }])).toEqual([
      { source: "mix", from: 0, bars: 8 },
      { source: "mix", from: 16, bars: 16 },
    ]);
  });

  it("ends the edit on an echo-out with a two-bar tail", () => {
    const segments = arrange(32, [{ kind: "extend-outro", bars: 16 }, { kind: "echo-out", bar: 23, source: "vocals" }]);
    expect(segments).toEqual([
      { source: "mix", from: 0, bars: 23 },
      { source: "mix", from: 23, bars: 1, echo: { source: "vocals", bars: ECHO_TAIL_BARS } },
    ]);
    expect(arrangedBars(segments)).toBe(26);
    expect(describeEdit({ kind: "echo-out", bar: 23, source: "mix" })).toBe("Echo-out after bar 24");
  });

  it("prints a roll as the first slice repeated across the bar", () => {
    const rate = 1000; // 120 BPM → 500-sample beats, 2000-sample bars
    const ramp = Float32Array.from({ length: 8000 }, (_, i) => (i % 2000) / 2000);
    const out = renderArrangement(
      [{ source: "mix", from: 1, bars: 1, roll: 0.5 }],
      { mix: { left: ramp, right: ramp }, drums: null },
      { bpm: 120, offset: 0 },
      rate,
      1
    );
    expect(out.left).toHaveLength(2000);
    for (const i of [100, 350, 600]) expect(out.left[i]).toBeCloseTo(out.left[i + 250], 6);
    expect(out.left[100]).toBeCloseTo(100 / 2000, 6);
  });

  it("prints an echo tail that repeats on the dotted-eighth and fades", () => {
    const dry = { left: new Float32Array(400), right: new Float32Array(400) };
    dry.left[0] = dry.right[0] = 1;
    const tail = echoTail(dry, 4000, 300);
    const peaks = [];
    for (let start = 0; start + 300 <= 4000; start += 300) {
      let p = 0;
      for (let i = start; i < start + 300; i++) p = Math.max(p, Math.abs(tail.left[i]));
      peaks.push(p);
    }
    expect(tail.left).toHaveLength(4000);
    expect(peaks[1]).toBeGreaterThan(0);
    for (let i = 2; i < peaks.length; i++) expect(peaks[i]).toBeLessThan(peaks[i - 1]);
    const out = renderArrangement(
      [{ source: "mix", from: 0, bars: 1, echo: { source: "vocals", bars: 2 } }],
      { mix: { left: new Float32Array(4000), right: new Float32Array(4000) }, drums: null, vocals: dry },
      { bpm: 120, offset: 0 },
      1000,
      1
    );
    expect(out.left).toHaveLength(2000 + 2 * 2000);
    expect(Math.max(...out.left.slice(2000).map(Math.abs))).toBeGreaterThan(0);
  });
});

describe("export", () => {
  it("names files with BPM and key, safely", () => {
    expect(exportFileName({ artist: "KYN", title: "Night Ferry", kind: "Extended Edit", bpm: 124, key: "8A" })).toBe(
      "KYN - Night Ferry (MixInKey Extended Edit) [124 BPM 8A].wav"
    );
    expect(exportFileName({ artist: "", title: "A/B: mix?", kind: "Mashup", bpm: 123.96, key: null })).toBe(
      "A_B_ mix_ (MixInKey Mashup) [124 BPM].wav"
    );
  });

  it("writes a valid stereo 24-bit WAV with INFO tags", () => {
    const left = Float32Array.from([0, 0.5, -1, 1]);
    const bytes = encodeWav([left, left], 44100, { bitDepth: 24, info: { title: "T", artist: "KYN" } });
    const text = new TextDecoder().decode(bytes);
    const view = new DataView(bytes.buffer);
    expect(text.startsWith("RIFF")).toBe(true);
    expect(text.slice(8, 12)).toBe("WAVE");
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint16(34, true)).toBe(24);
    expect(text).toContain("INAMT\u0000".slice(0, 4));
    expect(text).toContain("KYN");
    const data = text.indexOf("data");
    expect(view.getUint32(data + 4, true)).toBe(4 * 2 * 3);
    // Sample 3 of the left channel is −1 → 0x800001 in 24-bit little-endian.
    const s = data + 8 + 2 * 3 * 2;
    expect([bytes[s], bytes[s + 1], bytes[s + 2]]).toEqual([0x01, 0x00, 0x80]);
  });
});

describe("re-edits per deck", () => {
  const intro: EditOp = { kind: "extend-intro", bars: 8 };
  const cut: EditOp = { kind: "cut", from: 32, to: 40 };

  it("keeps Track A's edits when Track B is loaded, replaced or cleared", () => {
    let state: DeckEdits = {};
    state = withEdits(state, "a", "hash-a", [intro]);
    expect(editsFor(state, { a: "hash-a", b: undefined })).toEqual({ a: [intro], b: [] });
    // B loaded, then replaced, then cleared: A's edits stay.
    expect(editsFor(state, { a: "hash-a", b: "hash-b" }).a).toEqual([intro]);
    state = withEdits(state, "b", "hash-b", [cut]);
    expect(editsFor(state, { a: "hash-a", b: "hash-b" })).toEqual({ a: [intro], b: [cut] });
    expect(editsFor(state, { a: "hash-a", b: "hash-b2" })).toEqual({ a: [intro], b: [] });
    expect(editsFor(state, { a: "hash-a", b: undefined })).toEqual({ a: [intro], b: [] });
    // The next edit on B doesn't overwrite A's.
    state = withEdits(state, "b", "hash-b2", [cut]);
    expect(editsFor(state, { a: "hash-a", b: "hash-b2" })).toEqual({ a: [intro], b: [cut] });
  });

  it("drops a deck's edits when a different file is loaded on that deck", () => {
    const state = withEdits({}, "a", "hash-a", [intro]);
    expect(editsFor(state, { a: "other", b: undefined }).a).toEqual([]);
    expect(editsFor(state, { a: undefined, b: undefined }).a).toEqual([]);
    // Nothing to key edits on without a file.
    expect(withEdits(state, "b", undefined, [cut])).toBe(state);
  });
});
