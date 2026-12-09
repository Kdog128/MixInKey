/**
 * Overlap-add over fixed-length model segments, the way Demucs' own
 * `apply_model` does it: a segment starts every stride until the end of the
 * track, each output is weighted by a triangular window, and the sum is
 * divided by the summed weights. Used by the stem separation worker; pure so
 * it can be tested without the model.
 */

/** HTDemucs' fixed input: 7.8 s at 44.1 kHz. */
export const SEGMENT_SAMPLES = 343_980;
/** 25% overlap between neighbouring segments. */
export const SEGMENT_STRIDE = Math.floor(SEGMENT_SAMPLES * 0.75);
export const MODEL_SAMPLE_RATE = 44_100;

/** The model's output order. */
export const STEM_NAMES = ["drums", "bass", "other", "vocals"] as const;
export type StemName = (typeof STEM_NAMES)[number];

/** Where each segment starts: every stride, from 0 until the end of the track. */
export function segmentOffsets(total: number, stride: number = SEGMENT_STRIDE): number[] {
  const offsets: number[] = [];
  for (let offset = 0; offset < total; offset += stride) offsets.push(offset);
  return offsets;
}

/** Triangular weight rising 1…n/2 and falling back to 1, never zero. */
export function segmentWeight(length: number = SEGMENT_SAMPLES): Float32Array {
  const weight = new Float32Array(length);
  const half = Math.floor(length / 2);
  for (let i = 0; i < length; i++) weight[i] = i < half ? i + 1 : length - i;
  const peak = Math.max(half, length - half);
  for (let i = 0; i < length; i++) weight[i] /= peak;
  return weight;
}

/** Adds `chunk` (model output for the segment at `offset`) into `target`, weighted. */
export function overlapAdd(target: Float32Array, chunk: Float32Array, offset: number, weight: Float32Array): void {
  const length = Math.min(chunk.length, target.length - offset);
  for (let i = 0; i < length; i++) target[offset + i] += chunk[i] * weight[i];
}

/** Records the segment at `offset` in the summed weights (once per segment, not per stem). */
export function addWeight(weights: Float32Array, offset: number, weight: Float32Array): void {
  const length = Math.min(weight.length, weights.length - offset);
  for (let i = 0; i < length; i++) weights[offset + i] += weight[i];
}

/** Divides the weighted sum by the summed weights, in place. */
export function normalizeOverlap(target: Float32Array, weights: Float32Array): void {
  for (let i = 0; i < target.length; i++) if (weights[i] > 0) target[i] /= weights[i];
}
