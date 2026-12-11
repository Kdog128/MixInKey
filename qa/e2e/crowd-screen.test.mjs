/**
 * The crowd screen and dual view (Phase 5b), on the demo gig "Blue Light
 * Friday": the crowd screen opened as a popup from Perform mode, paired over
 * a BroadcastChannel (connected on both sides, now playing following Next,
 * hidden until the DJ shows it), re-pairing after a reload of either side,
 * "closed" when the DJ window goes; and a read-only crowd link opened in a
 * separate browser context (another device), following the set, counted on
 * the DJ side, dead once rotated or stopped. `pnpm test:e2e` starts the app
 * in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";
import { installFakeWakeLock } from "./fake-wake-lock.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now();

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

async function open(key, visuals = {}) {
  const clientId = clientIdFor(`e2e-crowd:${key}:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, clientId });
  await installFakeWakeLock(context);
  // The Camelot ring on the BPM clock: no audio needed.
  // Only the first page sets it: later pages (a popup, a reload) must not undo the DJ's changes.
  await context.addInitScript((v) => {
    if (!localStorage.getItem("mixinkey:perform-visuals")) localStorage.setItem("mixinkey:perform-visuals", JSON.stringify(v));
  }, { placement: "panel", preset: "wheel", source: "clock", safe: true, showTrack: false, ...visuals });
  const errors = [];
  context.on("page", (p) => p.on("pageerror", (err) => errors.push(err.message)));
  page.on("pageerror", (err) => errors.push(err.message));
  return { context, page, errors };
}

async function startPerformMode(page) {
  await page.goto("/perform?set=local");
  await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
  await page.getByRole("button", { name: "Start Perform mode" }).click();
  const mode = page.getByRole("dialog", { name: "Perform mode: UKG Peak Hour" });
  await mode.waitFor();
  return mode;
}

const visualsTab = (page) => page.getByRole("button", { name: "Visuals and crowd screen" }).click();
const status = (page, value) => page.locator(`[data-testid=crowd-status][data-status=${value}]`).waitFor();
const crowdTitle = (popup, title) => popup.waitForFunction((t) => document.querySelector("[data-testid=crowd-track-title]")?.textContent === t, title);

test("opens the crowd screen from Perform mode: paired both ways, follows Next, re-pairs after reloads, shows closed when the DJ window goes", async () => {
  const { context, page, errors } = await open("popup");
  try {
    await startPerformMode(page);
    await visualsTab(page);
    const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: "Open crowd screen" }).click()]);
    await status(popup, "connected");
    await page.locator("[data-testid=crowd-link-status][data-screens='1']").first().waitFor();
    assert.equal(await page.getByTestId("crowd-chip").getAttribute("data-screens"), "1");
    // The popup runs its own visualizer on the preset the DJ chose.
    await popup.locator("[data-visualizer][data-preset=wheel]").waitFor();

    // Now playing is hidden until the DJ shows it.
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Start set" }).click();
    await popup.waitForTimeout(500);
    assert.equal(await popup.getByTestId("crowd-track").count(), 0);
    await visualsTab(page);
    await page.getByRole("switch", { name: /Now playing hidden/ }).click();
    await crowdTitle(popup, "Tension Wire");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await crowdTitle(popup, "Pirate Radio Sunday");
    assert.ok((await popup.locator("[data-testid=crowd-arc] span").count()) >= 8, "the set's colour arc runs along the bottom");

    // A reload of the crowd screen pairs again with the set as it is.
    await popup.reload();
    await status(popup, "connected");
    await crowdTitle(popup, "Pirate Radio Sunday");

    // So does a reload of the DJ screen (Perform mode resumes; the channel re-announces).
    await page.reload();
    await page.getByRole("dialog", { name: "Perform mode: UKG Peak Hour" }).waitFor();
    await status(popup, "connected");
    await page.getByTestId("crowd-chip").and(page.locator("[data-screens='1']")).waitFor();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await crowdTitle(popup, "Rooftop in Peckham");

    // The DJ window closes: the crowd screen says so and keeps the visuals running on the last state.
    await page.close();
    await status(popup, "closed");
    await crowdTitle(popup, "Rooftop in Peckham");
    assert.equal(await popup.locator("[data-visualizer]").count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("a crowd link opens in another browser (another device): connected, follows the set, counted by the DJ; rotating or stopping turns it off", async () => {
  const { context, page, errors } = await open("token", { showTrack: true, preset: "particles" });
  const tvContext = await browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 720 } });
  try {
    await startPerformMode(page);
    await page.getByRole("button", { name: "Start set" }).click();
    await page.locator("[data-testid=log-status][data-log=saved]").waitFor();
    await visualsTab(page);
    await page.getByRole("button", { name: "Share a crowd link" }).click();
    const url = await page.getByTestId("remote-crowd-url").textContent();
    assert.match(url, /\/crowd\/[A-Za-z0-9_-]{24}$/);
    assert.equal(await page.locator("[data-qr]").getAttribute("data-qr"), url);

    const tv = await tvContext.newPage();
    tv.on("pageerror", (err) => errors.push(`tv: ${err.message}`));
    await tv.goto(url);
    await status(tv, "connected");
    await crowdTitle(tv, "Tension Wire");
    await tv.locator("[data-visualizer][data-preset=particles]").waitFor();
    await page.locator("[data-testid=remote-crowd-screens][data-screens='1']").waitFor();
    await page.getByTestId("crowd-chip").and(page.locator("[data-screens='1']")).waitFor();

    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await crowdTitle(tv, "Pirate Radio Sunday");

    // A reloaded DJ screen picks sharing up again with the same link.
    await page.reload();
    await page.getByRole("dialog", { name: "Perform mode: UKG Peak Hour" }).waitFor();
    await visualsTab(page);
    assert.equal(await page.getByTestId("remote-crowd-url").textContent(), url);

    // A new link: the old one is turned off on the TV.
    await page.getByRole("button", { name: "New link" }).click();
    await page.waitForFunction((old) => document.querySelector("[data-testid=remote-crowd-url]")?.textContent !== old, url);
    await tv.locator("[data-testid=crowd-status][data-gone=true]").waitFor();
    assert.match(await tv.getByTestId("crowd-status").textContent(), /turned off/);

    // Stop sharing: the new link dies too.
    const fresh = await page.getByTestId("remote-crowd-url").textContent();
    await page.getByRole("button", { name: "Stop sharing" }).click();
    await page.getByRole("button", { name: "Share a crowd link" }).waitFor();
    const res = await fetch(fresh.replace("/crowd/", "/api/perform/crowd/"));
    assert.equal(res.status, 404);
    assert.deepEqual(errors, []);
  } finally {
    await tvContext.close();
    await context.close();
  }
});
