/**
 * Pipeline reliability in the browser (Phase 8a): a slow first lookup says
 * "Still analyzing…" and its result still arrives (Compatibility, Set
 * Planner's Add Track); the search box asks the server once per pause (800 ms
 * debounce), answers a query it has seen with no request, narrows a longer
 * one instantly from memory, and explains a 429 instead of claiming "No
 * tracks found". Slowness and 429s are injected with `page.route`; everything
 * else is the real app in mock mode.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage, pickTrack, waitForCompatibility } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const open = (key) => openPage(browser, { baseURL: BASE_URL, clientId: clientIdFor(`e2e-pipeline:${key}`) });

/** Holds every features lookup for `ms` before letting it through (a cold provider pipeline). */
async function slowLookups(page, ms) {
  await page.route("**/api/spotify/features", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue().catch(() => undefined);
  });
}

test("Compatibility: a slow first lookup says 'Still analyzing…' after 4 s, then the result arrives", async () => {
  const { context, page } = await open("compat");
  try {
    await slowLookups(page, 7000);
    await page.goto("/");
    await pickTrack(page, "Track 1", "low tide", "Low Tide Signals");
    await pickTrack(page, "Track 2", "rubber floor", "Rubber Floor");
    const started = Date.now();
    await page.getByText("Analyzing tracks…").waitFor({ timeout: 5000 });
    await page.getByText("Still analyzing…").waitFor({ timeout: 8000 });
    assert.ok(Date.now() - started >= 3000, "the still-analyzing copy waits ~4 s");
    await page.getByText(/up to 12 seconds/).waitFor();
    await waitForCompatibility(page);
    assert.equal(await page.getByText("Still analyzing…").count(), 0);
  } finally {
    await context.close();
  }
});

test("Set Planner: Add Track says what it's doing while a slow lookup runs, then adds the track", async () => {
  const { context, page } = await open("planner");
  try {
    await slowLookups(page, 6000);
    await page.goto("/setlist");
    await pickTrack(page, "Add Track", "umoya", "Umoya");
    await page.getByText("Looking up BPM and key…").waitFor({ timeout: 5000 });
    await page.getByText("Still analyzing…").waitFor({ timeout: 8000 });
    await page.getByText('Added "Umoya" to set').waitFor({ timeout: 15000 });
  } finally {
    await context.close();
  }
});

test("Search: one request per pause; a seen query answers instantly with no request; a longer one narrows from memory", async () => {
  const { context, page } = await open("search");
  const searches = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/spotify/search")) searches.push(new URL(req.url()).searchParams.get("q"));
  });
  try {
    await page.goto("/");
    const input = page.getByLabel("Search for Track 1");
    const options = page.getByRole("listbox", { name: "Search results" }).getByRole("option");
    await input.click();
    await input.pressSequentially("low tide", { delay: 60 });
    await options.first().waitFor({ timeout: 15000 });
    assert.deepEqual(searches, ["low tide"], "typing without pausing asks once, for the whole query");

    await page.getByRole("button", { name: "Clear search" }).click();
    await input.fill("low tide");
    await options.first().waitFor({ timeout: 500 });
    await page.waitForTimeout(1200);
    assert.deepEqual(searches, ["low tide"], "an answered query isn't asked again");

    await input.fill("low tide sig");
    await options.filter({ hasText: "Low Tide Signals" }).first().waitFor({ timeout: 500 });
    assert.equal(searches.length, 1, "the narrowed results show before any request");
    await page.waitForTimeout(1200);
    assert.deepEqual(searches, ["low tide", "low tide sig"]);
  } finally {
    await context.close();
  }
});

test("Search: a 429 keeps what's shown and says when to try again", async () => {
  const { context, page } = await open("search-429");
  try {
    await page.goto("/");
    const input = page.getByLabel("Search for Track 1");
    await input.click();
    await input.fill("umoya");
    const options = page.getByRole("listbox", { name: "Search results" }).getByRole("option");
    await options.first().waitFor({ timeout: 15000 });

    await page.route("**/api/spotify/search**", (route) =>
      route.fulfill({ status: 429, headers: { "Retry-After": "9" }, contentType: "application/json", body: JSON.stringify({ error: "Too many searches. Try again in a moment.", code: "rate_limited", retry_after_ms: 9000 }) })
    );
    await input.fill("umoya amani");
    await page.getByText("Search is busy. Try again in 9 s.").waitFor({ timeout: 5000 });
    assert.ok((await options.count()) > 0, "the earlier results stay");

    await input.fill("nothing cached here");
    await page.getByText("Search is busy. Try again in 9 s.").waitFor({ timeout: 5000 });
    assert.equal(await page.getByText(/No tracks found/).count(), 0, "a 429 isn't 'no tracks found'");
  } finally {
    await context.close();
  }
});
