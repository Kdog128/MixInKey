/**
 * Song structure from bar-by-bar loudness: per-bar profiles of the mix and,
 * once separated, the drums and vocals stems; then 4-bar phrases merged into
 * labelled sections (intro, groove, build, drop, breakdown, outro). This is
 * what the AI assist and the re-edit tools reason about.
 */
import { barToSeconds, type BeatGrid } from "@/lib/studio/grid";

export type SectionLabel = "intro" | "groove" | "build" | "drop" | "breakdown" | "outro";

export interface BarProfile {
  /** Mix loudness relative to the loudest bar, 0–1. */
  energy: number;
  /** Drums stem loudness relative to its loudest bar, or null before separation. */
  drums: number | null;
  /** Bass stem loudness relative to its loudest bar, or null before separation. */
  bass: number | null;
  /** "Other" stem (chords, leads, pads) relative to its loudest bar, or null before separation. */
  other: number | null;
  /** Vocals stem loudness relative to its loudest bar, or null before separation. */
  vocals: number | null;
}

export interface Section {
  label: SectionLabel;
  /** First bar (0-based). */
  start: number;
  bars: number;
  drums: boolean;
  bass: boolean;
  other: boolean;
  vocals: boolean;
  energy: number;
}

/** A stem counts as present in a phrase above this share of its loudest bar. */
const PRESENT = 0.25;
const LEVELS = [0.45, 0.8];

function rmsPerBar(samples: Float32Array, sampleRate: number, grid: BeatGrid, bars: number): number[] {
  const out: number[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const a = Math.max(0, Math.round(barToSeconds(grid, bar) * sampleRate));
    const b = Math.min(samples.length, Math.round(barToSeconds(grid, bar + 1) * sampleRate));
    let sum = 0;
    for (let i = a; i < b; i++) sum += samples[i] * samples[i];
    out.push(Math.sqrt(sum / Math.max(1, b - a)));
  }
  return out;
}

const relative = (values: number[]) => {
  const peak = Math.max(...values, 1e-9);
  return values.map((v) => v / peak);
};

type Stem = Float32Array | null | undefined;

/** Per-bar profiles from mono signals: the mix, and optionally each stem. */
export function barProfiles(
  sources: { mix: Float32Array; drums?: Stem; bass?: Stem; other?: Stem; vocals?: Stem },
  sampleRate: number,
  grid: BeatGrid,
  bars: number
): BarProfile[] {
  const series = (stem: Stem) => (stem ? relative(rmsPerBar(stem, sampleRate, grid, bars)) : null);
  const energy = series(sources.mix)!;
  const [drums, bass, other, vocals] = [sources.drums, sources.bass, sources.other, sources.vocals].map(series);
  return energy.map((e, i) => ({
    energy: e,
    drums: drums?.[i] ?? null,
    bass: bass?.[i] ?? null,
    other: other?.[i] ?? null,
    vocals: vocals?.[i] ?? null,
  }));
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const level = (energy: number) => LEVELS.filter((l) => energy >= l).length;

/** Sections from bar profiles, in phrases of `phrase` bars. */
export function detectSections(profiles: BarProfile[], phrase = 4): Section[] {
  const phrases: Section[] = [];
  for (let start = 0; start < profiles.length; start += phrase) {
    const slice = profiles.slice(start, start + phrase);
    const present = (stem: "drums" | "bass" | "other" | "vocals", unknown: boolean) =>
      slice[0][stem] == null ? unknown : mean(slice.map((p) => p[stem] ?? 0)) >= PRESENT;
    phrases.push({
      label: "groove",
      start,
      bars: slice.length,
      drums: present("drums", true),
      bass: present("bass", true),
      other: present("other", true),
      vocals: present("vocals", false),
      energy: mean(slice.map((p) => p.energy)),
    });
  }

  const merged: Section[] = [];
  for (const p of phrases) {
    const last = merged.at(-1);
    const same =
      last &&
      last.drums === p.drums &&
      last.bass === p.bass &&
      last.other === p.other &&
      last.vocals === p.vocals &&
      level(last.energy) === level(p.energy);
    if (last && same) {
      last.energy = (last.energy * last.bars + p.energy * p.bars) / (last.bars + p.bars);
      last.bars += p.bars;
    } else merged.push({ ...p });
  }

  // Layers playing; the most-layered loud section with drums is the drop, and a
  // section that leads into one with more layers is the build.
  const layers = (s: Section) => [s.drums, s.bass, s.other, s.vocals].filter(Boolean).length;
  const peak = Math.max(...merged.map((s) => s.energy));
  const most = Math.max(...merged.filter((s) => s.drums).map(layers), 0);
  merged.forEach((s, i) => {
    const next = merged[i + 1];
    if (merged.length > 1 && i === 0 && s.energy < peak) s.label = "intro";
    else if (merged.length > 1 && i === merged.length - 1) s.label = "outro";
    else if (!s.drums) s.label = "breakdown";
    else if (layers(s) === most && level(s.energy) === 2) s.label = "drop";
    else if (next?.drums && layers(next) > layers(s)) s.label = "build";
    else s.label = "groove";
  });
  return merged;
}

/** "drop, bars 9–12" (1-based for people). */
export function describeSection(section: Section): string {
  return `${section.label}, bars ${section.start + 1}–${section.start + section.bars}`;
}
