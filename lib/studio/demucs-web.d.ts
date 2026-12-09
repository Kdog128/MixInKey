// demucs-web ships plain ESM without types; only the helpers the worker uses.
declare module "demucs-web" {
  export const CONSTANTS: { TRAINING_SAMPLES: number; MODEL_SPEC_BINS: number; MODEL_SPEC_FRAMES: number };
  export function prepareModelInput(
    left: Float32Array,
    right: Float32Array
  ): { waveform: Float32Array; magSpec: Float32Array };
  export function standaloneMask(freq: Float32Array): unknown[];
  export function standaloneIspec(
    spec: unknown,
    length: number
  ): { left: Float32Array; right: Float32Array };
}
