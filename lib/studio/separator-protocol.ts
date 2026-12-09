/** Messages between `separator.ts` (page) and `separator.worker.ts`. */
import type { StemName } from "@/lib/studio/separation";

export interface StereoChannels {
  left: Float32Array;
  right: Float32Array;
}

export type Stems = Record<StemName, StereoChannels>;

export type Backend = "webgpu" | "wasm";

export interface SeparateRequest {
  type: "separate";
  id: number;
  left: Float32Array;
  right: Float32Array;
  modelUrl: string;
  modelSha256: string;
}

export type SeparatorMessage =
  | { type: "progress"; id: number; phase: "download"; done: number; total: number }
  | { type: "progress"; id: number; phase: "load"; backend: Backend }
  | { type: "progress"; id: number; phase: "separate"; done: number; total: number }
  | { type: "done"; id: number; stems: Stems; backend: Backend; ms: number }
  | { type: "error"; id: number; message: string };
