/**
 * Public gigs feed (Phase 14): turn the feed on, publish an upcoming gig and
 * a past one with a tracklist link, read the JSON and iCal from outside (no
 * visitor header), copy the Lovable prompt, then replace the links and turn
 * the feed off. `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

async function publish(page, fields) {
  const card = page.getByRole("form", { name: "Public feed" });
  await card.getByLabel("Show this gig on my public feed").check();
  for (const [label, value] of Object.entries(fields)) await card.getByLabel(label).fill(value);
  await card.getByRole("button", { name: "Save feed settings" }).click();
  await card.getByText("On your feed").waitFor();
  return card;
}

test("turn the feed on, publish gigs, read them as JSON and iCal, replace the links", async () => {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId: clientIdFor("e2e-gig-feed") });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(BASE_URL).origin });
  try {
    await page.goto("/gigs");
    const feedCard = page.getByRole("region", { name: "Public gigs feed" });
    await feedCard.getByLabel("Name on the feed").fill("DJ KYN");
    await feedCard.getByRole("button", { name: "Turn on feed" }).click();
    const jsonLink = feedCard.locator("a[href$='/gigs.json']");
    await jsonLink.waitFor();
    await feedCard.getByText("No public gigs yet.").waitFor();
    const jsonUrl = await jsonLink.getAttribute("href");
    assert.match(jsonUrl, /\/feeds\/[\w-]{32}\/gigs\.json$/);

    // An upcoming gig: venue and flyer, times shown.
    await page.getByRole("link", { name: /Blue Light Friday/ }).click();
    const blueLight = await publish(page, {
      "Venue (public)": "The Blue Light, San Francisco",
      "Flyer link": "https://example.com/flyers/blue-light-friday.jpg",
    });
    await blueLight.getByText("Your site shows: Blue Light Friday · Fri, Dec 11, 2026 · 22:00–02:00 · The Blue Light, San Francisco · Flyer").waitFor();
    assert.equal(await blueLight.getByLabel("Tracklist link").count(), 0);

    // A past gig, published with its times hidden and a tracklist link.
    // Phase 2's way in: describe the night (the old "New gig" form moved to /gigs/new).
    await page.goto("/gigs");
    await page.getByRole("navigation", { name: "Ways to start a gig" }).getByRole("link", { name: /Describe the night/ }).click();
    const form = page.getByRole("form", { name: "Describe the night" });
    await form.getByLabel("The brief").fill("Thursday residency at Question Mark Tavern: UK garage and house.");
    await form.getByLabel("Gig name (optional)").fill("Question Mark Tavern Thursday");
    await form.getByLabel("Date (optional)").fill("2026-12-03");
    await form.getByRole("button", { name: "Build the 50" }).click();
    await page.getByRole("heading", { level: 1, name: "Question Mark Tavern Thursday" }).waitFor();
    // Dig's research refreshes the page while it builds the pool; wait for it before editing the feed card.
    await page.getByRole("region", { name: "Research" }).getByText("Pool ready", { exact: true }).first().waitFor({ timeout: 60_000 });
    const bad = page.getByRole("form", { name: "Public feed" });
    await bad.getByLabel("Show this gig on my public feed").check();
    await bad.getByLabel("Tracklist link").fill("ftp://example.com/x");
    await bad.getByRole("button", { name: "Save feed settings" }).click();
    await bad.getByText(/tracklist_url: Use a full https:\/\/ link/).waitFor();
    await bad.getByLabel("Show set times").uncheck();
    await publish(page, { "Venue (public)": "Question Mark Tavern", "Tracklist link": "https://www.1001tracklists.com/tracklist/kyn-qmt" });

    await page.goto("/gigs");
    const onFeed = feedCard.getByRole("list").last();
    await onFeed.getByText("Question Mark Tavern Thursday").waitFor();
    const listed = await onFeed.getByRole("link").allInnerTexts();
    assert.deepEqual(listed.map((t) => t.replace(/\s+/g, " ").trim()), [
      "Question Mark Tavern Thursday Thu, Dec 3, 2026",
      "Blue Light Friday Fri, Dec 11, 2026",
    ]);

    // Read from outside: no visitor header, CORS open.
    const res = await fetch(jsonUrl);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    const feed = await res.json();
    assert.equal(feed.title, "DJ KYN");
    assert.deepEqual(feed.upcoming.map((g) => [g.title, g.venue, g.starts_at, g.flyer_url]), [
      ["Blue Light Friday", "The Blue Light, San Francisco", "2026-12-11T22:00:00-08:00", "https://example.com/flyers/blue-light-friday.jpg"],
    ]);
    assert.deepEqual(feed.past.map((g) => [g.title, g.start_time, g.tracklist_url]), [
      ["Question Mark Tavern Thursday", null, "https://www.1001tracklists.com/tracklist/kyn-qmt"],
    ]);
    assert.doesNotMatch(JSON.stringify(feed), /Rooftop Day Party|XDJ-XZ|Friday residency/);

    const ics = await (await fetch(feed.ical_url)).text();
    assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
    assert.match(ics, /\r\nSUMMARY:Blue Light Friday\r\nLOCATION:The Blue Light\\, San Francisco\r\n/);
    assert.match(ics, /\r\nDTSTART;VALUE=DATE:20261203\r\n/);

    await feedCard.getByRole("button", { name: "Copy Lovable prompt" }).click();
    await feedCard.getByRole("button", { name: "Copied" }).waitFor();
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(prompt.includes(`\n${jsonUrl}\n`) && prompt.includes(`\n${feed.ical_url}\n`));

    // New links: the old URL stops working.
    await feedCard.getByRole("button", { name: "New links" }).click();
    await feedCard.getByRole("alert").getByRole("button", { name: "Replace links" }).click();
    await page.waitForFunction((old) => !document.querySelector(`a[href="${old}"]`), jsonUrl);
    assert.equal((await fetch(jsonUrl)).status, 404);
    const newUrl = await jsonLink.getAttribute("href");
    assert.equal((await (await fetch(newUrl)).json()).upcoming.length, 1);

    await feedCard.getByRole("button", { name: "Turn off" }).click();
    await feedCard.getByRole("alert").getByRole("button", { name: "Turn off feed" }).click();
    await feedCard.getByRole("button", { name: "Turn on feed" }).waitFor();
    assert.equal((await fetch(newUrl)).status, 404);
  } finally {
    await context.close();
  }
});

test("the public-feed switch can't be flipped while a save is in flight (it would be undone when the save returns)", async () => {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId: clientIdFor(`e2e-gig-feed-saving-${Date.now()}`) }); // a fresh visitor: nothing published yet
  try {
    await page.goto("/gigs");
    await page.getByRole("link", { name: /Blue Light Friday/ }).click();
    const card = page.getByRole("form", { name: "Public feed" });
    const toggle = card.getByLabel("Show this gig on my public feed");
    await toggle.check();

    // Hold the save open, as on a slow connection.
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route("**/api/gigs/*/publication", async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      await held;
      await route.continue();
    });
    await card.getByRole("button", { name: "Save feed settings" }).click();
    await card.getByRole("button", { name: "Save feed settings" }).and(page.locator(":disabled")).waitFor();
    assert.equal(await toggle.isDisabled(), true, "the switch can be flipped mid-save, and the save's reply would flip it back");

    release();
    await card.getByText("On your feed").waitFor();
    assert.equal(await toggle.isDisabled(), false);
    assert.equal(await toggle.isChecked(), true);
  } finally {
    await context.close();
  }
});
