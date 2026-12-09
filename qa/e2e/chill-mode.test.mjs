/**
 * Chill mode (Phase 5c), opened from the `/perform` launcher on the demo gig
 * "Blue Light Friday" (its set "UKG Peak Hour"): the previews play out loud
 * through the visualizer, a preview ending moves the queue on by itself,
 * the fits for what's playing carry their mix badges and "Play next", rolling
 * recommendations keep three compatible tracks queued, and the session is
 * logged with `mode: "chill"` (read back through the API). Also a reload
 * coming back to it, Exit/Resume, End, and the phone layout. `pnpm test:e2e`
 * starts the app in mock mode (or uses BASE_URL).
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
  browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
});
after(() => browser?.close());

async function open(key, viewport = "desktop") {
  const clientId = clientIdFor(`e2e-chill-mode:${key}:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport, clientId });
  await installFakeWakeLock(context);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { context, page, clientId, errors };
}

async function startChill(page) {
  await page.goto("/perform");
  await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
  await page.getByRole("button", { name: "Start Chill mode" }).click();
  const mode = page.getByRole("dialog", { name: "Chill mode: UKG Peak Hour" });
  await mode.waitFor();
  return mode;
}

const nowTitle = (page) => page.getByTestId("chill-now-title").textContent();
const playing = (page) => page.locator("[data-testid=chill-now-playing][data-status=playing]").waitFor({ timeout: 20_000 });
const waitForNow = (page, title) => page.waitForFunction((t) => document.querySelector("[data-testid=chill-now-title]")?.textContent === t, title, { timeout: 20_000 });
const queueTitles = (page) => page.getByTestId("chill-queue").locator(":scope > li .truncate.font-medium").allTextContents();

/** Jumps the playing preview to its last half second (the element is in the page for this). */
const nearEnd = (page) =>
  page.evaluate(() => {
    const audio = document.querySelector("audio[data-chill-playback]");
    audio.currentTime = Math.max(0, audio.duration - 0.5);
  });

async function chillSession(page) {
  const id = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("mixinkey:chill-live:"));
    return key ? JSON.parse(localStorage.getItem(key)).sessionId : null;
  });
  assert.ok(id, "the Chill session is kept in the browser");
  return id;
}

async function readSession(id, clientId) {
  const res = await fetch(`${BASE_URL}/api/perform/sessions/${id}`, { headers: { "x-client-id": clientId } });
  assert.equal(res.status, 200);
  return res.json();
}

test("plays the set's previews through the visualizer, moves on by itself, plays a fit next, rolls in compatible tracks, and logs a chill session", async () => {
  const { context, page, clientId, errors } = await open("flow");
  try {
    const mode = await startChill(page);
    assert.match(page.url(), /\/perform\?gig=[0-9a-f-]{36}&mode=chill$/);
    await playing(page);
    assert.equal(await nowTitle(page), "Tension Wire");
    await mode.getByTestId("chill-visualizer").locator("[data-visualizer]").waitFor();
    await page.locator("[data-testid=wake-lock][data-wake=on]").waitFor();
    assert.equal((await queueTitles(page))[0], "Pirate Radio Sunday");

    // The preview ends: the queue moves on by itself.
    await nearEnd(page);
    await waitForNow(page, "Pirate Radio Sunday");
    await playing(page);

    // Fits for what's playing, each with its blend; Play next puts one up next, Skip (→) plays it.
    const fits = mode.getByTestId("chill-fits").locator(":scope > li");
    await fits.first().waitFor({ timeout: 20_000 });
    assert.ok((await fits.count()) >= 1);
    assert.ok((await mode.getByTestId("chill-fits").locator("[data-mix-badge]").count()) >= 1);
    const fit = (await fits.first().locator(".truncate.font-medium").textContent()).trim();
    await fits.first().getByRole("button", { name: `Play ${fit} next` }).click();
    await page.waitForFunction((t) => document.querySelector("[data-testid=chill-queue] li .font-medium")?.textContent === t, fit);
    await page.keyboard.press("ArrowRight");
    await waitForNow(page, fit);

    // Skip through the set: rolling keeps three compatible tracks queued once the plan runs low.
    for (let i = 0; i < 6; i++) {
      const before = await nowTitle(page);
      await mode.getByRole("button", { name: "Skip" }).click();
      await page.waitForFunction((t) => document.querySelector("[data-testid=chill-now-title]")?.textContent !== t, before);
    }
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=chill-queue] > li").length >= 3, null, { timeout: 20_000 });
    const queued = await mode.getByTestId("chill-queue").innerText();
    assert.match(queued, /Pool|Bench|Recs engine/, "a rolling pick joined the queue");
    assert.equal(await mode.getByTestId("chill-queue").locator("[data-mix-badge=hard_transition]").count(), 0);

    // Space pauses and plays again.
    await playing(page);
    await page.keyboard.press("Space");
    await page.locator("[data-testid=chill-now-playing][data-status=paused]").waitFor();
    await page.keyboard.press("Space");
    await playing(page);

    // The log: a chill session, the auto advance, the off-plan pick and the rolling picks.
    await page.locator("[data-testid=log-status][data-log=saved]").waitFor();
    const { session, events } = await readSession(await chillSession(page), clientId);
    assert.equal(session.mode, "chill");
    assert.equal(session.plan.length, 8);
    const types = events.map((e) => e.type);
    assert.equal(types[0], "session_started");
    assert.ok(events.some((e) => e.type === "track_started" && e.source === "auto" && e.track?.name === "Pirate Radio Sunday"), "the preview's end moved on, source auto");
    assert.ok(events.some((e) => e.type === "off_plan" && e.track?.name === fit));
    const rolled = events.filter((e) => e.type === "queued");
    assert.ok(rolled.length >= 1);
    assert.ok(rolled.every((e) => e.source === "auto" && ["pool", "bench", "recs"].includes(e.payload.off_plan)));

    // A reload comes back into Chill mode with the queue where it was.
    const title = await nowTitle(page);
    await page.reload();
    await page.getByRole("dialog", { name: "Chill mode: UKG Peak Hour" }).waitFor();
    await waitForNow(page, title);

    // Escape never stops the party; Exit stops the music and keeps the queue; End finishes it.
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog", { name: /^Chill mode/ }).isVisible(), true);
    await page.getByRole("dialog", { name: /^Chill mode/ }).getByRole("button", { name: "Exit" }).click();
    await page.getByRole("button", { name: "Resume Chill mode" }).click();
    await waitForNow(page, title);
    const again = page.getByRole("dialog", { name: /^Chill mode/ });
    await again.getByRole("button", { name: "End" }).click();
    await again.getByRole("button", { name: "Tap again to end" }).click();
    await again.getByText("That’s the party").waitFor();
    assert.equal(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("mixinkey:chill-live:"))), false);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("Chill mode on a phone: now playing and Skip on the first screen, the queue below, no sideways scroll", async () => {
  const { context, page, errors } = await open("phone", "mobile");
  try {
    const mode = await startChill(page);
    await playing(page);
    const skip = await mode.getByRole("button", { name: "Skip" }).boundingBox();
    assert.ok(skip && skip.y + skip.height <= 844, `Skip at ${skip?.y}`);
    const widths = await mode.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    assert.ok(widths.scroll <= widths.client, `no sideways scroll (${widths.scroll} > ${widths.client})`);
    await mode.getByRole("complementary", { name: "Queue and recommendations" }).scrollIntoViewIfNeeded();
    await mode.getByTestId("chill-queue").waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
