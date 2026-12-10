/**
 * Mashup finder (Phase 16): vocals for an instrumental, ranked, with a key
 * shift where it makes the keys mix; saving one to a gig, where it shows as a
 * combined card; instrumentals for a vocal. `pnpm test:e2e` starts the app in
 * mock mode (or uses BASE_URL).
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

const open = (viewport, key) => openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-mashups:${key}`) });

async function pick(page, title) {
  await page.getByPlaceholder(/Search/).first().fill(title);
  await page.getByRole("option", { name: new RegExp(title) }).first().click();
  await page.getByText(/^\d+ BPM · \d+[AB]/).waitFor();
}

test("finds vocals for an instrumental and saves one to a gig, shown there as one card", async () => {
  const { context, page } = await open("desktop", "vocals");
  try {
    await page.goto("/gigs");
    await page.getByRole("link", { name: /Blue Light Friday/ }).first().click();
    await page.getByRole("navigation", { name: "Gig stages" }).getByRole("link", { name: /^Prep\b/ }).click(); // the ideas are on the Prep tab
    const ideas = page.getByRole("region", { name: "Mashup ideas" });
    await ideas.getByText(/No ideas yet/).waitFor();
    await ideas.getByRole("link", { name: "Find mashups" }).click();
    await page.getByRole("heading", { level: 1, name: "Mashups" }).waitFor();

    await pick(page, "Backroom Ritual");
    await page.getByRole("button", { name: "Find vocals" }).click();
    const results = page.getByRole("region", { name: "Vocals for Backroom Ritual" });
    await results.getByRole("listitem").first().waitFor();
    const rows = results.getByRole("listitem");
    assert.deepEqual((await rows.allInnerTexts()).map((t) => t.split("\n")[0]), ["DON’T BELIEVE IT", "Concrete Bloom", "Night Bus Theory", "Warehouse Prayer", "Witch Doctor (Hot Since 82 Remix)"]);
    const nightBus = rows.filter({ hasText: "Night Bus Theory" });
    await nightBus.getByText("Vocal −1 → 8A").waitFor();
    await nightBus.getByRole("link", { name: /Vocal mix on Spotify/ }).waitFor();
    assert.match(await rows.first().getByRole("link", { name: "Search Beatport for the acapella" }).getAttribute("href"), /^https:\/\/www\.beatport\.com\/search\/tracks\?q=John%20Summit%20DON/);
    assert.equal(await results.getByText("Late Checkout").count(), 0, "an instrumental with no vocal to take is left out");

    await nightBus.getByRole("button", { name: "Save idea" }).click();
    const form = nightBus.getByRole("form");
    assert.equal(await form.getByLabel("Save to").locator("option:checked").innerText(), "Blue Light Friday", "opened from the gig, so the gig is picked");
    await form.getByLabel("Note (optional)").fill("over the second drop");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await nightBus.getByRole("status").filter({ hasText: "Saved to Blue Light Friday" }).waitFor();
    const saved = page.getByRole("region", { name: "Saved ideas" }).getByRole("listitem");
    await saved.first().waitFor();
    assert.match(await saved.first().innerText(), /Backroom Ritual[\s\S]*Night Bus Theory \(Vocal Mix\)[\s\S]*Vocal −1 → 8A · 1 BPM apart · Saved to Blue Light Friday/);

    await page.goBack();
    const card = ideas.getByRole("listitem");
    await card.first().waitFor();
    const text = await card.first().innerText();
    assert.match(text, /INSTRUMENTAL\s+Backroom Ritual[\s\S]*VOCAL\s+Night Bus Theory \(Vocal Mix\)/i);
    assert.match(text, /“over the second drop”/);
    const studio = new URL(await card.first().getByRole("link", { name: "Open in Studio" }).getAttribute("href"), BASE_URL);
    assert.equal(studio.pathname, "/studio");
    assert.deepEqual(JSON.parse(studio.searchParams.get("task")).a, { title: "Night Bus Theory (Vocal Mix)", artist: "Oto Ferro", bpm: 128, key: "3A" });
    await card.first().getByRole("link", { name: "Open in Studio" }).click();
    await page.getByRole("region", { name: "Mashup idea" }).getByText("Night Bus Theory (Vocal Mix)'s vocal over Backroom Ritual.").waitFor();
    await page.goBack();
    await card.first().waitFor();

    await card.first().getByRole("button", { name: /Remove the idea/ }).click();
    await ideas.getByText(/No ideas yet/).waitFor();
  } finally {
    await context.close();
  }
});

test("finds instrumentals for a vocal: tools and instrumentals first, the vocal shifted onto the beat's key", async () => {
  const { context, page } = await open("mobile", "instrumentals");
  try {
    await page.goto("/mashups");
    await page.getByRole("radio", { name: /Find instrumentals/ }).check();
    await pick(page, "Backroom Ritual");
    await page.getByRole("button", { name: "Find instrumentals" }).click();
    const rows = page.getByRole("region", { name: "Instrumentals for Backroom Ritual" }).getByRole("listitem");
    await rows.first().waitFor();
    assert.match(await rows.first().innerText(), /^Late Checkout[\s\S]*Tool/);
    await rows.filter({ hasText: "Night Bus Theory" }).getByText("Vocal +1 → 3A").waitFor();
    await rows.filter({ hasText: "Concrete Bloom" }).getByRole("link", { name: /Instrumental on Spotify/ }).waitFor();
  } finally {
    await context.close();
  }
});

test("a search still running when the mode changes never fills in the results", async () => {
  const { context, page } = await open("desktop", "stale-search");
  try {
    let searches = 0;
    await page.route("**/api/mashups", async (route) => {
      if (searches++ === 0) await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.goto("/mashups");
    await pick(page, "Backroom Ritual");
    await page.getByRole("button", { name: "Find vocals" }).click();
    await page.getByRole("radio", { name: /Find instrumentals/ }).check();
    const find = page.getByRole("button", { name: "Find instrumentals" });
    assert.equal(await find.isEnabled(), true, "the old search no longer holds the button");
    await page.waitForResponse("**/api/mashups");
    await page.waitForTimeout(300);
    assert.equal(await page.getByRole("region", { name: /^Vocals for/ }).count(), 0, "the vocals answer came back after the switch and is dropped");
    await find.click();
    await page.getByRole("region", { name: "Instrumentals for Backroom Ritual" }).getByRole("listitem").first().waitFor();
  } finally {
    await context.close();
  }
});

