#!/usr/bin/env node
/**
 * check-mock-audio.mjs
 *
 * Reports what the in-browser Essentia.js fallback would detect for each mock
 * preview clip in public/mock/audio/*.mp3 (made by generate-mock-audio.mjs).
 *
 * For each MP3 it:
 *   1. decodes to mono float PCM with `ffmpeg -f f32le` (44.1 kHz by default),
 *   2. runs Essentia.js from node_modules/essentia.js using the SAME build the
 *      browser worker loads (essentia-wasm.web.js + .web.wasm +
 *      essentia.js-core.umd.js) and EXACTLY the worker's calls:
 *        RhythmExtractor2013(vector, 208, "degara", 40)
 *        KeyExtractor(vector, true, 4096, 4096, 12, 3500, 60, 25, 0.2, "bgate", 44100)
 *   3. applies the worker's acceptance rules (BPM 40-208, scale major/minor,
 *      key strength >= 0.12) and compares with the BPM/key in the file name
 *      (e.g. "deep-house-122-am.mp3" = 122 BPM, A minor; "fsm" = F# minor;
 *      "c" = C major).
 *
 * Usage (from the repo root; needs `ffmpeg` on PATH and node_modules installed):
 *
 *   node scripts/check-mock-audio.mjs [--rate 48000] [file.mp3 ...]
 *
 * --rate N decodes at N Hz and then applies the worker's own naive
 * downsample() to 44.1 kHz, mimicking a browser whose AudioContext runs at N Hz.
 * This is a report, not a test: it always exits 0.
 */

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const AUDIO_DIR = join(REPO_ROOT, "public", "mock", "audio");
const ESSENTIA_DIST = join(REPO_ROOT, "node_modules", "essentia.js", "dist");

// Mirrors public/essentia/worker.js.
const TARGET_RATE = 44100;
const MIN_BPM = 40;
const MAX_BPM = 208;
const MIN_KEY_STRENGTH = 0.12;

const PITCH_CLASS = {
  C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, Gb: 6,
  G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11,
};
// Camelot number by pitch class, for minor (A) and major (B) keys.
const CAMELOT_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];
const CAMELOT_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];

function camelot(key, scale) {
  const pc = PITCH_CLASS[key];
  if (pc === undefined || (scale !== "major" && scale !== "minor")) return "?";
  return scale === "minor" ? `${CAMELOT_MINOR[pc]}A` : `${CAMELOT_MAJOR[pc]}B`;
}

/** "deep-house-122-am.mp3" -> { bpm: 122, key: "A", scale: "minor" }. */
function parseIntent(file) {
  const m = /-(\d+(?:\.\d+)?)-([a-g])(s|b)?(m)?\.mp3$/i.exec(file);
  if (!m) return null;
  const key = m[2].toUpperCase() + (m[3]?.toLowerCase() === "s" ? "#" : m[3] ? "b" : "");
  return { bpm: Number(m[1]), key, scale: m[4] ? "minor" : "major" };
}

/** Same nearest-sample decimation as the worker's downsample(). */
function downsample(samples, fromRate) {
  if (fromRate === TARGET_RATE) return samples;
  const ratio = fromRate / TARGET_RATE;
  const length = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = samples[Math.min(samples.length - 1, Math.floor(i * ratio))];
  }
  return out;
}

function decode(path, rate) {
  const res = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-i", path, "-ac", "1", "-ar", String(rate), "-f", "f32le", "-"],
    { maxBuffer: 256 * 1024 * 1024 }
  );
  if (res.error || res.status !== 0) {
    throw new Error(`ffmpeg decode failed: ${res.error?.message ?? res.stderr.toString().trim()}`);
  }
  const buf = res.stdout;
  // Copy into a fresh, aligned Float32Array.
  return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (buf.length - (buf.length % 4))));
}

/**
 * Load the browser build in Node: the web glue only checks for `window` and
 * reads `document.currentScript` (the worker shims `document` the same way),
 * and we hand it the .wasm bytes directly so it never needs fetch(). Falls
 * back to the package's Node UMD build (same Essentia version, different
 * compile) if that ever stops working.
 */
async function loadEssentia() {
  const require = createRequire(join(REPO_ROOT, "package.json"));
  const Essentia = require(join(ESSENTIA_DIST, "essentia.js-core.umd.js"));
  try {
    globalThis.window ??= globalThis;
    globalThis.document ??= { currentScript: null, title: "" };
    const factory = require(join(ESSENTIA_DIST, "essentia-wasm.web.js"));
    const wasmModule = await factory({ wasmBinary: readFileSync(join(ESSENTIA_DIST, "essentia-wasm.web.wasm")) });
    return { essentia: new Essentia(wasmModule), build: "essentia-wasm.web.js/.wasm (same as browser worker)" };
  } catch (err) {
    const wasmModule = require(join(ESSENTIA_DIST, "essentia-wasm.umd.js"));
    if (!wasmModule.calledRun) {
      await new Promise((resolveReady) => {
        wasmModule.onRuntimeInitialized = resolveReady;
      });
    }
    return {
      essentia: new Essentia(wasmModule),
      build: `essentia-wasm.umd.js (fallback; web build failed: ${err instanceof Error ? err.message : err})`,
    };
  }
}

/** The wasm glue console.log()s every heap resize; keep the report readable. */
function withoutHeapLogs(fn) {
  const log = console.log;
  console.log = (...args) => {
    if (!/^Heap resize call/.test(String(args[0]))) log(...args);
  };
  try {
    return fn();
  } finally {
    console.log = log;
  }
}

