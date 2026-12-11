/**
 * The live visualizer in Perform mode (Phase 5b), on the demo gig "Blue
 * Light Friday": every audio source runs — the BPM clock, preview playback
 * (mock mode's synthesized clips) and the microphone, simulated with
 * Chromium's fake media stream fed a runtime-generated WAV of the 122 BPM
 * mock deep house groove (its kicks pull the beat onto the audio) — every preset
 * renders, safe mode keeps the measured flashes at 3 a second or fewer, and
 * a tap on the now-playing BPM re-phases (and, steady, re-tempos) the beat.
 * The engine mirrors its stats onto the visualizer's `data-*` attributes.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { mockClipWav } from "../../lib/mock/audio.ts";
import { clientIdFor, openPage, REPO_ROOT } from "../harness.mjs";
import { installFakeWakeLock } from "./fake-wake-lock.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now();
/** Runtime-generated, never committed: the fake microphone's input. */
const FAKE_MIC = resolve(REPO_ROOT, ".next/e2e-fake-mic-deep-house-122.wav");

let browser;
before(async () => {
  mkdirSync(resolve(REPO_ROOT, ".next"), { recursive: true });
  writeFileSync(FAKE_MIC, mockClipWav("deep-house-122-am"));
  browser = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${FAKE_MIC}`, "--autoplay-policy=no-user-gesture-required"],
  });
});
after(() => browser?.close());

async function performWith(key, visuals) {
  const clientId = clientIdFor(`e2e-visualizer:${key}:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, clientId });
  await installFakeWakeLock(context);
  await context.grantPermissions(["microphone"], { origin: new URL(BASE_URL).origin });
  // Only the first page sets it: later pages (a popup, a reload) must not undo the DJ's changes.
  await context.addInitScript((v) => {
    if (!localStorage.getItem("mixinkey:perform-visuals")) localStorage.setItem("mixinkey:perform-visuals", JSON.stringify(v));
  }, { placement: "panel", preset: "wheel", source: "clock", safe: true, showTrack: false, ...visuals });
  // Count microphone opens.
  await context.addInitScript(() => {
    window.__micOpens = 0;
    const open = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
    if (open) navigator.mediaDevices.getUserMedia = (c) => (window.__micOpens++, open(c));
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/perform?set=local");
  await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
  await page.getByRole("button", { name: "Start Perform mode" }).click();
  await page.getByRole("dialog", { name: "Perform mode: UKG Peak Hour" }).waitFor();
  await page.getByRole("button", { name: "Start set" }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click(); // Pirate Radio Sunday, 130 BPM, 5A
  return { context, page, errors };
}

/** The visualizer's stats once they match `want` (attribute → value, ">n" above n, "~n" within 1.5 of n). */
async function stats(page, want, timeout = 20000) {
  const handle = await page.waitForFunction(
    (want) => {
      const d = document.querySelector("[data-testid=visualizer-panel] [data-visualizer]")?.dataset;
      if (!d?.fps) return null;
      const ok = (k, v) => (v.startsWith(">") ? Number(d[k]) > Number(v.slice(1)) : v.startsWith("~") ? Math.abs(Number(d[k]) - Number(v.slice(1))) < 1.5 : d[k] === v);
      for (const [k, v] of Object.entries(want)) if (!ok(k, v)) return null;
      return { ...d };
    },
    want,
    { timeout }
  );
  return handle.jsonValue();
}

test("BPM clock: no audio, the beat on the playing track's BPM; every preset renders; safe mode holds", async () => {
  const { context, page, errors } = await performWith("clock", {});
  try {
    const clock = await stats(page, { preset: "wheel", audio: "false", beatSource: "clock", bpm: "130", fps: ">20" });
    assert.equal(clock.fallback, "false");
    assert.ok(Number(clock.flashesMax) <= 3);
    await page.getByRole("button", { name: "Visuals and crowd screen" }).click();
    assert.equal(await page.getByTestId("audio-status").getAttribute("data-status"), "clock");
    for (const [label, id] of [["Cover particles", "particles"], ["Bass tunnel", "tunnel"], ["Minimal", "minimal"], ["Camelot ring", "wheel"]]) {
      await page.getByRole("radio", { name: new RegExp(`^${label}`) }).click();
      const s = await stats(page, { preset: id, fps: ">20", fallback: "false" });
      assert.ok(Number(s.flashesMax) <= 3, `${id}: ${s.flashesMax} flashes/s`);
    }
    // Safe mode off: the limiter stands down (and says so).
    await page.getByRole("switch", { name: /Safe mode on/ }).click();
    await stats(page, { flashesMax: "off" });
    await page.getByRole("switch", { name: /Safe mode off/ }).click();
    await stats(page, { flashesMax: "0" });
    // The visualizer can sit behind the dashboard, or go.
    await page.getByRole("radio", { name: "Background" }).click();
    await page.getByTestId("visualizer-background").locator("[data-visualizer]").waitFor();
    await page.getByRole("radio", { name: "Off", exact: true }).click();
    assert.equal(await page.locator("[data-visualizer]").count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("tap on the now-playing BPM: steady taps move the beat to the tapped tempo", async () => {
  const { context, page, errors } = await performWith("tap", {});
  try {
    await stats(page, { bpm: "130" });
    await page.getByRole("button", { name: /Tap tempo for Pirate Radio Sunday/ }).click();
    await page.getByRole("button", { name: /Tap along/ }).waitFor();
    // Eight taps aimed at 126 BPM, timed in the page; a busy page fires timers late, so the tempo to expect is
    // the one actually tapped (the tap pad's own reading), not the aim.
    const tapped = await page.evaluate(async () => {
      const pad = [...document.querySelectorAll("button")].find((b) => /Tap along/.test(b.textContent ?? ""));
      const at = [];
      for (let i = 0; i < 8; i++) {
        at.push(performance.now());
        pad.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }));
        await new Promise((r) => setTimeout(r, 60000 / 126));
      }
      return 60000 / ((at[7] - at[0]) / 7);
    });
    assert.ok(Math.abs(tapped - 126) < 8, `tapped at ${tapped.toFixed(1)} BPM`);
    await stats(page, { beatSource: "clock", bpm: `~${tapped}` });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("preview playback: the playing track's preview drives the analyser", async () => {
  const { context, page, errors } = await performWith("preview", { source: "preview" });
  try {
    await page.getByRole("button", { name: "Visuals and crowd screen" }).click();
    const status = page.getByTestId("audio-status");
    await page.waitForFunction(() => ["on", "needs-click"].includes(document.querySelector("[data-testid=audio-status]")?.dataset.status ?? ""));
    if ((await status.getAttribute("data-status")) === "needs-click") await status.getByRole("button", { name: "Start audio" }).click();
    await page.locator("[data-testid=audio-status][data-status=on]").waitFor();
    assert.match(await status.textContent(), /Pirate Radio Sunday · preview/);
    await stats(page, { audio: "true", fps: ">20" });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("microphone / line-in (Chromium's fake capture playing a 122 BPM groove): listening, and its kicks take the beat over from the clock, at 122", async () => {
  const { context, page, errors } = await performWith("mic", { source: "mic" });
  try {
    await page.getByRole("button", { name: "Visuals and crowd screen" }).click();
    await page.locator("[data-testid=audio-status][data-status=on]").waitFor();
    await page.getByRole("combobox", { name: "Input" }).waitFor();
    // The groove is 122 BPM; the track is listed at 130 — the audio wins, in tempo too (steady kicks re-tempo the clock).
    await stats(page, { audio: "true", beatSource: "audio", bpm: "~122" }, 30000);

    // The next track doesn't reopen the microphone (only a preview source follows the track).
    const opens = await page.evaluate(() => window.__micOpens);
    await page.getByRole("button", { name: "Close the panel" }).click();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1500)));
    assert.equal(await page.evaluate(() => window.__micOpens), opens);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
