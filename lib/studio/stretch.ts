"use client";

/**
 * Time-stretch and pitch-shift with Signalsmith Stretch (MIT, WASM in an
 * AudioWorklet), rendered offline. Formants are compensated so a shifted
 * vocal keeps its character. Latency is compensated by the library (measured
 * within ~2 ms in Chromium).
 */
import SignalsmithStretch from "signalsmith-stretch";
import type { StereoChannels } from "@/lib/studio/separator-protocol";

export async function stretch(
  audio: StereoChannels,
  sampleRate: number,
  { rate = 1, semitones = 0 }: { rate?: number; semitones?: number }
): Promise<StereoChannels> {
  if (rate === 1 && semitones === 0) return { left: audio.left.slice(), right: audio.right.slice() };
  const context = new OfflineAudioContext(2, Math.max(1, Math.ceil(audio.left.length / rate)), sampleRate);
  const node = await SignalsmithStretch(context);
  node.connect(context.destination);
  await node.addBuffers([audio.left, audio.right]);
  node.schedule({ active: true, input: 0, output: 0, rate, semitones, formantCompensation: true, formantBaseHz: 0 });
  const rendered = await context.startRendering();
  return { left: rendered.getChannelData(0).slice(), right: rendered.getChannelData(1).slice() };
}
