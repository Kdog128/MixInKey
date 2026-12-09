/// <reference lib="webworker" />
/**
 * Stem separation worker: HTDemucs (ONNX) through onnxruntime-web, WebGPU
 * when the browser has an adapter, WASM otherwise. The model is downloaded
 * once, checked against its SHA-256 and kept in Cache Storage. Audio never
 * leaves the browser.
 */
import * as ort from "onnxruntime-web/webgpu";
import { prepareModelInput, standaloneIspec, standaloneMask } from "demucs-web";
import {
  SEGMENT_SAMPLES,
  STEM_NAMES,
  addWeight,
  normalizeOverlap,
  overlapAdd,
  segmentOffsets,
  segmentWeight,
} from "@/lib/studio/separation";
import type { Backend, SeparateRequest, SeparatorMessage, Stems } from "@/lib/studio/separator-protocol";

declare const self: DedicatedWorkerGlobalScope;

ort.env.wasm.wasmPaths = "/ort/";
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

const MODEL_CACHE = "mixinkey-stem-models";
let session: { url: string; backend: Backend; session: ort.InferenceSession } | null = null;

const post = (message: SeparatorMessage, transfer: Transferable[] = []) => self.postMessage(message, transfer);

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function modelBytes(id: number, url: string, expected: string): Promise<ArrayBuffer> {
  const cache = await caches.open(MODEL_CACHE);
  const cached = await cache.match(url);
  if (cached) return cached.arrayBuffer();

  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Model download failed (${response.status})`);
  const total = Number(response.headers.get("Content-Length")) || 0;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let done = 0;
  for (;;) {
    const { done: finished, value } = await reader.read();
    if (finished) break;
    chunks.push(value);
    done += value.length;
    post({ type: "progress", id, phase: "download", done, total });
  }
  const bytes = new Uint8Array(done);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const hash = await sha256(bytes.buffer);
  if (hash !== expected) throw new Error("The stem model didn't match its checksum, so it wasn't used.");
  await cache.put(url, new Response(bytes.buffer, { headers: { "Content-Type": "application/octet-stream" } }));
  return bytes.buffer;
}

interface Adapter {
  isFallbackAdapter?: boolean;
  info?: { isFallbackAdapter?: boolean };
}

/** WebGPU on a real GPU; a software (fallback) adapter is slower than WASM, so it doesn't count. */
async function pickBackend(): Promise<Backend> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(o?: object): Promise<Adapter | null> } }).gpu;
  const adapter = gpu ? await gpu.requestAdapter({ powerPreference: "high-performance" }).catch(() => null) : null;
  const software = adapter?.info?.isFallbackAdapter ?? adapter?.isFallbackAdapter ?? false;
  return adapter && !software ? "webgpu" : "wasm";
}

async function getSession(id: number, url: string, sha: string) {
  if (session?.url === url) return session;
  const bytes = await modelBytes(id, url, sha);
  const backend = await pickBackend();
  post({ type: "progress", id, phase: "load", backend });
  const created = await ort.InferenceSession.create(bytes, {
    executionProviders: [backend],
    graphOptimizationLevel: "basic",
  });
  session = { url, backend, session: created };
  return session;
}

async function separate(request: SeparateRequest) {
  const started = performance.now();
  const { id, left, right } = request;
  const { session: model, backend } = await getSession(id, request.modelUrl, request.modelSha256);
  const total = left.length;
  const stems = Object.fromEntries(
    STEM_NAMES.map((name) => [name, { left: new Float32Array(total), right: new Float32Array(total) }])
  ) as Stems;
  const weights = new Float32Array(total);
  const weight = segmentWeight();
  const offsets = segmentOffsets(total);

  for (const [index, offset] of offsets.entries()) {
    const segLeft = new Float32Array(SEGMENT_SAMPLES);
    const segRight = new Float32Array(SEGMENT_SAMPLES);
    segLeft.set(left.subarray(offset, offset + SEGMENT_SAMPLES));
    segRight.set(right.subarray(offset, offset + SEGMENT_SAMPLES));
    const input = prepareModelInput(segLeft, segRight);
    const feeds: Record<string, ort.Tensor> = {
      [model.inputNames[0]]: new ort.Tensor("float32", input.waveform, [1, 2, SEGMENT_SAMPLES]),
    };
    if (model.inputNames.length > 1) {
      feeds[model.inputNames[1]] = new ort.Tensor("float32", input.magSpec, [1, 4, 2048, 336]);
    }
    const outputs = await model.run(feeds);
    const time = Object.values(outputs).find((t) => t.dims.length === 4)!;
    const freq = Object.values(outputs).find((t) => t.dims.length === 5);
    const timeData = time.data as Float32Array;
    const specs = freq ? standaloneMask(freq.data as Float32Array) : null;

    STEM_NAMES.forEach((name, stem) => {
      const fromFreq = specs ? standaloneIspec(specs[stem], SEGMENT_SAMPLES) : null;
      for (const [channel, key] of (["left", "right"] as const).entries()) {
        const base = (stem * 2 + channel) * SEGMENT_SAMPLES;
        const chunk = timeData.slice(base, base + SEGMENT_SAMPLES);
        if (fromFreq) for (let i = 0; i < SEGMENT_SAMPLES; i++) chunk[i] += fromFreq[key][i];
        overlapAdd(stems[name][key], chunk, offset, weight);
      }
    });
    addWeight(weights, offset, weight);
    Object.values(outputs).forEach((t) => t.dispose());
    post({ type: "progress", id, phase: "separate", done: index + 1, total: offsets.length });
  }

  const transfer: Transferable[] = [];
  for (const name of STEM_NAMES) {
    for (const key of ["left", "right"] as const) {
      normalizeOverlap(stems[name][key], weights);
      transfer.push(stems[name][key].buffer);
    }
  }
  post({ type: "done", id, stems, backend, ms: Math.round(performance.now() - started) }, transfer);
}

self.onmessage = (event: MessageEvent<SeparateRequest>) => {
  if (event.data?.type !== "separate") return;
  separate(event.data).catch((error: unknown) =>
    post({ type: "error", id: event.data.id, message: error instanceof Error ? error.message : String(error) })
  );
};