test("two removals that finish out of order both stick", async () => {
  const { context, page } = await open("desktop", "removals");
  try {
    await page.goto("/mashups");
    await pick(page, "Backroom Ritual");
    await page.getByRole("button", { name: "Find vocals" }).click();
    const rows = page.getByRole("region", { name: "Vocals for Backroom Ritual" }).getByRole("listitem");
    for (const title of ["Concrete Bloom", "Night Bus Theory"]) {
      const row = rows.filter({ hasText: title });
      await row.getByRole("button", { name: "Save idea" }).click();
      const form = row.getByRole("form");
      await form.getByLabel("Save to").selectOption({ index: 1 });
      await form.getByRole("button", { name: "Save", exact: true }).click();
      await row.getByRole("status").filter({ hasText: /^Saved to/ }).waitFor();
    }
    const saved = page.getByRole("region", { name: "Saved ideas" }).getByRole("listitem");
    assert.equal(await saved.count(), 2);

    // The first removal answers last.
    let removals = 0;
    await page.route("**/api/mashup-ideas/*", async (route) => {
      if (route.request().method() === "DELETE" && removals++ === 0) await new Promise((r) => setTimeout(r, 1000));
      await route.continue();
    });
    const done = new Promise((resolve) => {
      let answered = 0;
      page.on("response", (res) => res.request().method() === "DELETE" && ++answered === 2 && resolve());
    });
    await saved.nth(0).getByRole("button", { name: /Remove the idea/ }).click();
    await saved.nth(1).getByRole("button", { name: /Remove the idea/ }).click();
    await done;
    await page.waitForTimeout(300);
    assert.equal(await saved.count(), 0, "the slow removal doesn't bring back the other idea");
  } finally {
    await context.close();
  }
});
