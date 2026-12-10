/**
 * Navigation: the desktop sidebar's Core, Gigs, Create and You groups (fitting
 * a 1280×720 window with no label clipped), the phone bar with its More sheet
 * (on screen on a landscape phone too), the old stage URLs opening the current
 * gig's tab, and every page still loading. `pnpm test:e2e` starts the app
 * in mock mode (or uses BASE_URL).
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

const open = (viewport, key) => openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-nav:${key}`) });

test("desktop sidebar: Core, Gigs, Create, then You at the bottom", async () => {
  const { context, page } = await open("desktop", "sidebar");
  try {
    await page.goto("/gigs");
    const sidebar = page.getByRole("complementary", { name: "Main navigation" });
    const links = async (name) =>
      sidebar.getByRole("group", { name }).getByRole("link").evaluateAll((els) => els.map((el) => [el.getAttribute("title"), el.getAttribute("href")]));

    assert.deepEqual(await links("Core"), [
      ["Compatibility", "/"],
      ["Set Planner", "/setlist"],
      ["Recommendations", "/recommendations"],
      ["Favorites", "/favorites"],
      ["History", "/history"],
    ]);
    assert.deepEqual(await links("Gigs"), [["Gigs", "/gigs"]]);
    assert.deepEqual(await links("Create"), [
      ["Studio", "/studio"],
      ["Mashups", "/mashups"],
    ]);
    assert.deepEqual(await links("You"), [
      ["Taste profile", "/taste"],
      ["Venues", "/gigs/venues"],
    ]);
    assert.equal(await sidebar.locator('[aria-current="page"]').getAttribute("title"), "Gigs");

    await sidebar.getByRole("link", { name: "Venues" }).click();
    await page.getByRole("heading", { level: 1, name: "Venues" }).waitFor();
    assert.equal(await sidebar.locator('[aria-current="page"]').getAttribute("title"), "Venues");

    await sidebar.getByRole("link", { name: "History" }).click();
    await page.getByRole("heading", { level: 1, name: "History" }).waitFor();

    // The Studio loads as a document, so its cross-origin isolation headers apply (multi-threaded stems).
    await sidebar.getByRole("link", { name: "Studio" }).click();
    await page.getByRole("heading", { level: 1, name: "Studio" }).waitFor();
    assert.equal(await page.evaluate(() => crossOriginIsolated), true);
  } finally {
    await context.close();
  }
});

for (const [width, height] of [[1440, 900], [1280, 800], [1280, 720]]) {
  test(`open sidebar at ${width}×${height}: every link fits without scrolling, no label clipped`, async () => {
    const { context, page } = await open("desktop", `fit-${width}x${height}`);
    try {
      await page.setViewportSize({ width, height });
      await page.goto("/history");
      const sidebar = page.getByRole("complementary", { name: "Main navigation" });
      await sidebar.hover();
      await page.waitForFunction(() => document.querySelector("aside.app-sidebar").getBoundingClientRect().width >= 256);
      const { overflow, clipped, scrollbar } = await sidebar.locator("nav").evaluate((nav) => ({
        overflow: nav.scrollHeight - nav.clientHeight,
        clipped: [...nav.querySelectorAll("a > span:last-child")].filter((label) => label.scrollWidth > label.clientWidth).map((label) => label.textContent),
        scrollbar: getComputedStyle(nav).scrollbarWidth,
      }));
      assert.equal(overflow, 0);
      assert.deepEqual(clipped, []);
      assert.equal(scrollbar, "none");
    } finally {
      await context.close();
    }
  });
}

test("phone bar: Core and Gigs, then a More sheet with Create and You", async () => {
  const { context, page } = await open("mobile", "bar");
  try {
    await page.goto("/setlist");
    const nav = page.getByRole("navigation", { name: "Main navigation" }).filter({ visible: true });
    const barLinks = await nav.getByRole("link").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    assert.deepEqual(barLinks, ["Compatibility", "Set Planner", "Recommendations", "Favorites", "History", "Gigs"]);
    assert.equal(await nav.locator('[aria-current="page"]').getAttribute("aria-label"), "Set Planner");

    const more = nav.getByRole("button", { name: "More", exact: true });
    await more.click();
    const sheet = page.getByRole("dialog", { name: "More" });
    const sheetLinks = async (name) => sheet.getByRole("group", { name }).getByRole("link").allInnerTexts().then((t) => t.map((s) => s.split("\n")[0]));
    assert.deepEqual(await sheetLinks("Create"), ["Studio", "Mashups"]);
    assert.deepEqual(await sheetLinks("You"), ["Taste profile", "Venues"]);
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "More");

    await more.click();
    await sheet.getByRole("link", { name: /Studio/ }).click();
    await page.getByRole("heading", { level: 1, name: "Studio" }).waitFor();
    assert.equal(await page.evaluate(() => crossOriginIsolated), true);
    await sheet.waitFor({ state: "detached" });
    assert.equal(await more.getAttribute("aria-expanded"), "false");

    await nav.getByRole("link", { name: "Gigs" }).click();
    await page.getByRole("heading", { level: 1, name: "Gigs" }).waitFor();

    // A landscape phone: the sheet stays on screen and scrolls to its last link.
    await page.setViewportSize({ width: 568, height: 320 });
    await more.click();
    assert.ok((await sheet.boundingBox()).y >= 0, "the More sheet's top is on screen");
    const venues = sheet.getByRole("link", { name: /Venues/ });
    await venues.scrollIntoViewIfNeeded();
    const box = await venues.boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 320, "the last link scrolls into view");
  } finally {
    await context.close();
  }
});

test("a gig's stages are tabs, and the old stage URLs open the current gig's tab", async () => {
  const { context, page } = await open("desktop", "gig-tabs");
  try {
    for (const [path, tab] of [["/dig", ""], ["/prep", "/prep"], ["/perform", "/perform"]]) {
      await page.goto(path);
      await page.waitForURL(new RegExp(`/gigs/[0-9a-f-]{36}${tab}$`));
      await page.getByRole("heading", { level: 1, name: "Blue Light Friday" }).waitFor();
    }

    const tabs = page.getByRole("navigation", { name: "Gig stages" });
    assert.match(await tabs.locator('[aria-current="page"]').innerText(), /^Perform\b/);
    assert.equal(await tabs.getByRole("list").getAttribute("aria-label"), "Gig stage: Plan, 2 of 5");
    assert.equal(await tabs.getByRole("link").count(), 4); // Review isn't built yet
    await page.getByRole("link", { name: "Perform this set" }).waitFor();

    await tabs.getByRole("link", { name: /^Plan\b/ }).click();
    await page.waitForURL(/\/plan$/);
    await page.getByRole("region", { name: "Set", exact: true }).waitFor();
    assert.match(await tabs.locator('[aria-current="page"]').innerText(), /^Plan\b/);
    assert.equal(await page.title(), "Blue Light Friday · Plan | Gigs");
  } finally {
    await context.close();
  }
});

test("with no gigs, the old stage URLs open the gig list", async () => {
  const { context, page } = await open("desktop", "no-gigs");
  try {
    await context.route("**/api/gigs", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ gigs: [] }) }));
    await page.goto("/prep");
    await page.waitForURL(/\/gigs$/);
    await page.getByRole("heading", { level: 1, name: "Gigs" }).waitFor();
  } finally {
    await context.close();
  }
});

