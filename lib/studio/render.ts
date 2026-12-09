"use client";

/**
 * Studio renders: the mashup (A's vocal stem, tempo- and key-matched, laid on
 * B's drums + bass + other) and re-edits (an arrangement of one track), plus
 * the WAV download. All in the page; nothing is uploaded.
 */
import { mixStereo } from "@/lib/studio/audio";
import { renderArrangement, type Segment } from "@/lib/studio/edits";
import { barToSeconds, type BeatGrid } from "@/lib/studio/grid";
import { placementSamples, type Placement } from "@/lib/studio/mashup";
import { limitPeak, mixInto, slice } from "@/lib/studio/mix";
import type { StereoChannels, Stems } from "@/lib/studio/separator-protocol";
import { stretch } from "@/lib/studio/stretch";
import { encodeWav, type WavInfo } from "@/lib/studio/wav";

export interface MashupRender {
  vocalStems: Stems;
  instrumentalStems: Stems;
  sampleRate: number;
  gridA: BeatGrid;
  gridB: BeatGrid;
  placement: Placement;
  rate: number;
  semitones: number;
  /** Linear gain on the vocal. */
  vocalGain: number;
  /** Only these bars of B (for previews and loop exports). */
  region?: { from: number; to: number };
}

export async function renderMashup(m: MashupRender): Promise<StereoChannels> {
  const { sampleRate: sr } = m;
  const p = placementSamples(m.placement, m.gridA, m.gridB, sr);
  const vocal = await stretch(slice(m.vocalStems.vocals, p.from, p.to), sr, { rate: m.rate, semitones: m.semitones });
  const { drums, bass, other } = m.instrumentalStems;
  const out = mixStereo([drums, bass, other]);
  mixInto(out, vocal, p.at, m.vocalGain);
  const result = m.region
    ? slice(out, Math.round(barToSeconds(m.gridB, m.region.from) * sr), Math.round(barToSeconds(m.gridB, m.region.to) * sr))
    : out;
  return limitPeak(result);
}

export function renderEdit(
  segments: Segment[],
  audio: StereoChannels,
  stems: Stems | null,
  grid: BeatGrid,
  sampleRate: number
): StereoChannels {
  const sources = { mix: audio, drums: stems?.drums ?? null, vocals: stems?.vocals ?? null };
  return limitPeak(renderArrangement(segments, sources, grid, sampleRate));
}

/** Saves a 24-bit stereo WAV through the browser's download. */
export function downloadWav(audio: StereoChannels, sampleRate: number, fileName: string, info: WavInfo): void {
  const bytes = encodeWav([audio.left, audio.right], sampleRate, { bitDepth: 24, info });
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "audio/wav" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
