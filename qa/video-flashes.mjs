#!/usr/bin/env node
/**
 * Flash check on recorded videos, independent of the app's limiter: decodes
 * each video with ffmpeg to 16 × 9 RGB frames (an area-averaged downscale),
 * takes the WCAG relative luminance of each of 4 × 3 regions, marks every
 * change of at least 0.1 against the last extreme in the other direction,
 * and reports the most flashes (pairs of changes, a half one counted whole)
 * inside any 1 s window, per video, plus the largest frame-to-frame
 * luminance step.
 *
 *   node qa/video-flashes.mjs qa/videos/phase-5/*.webm
 */
import { execFileSync } from "node:child_process";
import { basename } from "node:path";

const W = 16;
const H = 9;
const COLS = 4;
const ROWS = 3;
const DELTA = 0.1;

const lin = (c) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

function fps(file) {
  const [num, den] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate", "-of", "csv=p=0", file]).toString().trim().split("/").map(Number);
  return num / (den || 1);
}

function regionSeries(file) {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=${W}:${H}:flags=area`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 30 });
  const frame = W * H * 3;
  const frames = [];
  for (let off = 0; off + frame <= raw.length; off += frame) {
    const sums = new Array(COLS * ROWS).fill(0);
    const counts = new Array(COLS * ROWS).fill(0);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = off + (y * W + x) * 3;
        const r = Math.min(ROWS - 1, Math.floor((y * ROWS) / H)) * COLS + Math.min(COLS - 1, Math.floor((x * COLS) / W));
        sums[r] += 0.2126 * lin(raw[i]) + 0.7152 * lin(raw[i + 1]) + 0.0722 * lin(raw[i + 2]);
        counts[r]++;
      }
    frames.push(sums.map((s, k) => s / counts[k]));
  }
  return frames;
}

function maxFlashes(series, rate) {
  const changes = [];
  let dir = null;
  let lo = series[0] ?? 0;
  let hi = lo;
  series.forEach((l, i) => {
    const t = i / rate;
    if (dir !== "up" && l - lo >= DELTA) {
      [dir, hi] = ["up", l];
      changes.push(t);
    } else if (dir !== "down" && hi - l >= DELTA) {
      [dir, lo] = ["down", l];
      changes.push(t);
    } else if (dir === "up") hi = Math.max(hi, l);
    else if (dir === "down") lo = Math.min(lo, l);
    else [lo, hi] = [Math.min(lo, l), Math.max(hi, l)];
  });
  let best = 0;
  for (const start of changes) best = Math.max(best, Math.ceil(changes.filter((t) => t >= start && t - start < 1).length / 2));
  return best;
}

console.log("| Video | Frames | Max flashes in any 1 s (worst region) | Largest frame-to-frame luminance step |");
console.log("| --- | --- | --- | --- |");
for (const file of process.argv.slice(2)) {
  const frames = regionSeries(file);
  const rate = fps(file);
  let worst = 0;
  let step = 0;
  for (let r = 0; r < COLS * ROWS; r++) {
    const series = frames.map((f) => f[r]);
    worst = Math.max(worst, maxFlashes(series, rate));
    for (let i = 1; i < series.length; i++) step = Math.max(step, Math.abs(series[i] - series[i - 1]));
  }
  console.log(`| ${basename(file)} | ${frames.length} | ${worst} | ${step.toFixed(3)} |`);
}
