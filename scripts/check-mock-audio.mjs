#!/usr/bin/env node
/**
 * check-mock-audio.mjs — what the in-browser Essentia.js fallback detects for
 * each synthesized mock preview clip, versus the BPM/key the clip was written in.
 *
 * Renders every clip in memory with `lib/mock/audio.ts` (the same code the mock
 * Deezer preview CDN serves), then runs Essentia.js from node_modules using the
 * build the browser worker loads (essentia-wasm.web.js/.wasm +
 * essentia.js-core.umd.js) with exactly the worker's calls and acceptance rules
 * (public/essentia/worker.js):
 *   RhythmExtractor2013(vector, 208, "degara", 40)
 *   KeyExtractor(vector, true, 4096, 4096, 12, 3500, 60, 25, 0.2, "bgate", 44100)
 *   accept when 40 ≤ BPM ≤ 208, scale is major/minor, key strength ≥ 0.12.
 *
 * Usage (repo root, after `pnpm install`):
 *   node scripts/check-mock-audio.mjs [--rate 48000]
 *
 * `--rate N` mimics a browser whose AudioContext runs at N Hz: the clip is
 * resampled to N (linear) and then put through the worker's own naive
 * downsample() back to 44.1 kHz. A report, not a test: always exits 0.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MOCK_AUDIO_CLIPS, SAMPLE_RATE, renderClip } from "../lib/mock/audio.ts";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ESSENTIA_DIST = join(REPO_ROOT, "node_modules", "essentia.js", "dist");
const MIN_BPM = 40;
const MAX_BPM = 208;
const MIN_KEY_STRENGTH = 0.12;

const PITCH_CLASS = { C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11 };
const CAMELOT_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];
const CAMELOT_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];

function camelot(key, scale) {
  const pc = PITCH_CLASS[key];
  if (pc === undefined || (scale !== "major" && scale !== "minor")) return "?";
  return scale === "minor" ? `${CAMELOT_MINOR[pc]}A` : `${CAMELOT_MAJOR[pc]}B`;
}

/** Linear-interpolation resample (stands in for the browser's decoder resampling). */
function resample(samples, toRate) {
  if (toRate === SAMPLE_RATE) return samples;
  const ratio = SAMPLE_RATE / toRate;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const x = i * ratio;
    const j = Math.floor(x);
    out[i] = samples[j] + (samples[Math.min(j + 1, samples.length - 1)] - samples[j]) * (x - j);
  }
  return out;
}

/** The worker's nearest-sample decimation to 44.1 kHz. */
function downsample(samples, fromRate) {
  if (fromRate === SAMPLE_RATE) return samples;
  const ratio = fromRate / SAMPLE_RATE;
  const out = new Float32Array(Math.max(1, Math.floor(samples.length / ratio)));
  for (let i = 0; i < out.length; i++) out[i] = samples[Math.min(samples.length - 1, Math.floor(i * ratio))];
  return out;
}

/** Loads the browser build in Node; the web glue only needs `window`/`document` shims and the wasm bytes. */
async function loadEssentia() {
  const require = createRequire(join(REPO_ROOT, "package.json"));
  const Essentia = require(join(ESSENTIA_DIST, "essentia.js-core.umd.js"));
  globalThis.window ??= globalThis;
  globalThis.document ??= { currentScript: null, title: "" };
  const factory = require(join(ESSENTIA_DIST, "essentia-wasm.web.js"));
  const wasm = await factory({ wasmBinary: readFileSync(join(ESSENTIA_DIST, "essentia-wasm.web.wasm")) });
  return new Essentia(wasm);
}

/** The wasm glue console.log()s every heap resize; keep the report readable. */
function quietly(fn) {
  const log = console.log;
  console.log = (...args) => !/^Heap resize call/.test(String(args[0])) && log(...args);
  try {
    return fn();
  } finally {
    console.log = log;
  }
}

function analyze(essentia, samples) {
  const vector = essentia.arrayToVector(samples);
  try {
    const rhythm = essentia.RhythmExtractor2013(vector, MAX_BPM, "degara", MIN_BPM);
    const k = essentia.KeyExtractor(vector, true, 4096, 4096, 12, 3500, 60, 25, 0.2, "bgate", SAMPLE_RATE);
    const bpm = Number(rhythm?.bpm);
    const key = String(k?.key ?? "").trim();
    const scale = String(k?.scale ?? "").trim().toLowerCase();
    const strength = Number(k?.strength);
    let verdict = "accept";
    if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) verdict = "reject: unusable_bpm";
    else if (!key || (scale !== "major" && scale !== "minor")) verdict = "reject: unusable_key";
    else if (Number.isFinite(strength) && strength < MIN_KEY_STRENGTH) verdict = "reject: low_key_strength";
    return { bpm, key, scale, strength, verdict };
  } finally {
    vector.delete?.();
  }
}

function bpmVerdict(intended, bpm) {
  const diff = Math.round((bpm - intended) * 10) / 10 || 0;
  const signed = `${diff >= 0 ? "+" : ""}${diff.toFixed(1)}`;
  if (Math.abs(diff) <= 1.5) return `yes (${signed})`;
  if (Math.abs(bpm - intended * 2) <= 3) return "double";
  if (Math.abs(bpm - intended / 2) <= 1) return "half";
  return `no (${signed})`;
}

function keyVerdict(intendedCamelot, detected) {
  if (detected === intendedCamelot) return "yes";
  if (detected === "?") return "no";
  const [n1, l1] = [Number.parseInt(intendedCamelot, 10), intendedCamelot.slice(-1)];
  const [n2, l2] = [Number.parseInt(detected, 10), detected.slice(-1)];
  if (n1 === n2) return "relative";
  if (l1 === l2 && ((n1 - n2 + 12) % 12 === 1 || (n2 - n1 + 12) % 12 === 1)) return "adjacent";
  return "no";
}

async function main() {
  const rateArg = process.argv.find((a, i, all) => a.startsWith("--rate") && (a.includes("=") || all[i + 1]));
  const rate = rateArg
    ? Number(rateArg.includes("=") ? rateArg.split("=")[1] : process.argv[process.argv.indexOf(rateArg) + 1])
    : SAMPLE_RATE;
  const essentia = await loadEssentia();
  console.log(`Essentia.js ${essentia.version} (browser wasm build); browser AudioContext rate modelled: ${rate} Hz\n`);

  const head = ["clip", "intended", "detected bpm", "bpm ok", "detected key", "camelot", "strength", "key ok", "worker"];
  const rows = [];
  for (const [clip, intent] of Object.entries(MOCK_AUDIO_CLIPS)) {
    const samples = downsample(resample(renderClip(clip), rate), rate);
    const r = quietly(() => analyze(essentia, samples));
    const detected = camelot(r.key, r.scale);
    rows.push([
      clip,
      `${intent.bpm} ${intent.key} (${intent.camelot})`,
      Number.isFinite(r.bpm) ? r.bpm.toFixed(1) : String(r.bpm),
      bpmVerdict(intent.bpm, r.bpm),
      `${r.key} ${r.scale}`,
      detected,
      Number.isFinite(r.strength) ? r.strength.toFixed(3) : "-",
      keyVerdict(intent.camelot, detected),
      r.verdict,
    ]);
  }

  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  console.log(line(head));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const r of rows) console.log(line(r));
}

main()
  .catch((err) => console.error(err))
  .finally(() => process.exit(0));
