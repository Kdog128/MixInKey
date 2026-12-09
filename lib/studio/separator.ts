"use client";

/**
 * Page side of stem separation: one shared worker, one job at a time.
 * The model is the HTDemucs v4 ONNX export from Hugging Face, pinned to a
 * revision and checked against its SHA-256 (override with
 * NEXT_PUBLIC_STEM_MODEL_URL / NEXT_PUBLIC_STEM_MODEL_SHA256).
 */
import type {
  Backend,
  SeparateRequest,
  SeparatorMessage,
  StereoChannels,
  Stems,
} from "@/lib/studio/separator-protocol";

export const STEM_MODEL = {
  url:
    process.env.NEXT_PUBLIC_STEM_MODEL_URL ??
    "https://huggingface.co/timcsy/demucs-web-onnx/resolve/92e33df61cfc9eb820272aaa62d2ef6dcf4d950d/htdemucs_embedded.onnx",
  sha256:
    process.env.NEXT_PUBLIC_STEM_MODEL_SHA256 ??
    "e5e425c17683f163a472462eb5f5a4ffcd11c31858d57fbd0833b012d8b88077",
  megabytes: 172,
};

export type SeparationProgress =
  | { phase: "download"; done: number; total: number }
  | { phase: "load"; backend: Backend }
  | { phase: "separate"; done: number; total: number };

let worker: Worker | null = null;
let nextId = 0;
let queue: Promise<unknown> = Promise.resolve();

function getWorker(): Worker {
  worker ??= new Worker(new URL("./separator.worker.ts", import.meta.url), { type: "module" });
  return worker;
}

/** Splits 44.1 kHz stereo audio into drums, bass, other and vocals in a worker. */
export function separateStems(
  audio: StereoChannels,
  onProgress: (progress: SeparationProgress) => void = () => {}
): Promise<{ stems: Stems; backend: Backend; ms: number }> {
  const job = queue.then(
    () =>
      new Promise<{ stems: Stems; backend: Backend; ms: number }>((resolve, reject) => {
        const w = getWorker();
        const id = ++nextId;
        const handle = (event: MessageEvent<SeparatorMessage>) => {
          const message = event.data;
          if (message.id !== id) return;
          if (message.type === "progress") {
            const { type: _type, id: _id, ...progress } = message;
            onProgress(progress as SeparationProgress);
            return;
          }
          w.removeEventListener("message", handle);
          w.removeEventListener("error", fail);
          w.removeEventListener("messageerror", fail);
          if (message.type === "done") resolve(message);
          else reject(new Error(message.message));
        };
        const fail = (event: ErrorEvent | MessageEvent) => {
          w.removeEventListener("message", handle);
          w.removeEventListener("error", fail);
          worker = null;
          w.terminate();
          const detail = event instanceof ErrorEvent && event.message ? `: ${event.message}` : "";
          reject(new Error(`The stem separator stopped${detail}`));
        };
        w.addEventListener("message", handle);
        w.addEventListener("error", fail);
        w.addEventListener("messageerror", fail);
        const left = audio.left.slice();
        const right = audio.right.slice();
        const request: SeparateRequest = {
          type: "separate",
          id,
          left,
          right,
          modelUrl: STEM_MODEL.url,
          modelSha256: STEM_MODEL.sha256,
        };
        w.postMessage(request, [left.buffer, right.buffer]);
      })
  );
  queue = job.catch(() => undefined);
  return job;
}
