// Worker thread: download a 30 s preview, decode it with ffmpeg, and run the same
// Essentia.js extractors as the browser worker (public/essentia/worker.js).
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { parentPort } from "node:worker_threads";

const require = createRequire(import.meta.url);
const wasm = require("essentia.js/dist/essentia-wasm.umd.js");
const Essentia = require("essentia.js/dist/essentia.js-core.umd.js");
const essentia = new Essentia(wasm);

const RATE = 44100;
const MIN_BPM = 40;
const MAX_BPM = 208;
const MIN_KEY_STRENGTH = 0.12;

function decode(mp3) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "ffmpeg",
      ["-v", "error", "-i", "pipe:0", "-f", "f32le", "-ac", "1", "-ar", String(RATE), "pipe:1"],
      { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(new Float32Array(stdout.buffer, stdout.byteOffset, stdout.byteLength / 4)))
    );
    child.stdin.end(mp3);
  });
}

async function analyze({ url, profile }) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return { error: `preview_${res.status}` };
  const samples = await decode(Buffer.from(await res.arrayBuffer()));
  if (samples.length < RATE * 5) return { error: "short_preview" };
  const vector = essentia.arrayToVector(samples);
  let rhythm;
  try {
    rhythm = essentia.RhythmExtractor2013(vector, MAX_BPM, "degara", MIN_BPM);
    const key = essentia.KeyExtractor(vector, true, 4096, 4096, 12, 3500, 60, 25, 0.2, profile, RATE);
    const bpm = Number(rhythm.bpm);
    if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) return { error: "unusable_bpm" };
    if (!key.key || !["major", "minor"].includes(key.scale)) return { error: "unusable_key" };
    if (key.strength < MIN_KEY_STRENGTH) return { error: "low_key_strength" };
    return { bpm, key: `${key.key} ${key.scale}`, strength: key.strength };
  } finally {
    // Embind vectors live in WASM memory until deleted; a reused worker would otherwise grow per track.
    for (const output of [rhythm?.ticks, rhythm?.estimates, rhythm?.bpmIntervals]) output?.delete?.();
    vector.delete?.();
  }
}

parentPort.on("message", async (job) => {
  try {
    parentPort.postMessage(await analyze(job));
  } catch (err) {
    parentPort.postMessage({ error: err instanceof Error ? err.message : "failed" });
  }
});
