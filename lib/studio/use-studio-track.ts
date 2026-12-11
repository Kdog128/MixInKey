"use client";

import { useCallback, useState } from "react";
import { parseMusicalKeyString, type CamelotKey } from "@/lib/camelot";
import { detectBpmAndKey } from "@/lib/essentia-client";
import { decodeAudioFile, type StudioAudio } from "@/lib/studio/audio";
import { loadGate } from "@/lib/studio/load-gate";
import { separateStems, type SeparationProgress } from "@/lib/studio/separator";
import type { Backend, Stems } from "@/lib/studio/separator-protocol";
import { fileHash, loadStems, saveStems } from "@/lib/studio/stems-cache";

export type SeparationState =
  | { status: "idle" }
  | { status: "running"; progress: SeparationProgress | null }
  | { status: "done"; source: Backend | "cache"; ms: number }
  | { status: "error"; message: string };

export interface StudioTrack {
  hash: string;
  fileName: string;
  title: string;
  artist: string;
  audio: StudioAudio;
  duration: number;
  bpm: number | null;
  camelot: CamelotKey | null;
  analysis: "running" | "done" | "failed";
  stems: Stems | null;
  separation: SeparationState;
}

/** Seconds of audio, from the middle of the track, used for BPM/key detection. */
const ANALYSIS_WINDOW_S = 60;

/** "Artist - Title.wav" → artist and title; otherwise the whole name is the title. */
export function parseFileName(fileName: string): { artist: string; title: string } {
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, "").trim();
  const split = base.split(/\s+[-–]\s+/);
  return split.length >= 2
    ? { artist: split[0].trim(), title: split.slice(1).join(" - ").trim() }
    : { artist: "", title: base };
}

/**
 * One Studio deck: a file the user picked, decoded in the page, analysed for
 * BPM and key, and split into stems on request (cached in IndexedDB).
 */
export function useStudioTrack() {
  const [track, setTrack] = useState<StudioTrack | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A slower earlier load (or one still running when the deck is cleared) must not replace the latest.
  const [gate] = useState(loadGate);

  const update = useCallback((hash: string, patch: Partial<StudioTrack>) => {
    setTrack((t) => (t && t.hash === hash ? { ...t, ...patch } : t));
  }, []);

  const load = useCallback(
    async (file: File) => {
      const live = gate.start();
      setLoading(true);
      setError(null);
      try {
        const [audio, hash] = await Promise.all([decodeAudioFile(file), fileHash(file)]);
        if (!live()) return;
        const duration = audio.left.length / audio.sampleRate;
        setTrack({
          hash,
          fileName: file.name,
          ...parseFileName(file.name),
          audio,
          duration,
          bpm: null,
          camelot: null,
          analysis: "running",
          stems: null,
          separation: { status: "idle" },
        });

        const windowLength = Math.min(audio.left.length, ANALYSIS_WINDOW_S * audio.sampleRate);
        const start = Math.floor((audio.left.length - windowLength) / 2);
        const mono = new Float32Array(windowLength);
        for (let i = 0; i < windowLength; i++) mono[i] = (audio.left[start + i] + audio.right[start + i]) / 2;
        void detectBpmAndKey(mono, audio.sampleRate)
          .then((result) =>
            update(
              hash,
              result
                ? {
                    bpm: Math.round(result.bpm * 10) / 10,
                    camelot: parseMusicalKeyString(result.key),
                    analysis: "done",
                  }
                : { analysis: "failed" }
            )
          )
          .catch(() => update(hash, { analysis: "failed" }));

        const cached = await loadStems(hash);
        if (cached && live()) {
          update(hash, { stems: cached, separation: { status: "done", source: "cache", ms: 0 } });
        }
      } catch {
        if (live()) setError("This file couldn't be read. Try a WAV, MP3, AIFF or FLAC.");
      } finally {
        if (live()) setLoading(false);
      }
    },
    [update, gate]
  );

  const separate = useCallback(async () => {
    if (!track) return;
    const { hash, audio } = track;
    update(hash, { separation: { status: "running", progress: null } });
    try {
      const result = await separateStems(audio, (progress) =>
        update(hash, { separation: { status: "running", progress } })
      );
      update(hash, { stems: result.stems, separation: { status: "done", source: result.backend, ms: result.ms } });
      void saveStems(hash, result.stems).catch(() => undefined);
    } catch (err) {
      update(hash, {
        separation: { status: "error", message: err instanceof Error ? err.message : "Stem separation failed." },
      });
    }
  }, [track, update]);

  /** Sets BPM or key by hand when detection is off. */
  const correct = useCallback(
    (patch: Partial<Pick<StudioTrack, "bpm" | "camelot">>) => track && update(track.hash, patch),
    [track, update]
  );

  const clear = useCallback(() => {
    gate.cancel();
    setTrack(null);
    setLoading(false);
  }, [gate]);

  return { track, loading, error, load, separate, correct, clear };
}

export type StudioDeck = ReturnType<typeof useStudioTrack>;
