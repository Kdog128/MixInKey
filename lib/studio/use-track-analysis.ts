"use client";

import { useMemo, useState } from "react";
import { barCount, energyEnvelope, estimateDownbeat, shiftGrid, type BeatGrid } from "@/lib/studio/grid";
import type { StereoChannels } from "@/lib/studio/separator-protocol";
import { barProfiles, detectSections, type Section } from "@/lib/studio/structure";
import type { StudioTrack } from "@/lib/studio/use-studio-track";

const HOP = 441;

const mono = (a: StereoChannels) => Float32Array.from(a.left, (v, i) => (v + a.right[i]) / 2);

export interface TrackAnalysis {
  grid: BeatGrid;
  bars: number;
  sections: Section[];
  /** Moves the grid by whole beats when the downbeat was guessed wrong. */
  shiftBeats: (beats: number) => void;
}

/**
 * Bar grid and sections for a deck: the downbeat estimated from the drums
 * stem (or the mix), sections from per-bar stem layers. Null until the track
 * has a BPM.
 */
export function useTrackAnalysis(track: StudioTrack | null): TrackAnalysis | null {
  const [shift, setShift] = useState<{ hash: string; beats: number } | null>(null);
  const audio = track?.audio;
  const bpm = track?.bpm;
  const drums = track?.stems?.drums;
  const base = useMemo(() => {
    if (!audio || !bpm) return null;
    const env = energyEnvelope(mono(drums ?? audio), HOP);
    const grid = { bpm, offset: estimateDownbeat(env, HOP / audio.sampleRate, bpm) };
    return { grid, mixMono: mono(audio) };
  }, [audio, bpm, drums]);

  const beats = shift && track && shift.hash === track.hash ? shift.beats : 0;

  return useMemo(() => {
    if (!track || !base) return null;
    const grid = beats ? shiftGrid(base.grid, beats) : base.grid;
    const bars = barCount(grid, track.duration);
    const stems = track.stems;
    const profiles = barProfiles(
      {
        mix: base.mixMono,
        drums: stems ? mono(stems.drums) : null,
        bass: stems ? mono(stems.bass) : null,
        other: stems ? mono(stems.other) : null,
        vocals: stems ? mono(stems.vocals) : null,
      },
      track.audio.sampleRate,
      grid,
      bars
    );
    return {
      grid,
      bars,
      sections: bars > 0 ? detectSections(profiles) : [],
      shiftBeats: (n: number) => setShift({ hash: track.hash, beats: beats + n }),
    };
  }, [track, base, beats]);
}
