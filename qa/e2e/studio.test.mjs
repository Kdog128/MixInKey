/**
 * Studio end to end (Phase 17), with the real stem model.
 *
 * Needs the app running in mock mode (`pnpm dev:mock`) and network access to
 * Hugging Face for the 172 MB model on first run. Renders the two synthesized
 * fixture songs, loads them into the page, corrects a key by hand, splits
 * stems in the browser, applies an idea, and checks the exported WAVs.
 * Takes about a minute on a CPU-only machine.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { renderFixture } from "../../lib/studio/fixtures.ts";
import { encodeWav } from "../../lib/studio/wav.ts";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const dir = mkdtempSync(join(tmpdir(), "studio-e2e-"));
const files = {
  vocal: join(dir, "Studio Fixture - Glass Choir.wav"),
  instrumental: join(dir, "Studio Fixture - Night Ferry.wav"),
};

/** Format, channels, bit depth and frame count from a WAV header. */
function wavInfo(path) {
  const bytes = readFileSync(path);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const data = bytes.indexOf("data");
  return {
    riff: bytes.toString("ascii", 0, 4),
    channels: view.getUint16(22, true),
    sampleRate: view.getUint32(24, true),
    bits: view.getUint16(34, true),
    seconds: view.getUint32(data + 4, true) / (view.getUint16(32, true) * view.getUint32(24, true)),
    tags: bytes.toString("latin1", 36, data),
  };
}

let browser;
before(async () => {
  for (const [name, path] of [["vocal-120-bm", files.vocal], ["instrumental-124-am", files.instrumental]]) {
    const song = renderFixture(name);
    writeFileSync(path, encodeWav([song.left, song.right], song.sampleRate, { bitDepth: 16 }));
  }
  browser = await chromium.launch();
});
after(() => browser?.close());

test("splits two tracks, builds a mashup and an extended edit, and exports WAVs", { timeout: 600_000 }, async () => {
  const context = await browser.newContext({ baseURL: BASE_URL, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto("/studio");
    assert.equal(await page.evaluate(() => crossOriginIsolated), true, "isolated for multi-threaded WASM");

    const inputs = page.locator("input[type=file]");
    await inputs.nth(0).setInputFiles(files.vocal);
    await inputs.nth(1).setInputFiles(files.instrumental);
    const deckA = page.getByRole("region", { name: "Track A: the vocal" });
    const deckB = page.getByRole("region", { name: "Track B: the instrumental" });
    await deckA.getByText(/BPM · \d/).waitFor({ timeout: 60_000 });
    await deckB.getByText(/BPM · \d/).waitFor({ timeout: 60_000 });
    assert.match(await deckA.getByText(/BPM · /).innerText(), /^12\d(\.\d)? BPM · 10A$/, "A detected near 120 BPM in B minor");

    // Correct B by hand (detection on the synthetic pad can land on the relative major).
    await deckB.getByRole("button", { name: /Edit BPM and key/ }).click();
    await deckB.getByLabel("BPM").fill("124");
    await deckB.getByLabel("Key").selectOption("8A");
    await deckB.getByRole("button", { name: "Set" }).click();
    await deckB.getByText("124 BPM · 8A").waitFor();

    const started = Date.now();
    await deckA.getByRole("button", { name: "Split stems" }).click();
    await deckB.getByRole("button", { name: "Split stems" }).click();
    await deckA.getByText(/Split in .* s on/).waitFor({ timeout: 480_000 });
    await deckB.getByText(/Split in .* s on/).waitFor({ timeout: 480_000 });
    console.log(`# both tracks split in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    for (const stem of ["Vocals", "Drums", "Bass", "Other"]) await deckA.getByRole("button", { name: stem }).waitFor();

    const mashup = page.getByRole("region", { name: "Mashup" });
    await mashup.getByText("10A → 8A (−2 st, formants kept)").waitFor();

    await page.getByRole("button", { name: "Suggest ideas" }).click();
    const ideas = page.getByRole("region", { name: "Ideas" });
    await ideas.getByText("Rule-based").waitFor();
    await ideas.getByRole("button", { name: "Apply" }).first().click();
    const landing = Number(await mashup.getByRole("slider", { name: "Where A's vocal lands on B" }).getAttribute("aria-valuenow"));
    assert.ok(landing > 1, "the vocal lands past B's intro");

    const [mashupFile] = await Promise.all([page.waitForEvent("download"), mashup.getByRole("button", { name: "Export WAV" }).click()]);
    assert.equal(mashupFile.suggestedFilename(), "Studio Fixture - Glass Choir x Night Ferry (MixInKey Mashup) [124 BPM 8A].wav");
    const mashupPath = join(dir, "mashup.wav");
    await mashupFile.saveAs(mashupPath);
    const m = wavInfo(mashupPath);
    assert.deepEqual([m.riff, m.channels, m.sampleRate, m.bits], ["RIFF", 2, 44100, 24]);
    assert.ok(Math.abs(m.seconds - 30.97) < 0.1, `mashup runs the length of B (${m.seconds})`);
    assert.match(m.tags, /Glass Choir x Night Ferry/);

    const edit = page.getByRole("region", { name: "Re-edit" });
    await edit.getByRole("tab", { name: "Track B" }).click();
    await edit.getByRole("button", { name: "Radio → extended" }).click();
    await edit.getByText("16-bar drum intro (from bar 1)").waitFor();
    const [editFile] = await Promise.all([page.waitForEvent("download"), edit.getByRole("button", { name: "Export WAV" }).click()]);
    assert.equal(editFile.suggestedFilename(), "Studio Fixture - Night Ferry (MixInKey Extended Edit) [124 BPM 8A].wav");
    const editPath = join(dir, "edit.wav");
    await editFile.saveAs(editPath);
    const bars = (await edit.getByText(/→ \d+ bars/).innerText()).match(/(\d+) → (\d+) bars/);
    assert.equal(Number(bars[2]) - Number(bars[1]), 32, "16 bars of drum intro and 16 more of outro");
    assert.ok(Math.abs(wavInfo(editPath).seconds - Number(bars[2]) * (240 / 124)) < 0.05);

    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
