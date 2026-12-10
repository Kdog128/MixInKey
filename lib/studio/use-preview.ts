"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toAudioBuffer } from "@/lib/studio/audio";
import type { StereoChannels } from "@/lib/studio/separator-protocol";

/** One shared preview voice for the Studio: playing something stops what was playing. */
export function usePreview() {
  const context = useRef<AudioContext | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  const stop = useCallback(() => {
    source.current?.stop();
    source.current = null;
    setPlaying(null);
  }, []);

  const play = useCallback(
    (key: string, audio: StereoChannels, sampleRate: number, loop?: { start: number; end: number }) => {
      source.current?.stop();
      context.current ??= new AudioContext();
      const ctx = context.current;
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
        if (source.current === node) {
          source.current = null;
          setPlaying(null);
        }
      };
      node.start(0, loop?.start ?? 0);
      source.current = node;
      setPlaying(key);
    },
    []
  );

  const toggle = useCallback(
    (key: string, audio: StereoChannels, sampleRate: number, loop?: { start: number; end: number }) =>
      playing === key ? stop() : play(key, audio, sampleRate, loop),
    [playing, play, stop]
  );

  useEffect(() => () => {
    source.current?.stop();
    void context.current?.close();
  }, []);

  return { playing, play, stop, toggle };
}

export type Preview = ReturnType<typeof usePreview>;

/** Whether the preview voice is playing something of `deck` (keys are "<deck>:full" or "<deck>:<stem>"). */
export const playsDeck = (playing: string | null, deck: string): boolean => playing != null && playing.startsWith(`${deck}:`);
