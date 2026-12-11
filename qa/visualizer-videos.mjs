#!/usr/bin/env node
/**
 * Visualizer evidence (Phase 5b): a short video of the crowd screen for each
 * preset in each audio source, and frame-time numbers per preset.
 *
 *   node qa/visualizer-videos.mjs --base-url=http://127.0.0.1:3100 [--only=tunnel-mic,…] [--seconds=14]
 *   node qa/visualizer-videos.mjs --base-url=… --measure [--seconds=10]
 *
 * Videos: Perform mode on the demo gig (Blue Light Friday) at the set's peak
 * opens the crowd screen (a popup, paired over BroadcastChannel); the popup
 * runs the preset on the source — the microphone is Chromium's fake capture
 * playing a runtime-generated WAV of the 122 BPM mock groove, the preview is
 * mock mode's synthesized clip, the clock needs nothing — with a label
 * naming both, and the DJ presses Next halfway (the key, palette and beat
 * change). Recorded with Playwright at 1280×720, trimmed to the paired part
 * with ffmpeg: `qa/videos/phase-5/NN-<preset>-<source>.webm` (gitignored)
 * and `summary.json` with each run's engine stats.
 *
 * --measure: no recording; each preset on the BPM clock in a 1920×1080 crowd
 * screen, alone (the DJ window closes; the screen keeps the last state), for
 * `--seconds` (default 20: time for the governor to settle), then the engine's frame stats (fps, mean / p95
 * frame interval, quality level, render and safety-probe ms) as a Markdown
 * table. Headless Chromium renders WebGL with SwiftShader (software), so
 * real-GPU numbers differ.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { mockClipWav } from "../lib/mock/audio.ts";
import { clientIdFor, parseArgs, REPO_ROOT } from "./harness.mjs";
import { installFakeWakeLock } from "./e2e/fake-wake-lock.mjs";

const args = parseArgs();
const BASE_URL = args["base-url"] ?? "http://127.0.0.1:3100";
const SECONDS = Number(args.seconds ?? (args.measure ? 20 : 14));
const OUT = resolve(REPO_ROOT, "qa/videos/phase-5");
const RAW = resolve(OUT, "raw");
const FAKE_MIC = resolve(REPO_ROOT, ".next/visualizer-fake-mic-deep-house-122.wav");

const PRESETS = [
  ["wheel", "Camelot ring"],
  ["particles", "Cover particles"],
  ["tunnel", "Bass tunnel"],
  ["minimal", "Minimal (strobe-safe)"],
];
const SOURCES = [
  ["mic", "Microphone / line-in — Chromium fake capture of the 122 BPM mock groove"],
  ["preview", "Preview playback — the track's synthesized mock preview"],
  ["clock", "BPM clock — no audio"],
];

const only = args.only ? new Set(String(args.only).split(",")) : null;

async function crowdScreen(browser, { preset, source, viewport, record }) {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    viewport,
    ...(record && { recordVideo: { dir: RAW, size: viewport } }),
  });
  await context.grantPermissions(["microphone"], { origin: new URL(BASE_URL).origin });
  await installFakeWakeLock(context);
  await context.addInitScript(
    ({ clientId, visuals }) => {
      localStorage.setItem("dj-companion-client-id", clientId);
      if (!localStorage.getItem("mixinkey:perform-visuals")) localStorage.setItem("mixinkey:perform-visuals", JSON.stringify(visuals));
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = "nextjs-portal { display: none; }";
        document.head.append(style);
      });
    },
    { clientId: clientIdFor(`visualizer-video:${preset}:${source}:${Date.now()}`), visuals: { preset, source, placement: "off", safe: true, showTrack: true } }
  );
  const dj = await context.newPage();
  dj.setDefaultTimeout(30_000);
  await dj.goto("/perform?set=local");
  await dj.getByRole("radio", { name: /Blue Light Friday/ }).check();
  await dj.getByRole("button", { name: "Start Perform mode" }).click();
  await dj.getByRole("dialog", { name: /^Perform mode/ }).waitFor();
  await dj.getByRole("button", { name: "Start set" }).click();
  // Into the peak: track 4 of 8.
  for (let i = 0; i < 3; i++) await dj.getByRole("button", { name: "Next", exact: true }).click();
  await dj.getByRole("button", { name: "Visuals and crowd screen" }).click();
  const opened = Date.now();
  const [popup] = await Promise.all([dj.waitForEvent("popup"), dj.getByRole("button", { name: "Open crowd screen" }).click()]);
  await popup.locator("[data-testid=crowd-status][data-status=connected]").waitFor({ timeout: 30_000 });
  await popup.locator(`[data-visualizer][data-preset=${preset}]`).waitFor({ timeout: 30_000 });
  if (source !== "clock") await popup.waitForFunction(() => document.querySelector("[data-visualizer]")?.dataset.audio === "true", null, { timeout: 30_000 });
  await dj.keyboard.press("Escape");
  return { context, dj, popup, opened };
}

const statsOf = (popup) => popup.evaluate(() => ({ ...document.querySelector("[data-visualizer]")?.dataset }));

async function label(popup, text) {
  await popup.evaluate((text) => {
    const tag = document.createElement("div");
    tag.textContent = text;
    Object.assign(tag.style, {
      position: "fixed", top: "16px", left: "50%", transform: "translateX(-50%)", zIndex: "1000", padding: "6px 14px", borderRadius: "999px",
      background: "rgba(0,0,0,0.65)", color: "#fff", font: "600 15px ui-sans-serif, system-ui, sans-serif", border: "1px solid rgba(255,255,255,0.25)", whiteSpace: "nowrap",
    });
    document.body.append(tag);
  }, text);
}

async function videos(browser) {
  mkdirSync(RAW, { recursive: true });
  const summary = [];
  let n = 0;
  for (const [preset, presetLabel] of PRESETS) {
    for (const [source, sourceLabel] of SOURCES) {
      n++;
      const id = `${preset}-${source}`;
      if (only && !only.has(id)) continue;
      const { context, dj, popup, opened } = await crowdScreen(browser, { preset, source, viewport: { width: 1280, height: 720 }, record: true });
      await label(popup, `${presetLabel} · ${sourceLabel} · safe mode on`);
      // Popup video starts when the popup opens; keep from here.
      const start = (Date.now() - opened) / 1000;
      await popup.waitForTimeout((SECONDS / 2) * 1000);
      await dj.getByRole("button", { name: "Next", exact: true }).click();
      await popup.waitForTimeout((SECONDS / 2) * 1000 + 600);
      const stats = await statsOf(popup);
      const raw = await popup.video().path();
      await context.close();
      const file = resolve(OUT, `${String(n).padStart(2, "0")}-${id}.webm`);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", start.toFixed(2), "-i", raw, "-t", String(SECONDS), "-c:v", "libvpx-vp9", "-b:v", "2M", "-an", file]);
      summary.push({ file: `qa/videos/phase-5/${String(n).padStart(2, "0")}-${id}.webm`, preset, source, label: `${presetLabel} · ${sourceLabel}`, stats });
      console.log(`[videos] ${id}: ${stats.fps} fps, beat ${stats.beatSource} ${stats.bpm} BPM, audio ${stats.audio}, flashes/s max ${stats.flashesMax}, dimmed frames ${stats.limited}/${stats.frames}`);
    }
  }
  rmSync(RAW, { recursive: true, force: true });
  writeFileSync(resolve(OUT, "summary.json"), JSON.stringify(summary, null, 2));
}

async function measure(browser) {
  const rows = [];
  for (const [preset, presetLabel] of PRESETS) {
    const { context, dj, popup } = await crowdScreen(browser, { preset, source: "clock", viewport: { width: 1920, height: 1080 }, record: false });
    // The crowd screen alone at 1080p: the DJ window goes (the screen keeps its last state), so nothing else draws.
    await popup.setViewportSize({ width: 1920, height: 1080 });
    await dj.close();
    await popup.waitForTimeout(SECONDS * 1000);
    const s = await statsOf(popup);
    rows.push(`| ${presetLabel} | ${s.size} | ${s.fps} | ${s.frameMs} | ${s.p95Ms} | ${s.quality} | ${s.renderMs} | ${s.guardMs} | ${s.flashesMax} | ${s.limited}/${s.frames} |`);
    await context.close();
  }
  console.log("| Preset | Render size | fps | Mean frame ms | p95 ms | Quality level | Render ms (CPU) | Safety probe ms | Max flashes/s | Dimmed frames |");
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const row of rows) console.log(row);
}

mkdirSync(resolve(REPO_ROOT, ".next"), { recursive: true });
writeFileSync(FAKE_MIC, mockClipWav("deep-house-122-am"));
const browser = await chromium.launch({
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${FAKE_MIC}`, "--autoplay-policy=no-user-gesture-required"],
});
try {
  await (args.measure ? measure(browser) : videos(browser));
} finally {
  await browser.close();
}