test("every page loads without page errors", async () => {
  const { context, page } = await open("desktop", "pages");
  const errors = [];
  page.on("pageerror", (err) => errors.push(`${page.url()}: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`${page.url()}: ${msg.text()}`);
  });
  try {
    for (const [path, heading] of [
      ["/", "Compatibility"],
      ["/setlist", "Set Planner"],
      ["/favorites", "Favorites"],
      ["/recommendations", "Recommendations"],
      ["/history", "History"],
      ["/gigs", "Gigs"],
      ["/gigs/new", "New gig"],
      ["/gigs/new?from=track", "New gig"],
      ["/taste", /^(Taste quiz|Taste profile)$/],
      ["/gigs/venues", "Venues"],
      ["/perform?set=local", "Perform"],
      ["/mashups", "Mashups"],
    ]) {
      const res = await page.goto(path);
      assert.equal(res?.status(), 200, path);
      await page.getByRole("heading", { level: 1, name: heading }).first().waitFor();
    }
    await page.waitForLoadState("networkidle");
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("an unknown route shows the app's 404 with links into the app", async () => {
  const { context, page } = await open("mobile", "404");
  try {
    const res = await page.goto("/no-such-page");
    assert.equal(res?.status(), 404);
    await page.getByRole("heading", { level: 1, name: "This page doesn't exist" }).waitFor();
    await page.getByRole("main").getByRole("link", { name: /^Gigs/ }).click();
    await page.getByRole("heading", { level: 1, name: "Gigs" }).waitFor();
  } finally {
    await context.close();
  }
});
