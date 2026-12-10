"use client";

/**
 * Browser audio helpers for the Studio: decode a picked file to 44.1 kHz
 * stereo (the stem model's rate), mix channels, and slice by time. Everything
 * stays in memory in the page.
 */
import { MODEL_SAMPLE_RATE } from "@/lib/studio/separation";
import type { StereoChannels } from "@/lib/studio/separator-protocol";

export interface StudioAudio extends StereoChannels {
  sampleRate: number;
}

/** Decodes any format the browser supports and resamples to 44.1 kHz stereo. */
export async function decodeAudioFile(file: Blob): Promise<StudioAudio> {
  const context = new OfflineAudioContext({ numberOfChannels: 2, length: 1, sampleRate: MODEL_SAMPLE_RATE });
  const buffer = await context.decodeAudioData(await file.arrayBuffer());
  const left = buffer.getChannelData(0).slice();
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1).slice() : left.slice();
  return { left, right, sampleRate: buffer.sampleRate };
}

/** Sums equal-length stereo sources. */
export function mixStereo(sources: StereoChannels[]): StereoChannels {
  const length = Math.max(0, ...sources.map((s) => s.left.length));
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (const source of sources) {
    for (let i = 0; i < source.left.length; i++) {
      left[i] += source.left[i];
      right[i] += source.right[i];
    }
  }
  return { left, right };
}

export function toAudioBuffer(context: BaseAudioContext, audio: StereoChannels, sampleRate: number): AudioBuffer {
  const buffer = context.createBuffer(2, Math.max(1, audio.left.length), sampleRate);
  buffer.copyToChannel(audio.left as Float32Array<ArrayBuffer>, 0);
  buffer.copyToChannel(audio.right as Float32Array<ArrayBuffer>, 1);
  return buffer;
}