/** Exactly the worker's analysis + acceptance logic. */
function analyze(essentia, samples) {
  const vector = essentia.arrayToVector(samples);
  try {
    const rhythm = essentia.RhythmExtractor2013(vector, MAX_BPM, "degara", MIN_BPM);
    const keyResult = essentia.KeyExtractor(vector, true, 4096, 4096, 12, 3500, 60, 25, 0.2, "bgate", TARGET_RATE);
    const bpm = Number(rhythm?.bpm);
    const key = String(keyResult?.key ?? "").trim();
    const scale = String(keyResult?.scale ?? "").trim().toLowerCase();
    const strength = Number(keyResult?.strength);
    let verdict = "ok";
    if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) verdict = "unusable_bpm";
    else if (!key || (scale !== "major" && scale !== "minor")) verdict = "unusable_key";
    else if (Number.isFinite(strength) && strength < MIN_KEY_STRENGTH) verdict = "low_key_strength";
    return { bpm, key, scale, strength, verdict };
  } finally {
    vector.delete?.();
  }
}

function keyMatch(intent, key, scale) {
  if (!intent) return "-";
  const want = PITCH_CLASS[intent.key];
  const got = PITCH_CLASS[key];
  if (got === undefined) return "no";
  if (got === want && scale === intent.scale) return "yes";
  if (got === want) return "parallel";
  const relative = intent.scale === "minor" ? (want + 3) % 12 : (want + 9) % 12;
  if (got === relative && scale !== intent.scale) return "relative";
  if (camelot(key, scale) !== "?" && camelot(key, scale).slice(-1) === (intent.scale === "minor" ? "A" : "B")) {
    const a = Number.parseInt(camelot(key, scale), 10);
    const b = Number.parseInt(camelot(intent.key, intent.scale), 10);
    if ((a - b + 12) % 12 === 1 || (b - a + 12) % 12 === 1) return "adjacent";
  }
  return "no";
}

function bpmMatch(intent, bpm) {
  if (!intent || !Number.isFinite(bpm)) return "-";
  const diff = Math.round((bpm - intent.bpm) * 10) / 10 || 0;
  const signed = `${diff >= 0 ? "+" : ""}${diff.toFixed(1)}`;
  if (Math.abs(diff) <= 1.5) return `yes (${signed})`;
  for (const [factor, label] of [[2, "double"], [0.5, "half"], [1.5, "x1.5"], [2 / 3, "x2/3"]]) {
    if (Math.abs(bpm - intent.bpm * factor) <= 1.5 * factor) return label;
  }
  return `no (${signed})`;
}

async function main() {
  const args = process.argv.slice(2);
  let rate = TARGET_RATE;
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--rate") rate = Number(args[++i]);
    else if (args[i].startsWith("--rate=")) rate = Number(args[i].slice(7));
    else files.push(resolve(args[i]));
  }
  if (!Number.isFinite(rate) || rate < 8000) {
    console.error(`Invalid --rate; using ${TARGET_RATE}`);
    rate = TARGET_RATE;
  }
  if (files.length === 0) {
    try {
      for (const f of readdirSync(AUDIO_DIR).sort()) if (f.toLowerCase().endsWith(".mp3")) files.push(join(AUDIO_DIR, f));
    } catch {
      // handled below
    }
  }
  if (files.length === 0) {
    console.log(`No MP3s found in ${AUDIO_DIR}. Run: node scripts/generate-mock-audio.mjs`);
    return;
  }

  let essentia;
  try {
    const loaded = await loadEssentia();
    essentia = loaded.essentia;
    console.log(`Essentia.js ${essentia.version} via ${loaded.build}`);
  } catch (err) {
    console.log(`Could not load Essentia.js from ${ESSENTIA_DIST}: ${err instanceof Error ? err.message : err}`);
    return;
  }
  console.log(
    `Decode: ffmpeg -> mono f32 @ ${rate} Hz${rate !== TARGET_RATE ? " -> worker downsample() to 44100 Hz" : ""}\n`
  );

  const head = ["file", "intended", "bpm", "bpm ok", "key", "scale", "camelot", "strength", "key ok", "worker"];
  const rows = [];
  for (const file of files) {
    const name = basename(file);
    const intent = parseIntent(name);
    const intended = intent ? `${intent.bpm} ${intent.key} ${intent.scale} (${camelot(intent.key, intent.scale)})` : "?";
    try {
      const samples = downsample(decode(file, rate), rate);
      const r = withoutHeapLogs(() => analyze(essentia, samples));
      rows.push([
        name,
        intended,
        Number.isFinite(r.bpm) ? r.bpm.toFixed(1) : String(r.bpm),
        bpmMatch(intent, r.bpm),
        r.key || "-",
        r.scale || "-",
        camelot(r.key, r.scale),
        Number.isFinite(r.strength) ? r.strength.toFixed(3) : "-",
        keyMatch(intent, r.key, r.scale),
        r.verdict === "ok" ? "accept" : `reject: ${r.verdict}`,
      ]);
    } catch (err) {
      rows.push([name, intended, "-", "-", "-", "-", "-", "-", "-", `error: ${err instanceof Error ? err.message : err}`]);
    }
  }

  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  console.log(line(head));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const r of rows) console.log(line(r));
}

main()
  .catch((err) => {
    console.error(err);
  })
  .finally(() => {
    process.exit(0);
  });
