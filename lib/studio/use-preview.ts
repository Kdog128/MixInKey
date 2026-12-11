"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toAudioBuffer } from "@/lib/studio/audio";
import type { StereoChannels } from "@/lib/studio/separator-protocol";

type Loop = { start: number; end: number };

/**
 * The preview voice outside React: one source at a time (playing something
 * stops what was playing), and nothing plays once it's disposed, so a render
 * that finishes after the Studio unmounts can't start a loop nobody can stop.
 */
export function previewVoice(onPlaying: (key: string | null) => void) {
  let context: AudioContext | null = null;
  let source: AudioBufferSourceNode | null = null;
  let disposed = false;
  return {
    play(key: string, audio: StereoChannels, sampleRate: number, loop?: Loop) {
      if (disposed) return;
      source?.stop();
      context ??= new AudioContext();
      const ctx = context;
      void ctx.resume();
      const node = ctx.createBufferSource();
      node.buffer = toAudioBuffer(ctx, audio, sampleRate);
      if (loop) {
        node.loop = true;
        node.loopStart = loop.start;
        node.loopEnd = loop.end;
      }
      node.connect(ctx.destination);
      node.onended = () => {
        if (source === node) {
          source = null;
          onPlaying(null);
        }
      };
      node.start(0, loop?.start ?? 0);
      source = node;
      onPlaying(key);
    },
    stop() {
      source?.stop();
      source = null;
      onPlaying(null);
    },
    dispose() {
      disposed = true;
      source?.stop();
      source = null;
      void context?.close();
      context = null;
    },
  };
}

/** One shared preview voice for the Studio: playing something stops what was playing. */
export function usePreview() {
  const voice = useRef<ReturnType<typeof previewVoice> | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  // Made in the effect (and disposed in its cleanup), so a remount gets a fresh voice and an unmounted one stays silent.
  useEffect(() => {
    const current = previewVoice(setPlaying);
    voice.current = current;
    return () => current.dispose();
  }, []);

  const stop = useCallback(() => voice.current?.stop(), []);
  const play = useCallback(
    (key: string, audio: StereoChannels, sampleRate: number, loop?: Loop) => voice.current?.play(key, audio, sampleRate, loop),
    []
  );
  const toggle = useCallback(
    (key: string, audio: StereoChannels, sampleRate: number, loop?: Loop) =>
      playing === key ? stop() : play(key, audio, sampleRate, loop),
    [playing, play, stop]
  );

  return { playing, play, stop, toggle };
}

export type Preview = ReturnType<typeof usePreview>;

/** Whether the preview voice is playing something of `deck` (keys are "<deck>:full" or "<deck>:<stem>"). */
export const playsDeck = (playing: string | null, deck: string): boolean => playing != null && playing.startsWith(`${deck}:`);
