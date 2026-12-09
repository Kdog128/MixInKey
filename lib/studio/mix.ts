/** Sample-level mixing helpers for Studio renders. Pure. */
import type { StereoChannels } from "@/lib/studio/separator-protocol";

/** Copies `from`…`to` of a stereo source (zero-padded past the end). */
export function slice(audio: StereoChannels, from: number, to: number): StereoChannels {
  const length = Math.max(0, to - from);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    left[i] = audio.left[from + i] ?? 0;
    right[i] = audio.right[from + i] ?? 0;
  }
  return { left, right };
}

/** Adds `source × gain` into `target` starting at sample `at`, with short fades at both ends. */
export function mixInto(
  target: StereoChannels,
  source: StereoChannels,
  at: number,
  gain = 1,
  fadeSamples = 441
): void {
  const length = source.left.length;
  for (let i = 0; i < length; i++) {
    const t = at + i;
    if (t < 0 || t >= target.left.length) continue;
    const fade = Math.min(1, (i + 1) / fadeSamples, (length - i) / fadeSamples) * gain;
    target.left[t] += source.left[i] * fade;
    target.right[t] += source.right[i] * fade;
  }
}

/** Scales the whole render down so its peak sits at `ceiling` (never up). */
export function limitPeak(audio: StereoChannels, ceiling = 0.98): StereoChannels {
  let peak = 0;
  for (let i = 0; i < audio.left.length; i++) peak = Math.max(peak, Math.abs(audio.left[i]), Math.abs(audio.right[i]));
  if (peak <= ceiling) return audio;
  const gain = ceiling / peak;
  return { left: audio.left.map((v) => v * gain), right: audio.right.map((v) => v * gain) };
}
