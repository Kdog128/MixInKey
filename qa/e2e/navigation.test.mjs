/**
 * Navigation: the desktop sidebar's groups (`NAV_GROUPS` in lib/nav-items.ts)
 * and their collapse toggles, the phone bar with its "More" sheet, and every
 * existing page still loading. `pnpm test:e2e` starts the app in mock mode
 * (or uses BASE_URL).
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

test("desktop sidebar: Core, Gigs, Create and You", async () => {
  const { context, page } = await open("desktop", "sidebar");
  try {
    await page.goto("/gigs");
    const sidebar = page.getByRole("complementary", { name: "Main navigation" });
    const group = (name) => sidebar.getByRole("group", { name });
    const links = async (name) =>
      group(name).getByRole("link").evaluateAll((els) => els.map((el) => [el.getAttribute("title"), el.getAttribute("href")]));

    assert.deepEqual(await links("Core"), [
      ["Compatibility", "/"],
      ["Set Planner", "/setlist"],
      ["Recommendations", "/recommendations"],
      ["Favorites", "/favorites"],
      ["History", "/history"],
    ]);
    assert.deepEqual(await links("Gigs"), [
      ["Gigs", "/gigs"],
      ["Prep", "/prep"],
      ["Perform", "/perform"],
    ]);
    assert.deepEqual(await links("Create"), [
      ["Studio", "/studio"],
      ["Mashups", "/mashups"],
    ]);
    assert.deepEqual(await links("You"), [
      ["Taste profile", "/taste"],
      ["Venues", "/gigs/venues"],
    ]);
    assert.equal(await sidebar.locator('[aria-current="page"]').getAttribute("title"), "Gigs");

    await group("Gigs").getByRole("link", { name: "Perform" }).click();
    await page.waitForURL("**/perform");
    await page.getByRole("heading", { level: 1, name: "Perform" }).waitFor();
    assert.equal(await sidebar.locator('[aria-current="page"]').getAttribute("title"), "Perform");

    await group("Core").getByRole("link", { name: "History" }).click();
    await page.getByRole("heading", { level: 1, name: "History" }).waitFor();
  } finally {
    await context.close();
  }
});

test("desktop sidebar: a group collapses, stays collapsed, and still shows the current page", async () => {
  const { context, page } = await open("desktop", "group-toggle");
  try {
    const sidebar = page.getByRole("complementary", { name: "Main navigation" });
    const toggle = sidebar.getByRole("button", { name: "Create" });
    const expanded = (value) => sidebar.getByRole("button", { name: "Create", expanded: value }).waitFor();
    const createLinks = () =>
      sidebar.getByRole("group", { name: "Create" }).getByRole("link").evaluateAll((els) => els.map((el) => el.getAttribute("title")));

    await page.goto("/gigs", { waitUntil: "networkidle" });
    await expanded(true);
    const all = await createLinks();
    await sidebar.hover();
    await toggle.click();
    await expanded(false);
    assert.deepEqual(await createLinks(), []);

    // The server renders it collapsed too (a cookie, not localStorage), so it never flashes open on load.
    const noJs = await browser.newContext({ baseURL: BASE_URL, javaScriptEnabled: false });
    try {
      await noJs.addCookies(await context.cookies());
      const html = await noJs.newPage();
      await html.goto("/gigs");
      const ssrSidebar = html.getByRole("complementary", { name: "Main navigation" });
      assert.equal(await ssrSidebar.getByRole("button", { name: "Create" }).getAttribute("aria-expanded"), "false");
      assert.equal(await ssrSidebar.getByRole("group", { name: "Create" }).getByRole("link").count(), 0);
    } finally {
      await noJs.close();
    }

    await page.goto("/studio", { waitUntil: "networkidle" });
    await expanded(false);
    assert.deepEqual(await createLinks(), ["Studio"]);

    await toggle.focus();
    await page.keyboard.press("Enter");
    await expanded(true);
    assert.deepEqual(await createLinks(), all);
  } finally {
    await context.close();
  }
});

test("phone bar: Compatibility, Set Planner, Gigs, Perform and a More sheet with the rest", async () => {
  const { context, page } = await open("mobile", "bar");
  try {
    await page.goto("/setlist");
    const nav = page.getByRole("navigation", { name: "Main navigation" }).filter({ visible: true });
    const barLinks = await nav.getByRole("link").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    assert.deepEqual(barLinks, ["Compatibility", "Set Planner", "Gigs", "Perform"]);
    assert.equal(await nav.locator('[aria-current="page"]').getAttribute("aria-label"), "Set Planner");

    const more = nav.getByRole("button", { name: "More", exact: true });
    await more.click();
    const sheet = page.getByRole("dialog", { name: "More" });
    assert.deepEqual(await sheet.getByRole("link").allInnerTexts().then((t) => t.map((s) => s.split("\n")[0])), [
      "Recommendations",
      "Favorites",
      "History",
      "Prep",
      "Studio",
      "Mashups",
      "Taste profile",
      "Venues",
    ]);
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "More");

    await more.click();
    await sheet.getByRole("link", { name: /Favorites/ }).click();
    await page.getByRole("heading", { level: 1, name: "Favorites" }).waitFor();
    await sheet.waitFor({ state: "detached" });
    assert.equal(await more.getAttribute("aria-expanded"), "false");

    await nav.getByRole("link", { name: "Gigs" }).click();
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
      ["/taste", /^(Taste quiz|What MixInKey knows about you)$/],
      ["/prep", "Prep"],
      ["/perform", "Perform"],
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

test("an unknown route shows the app's 404 with links into the cycle", async () => {
  const { context, page } = await open("mobile", "404");
  try {
    const res = await page.goto("/no-such-page");
    assert.equal(res?.status(), 404);
    await page.getByRole("heading", { level: 1, name: "This page doesn't exist" }).waitFor();
    await page.getByRole("main").getByRole("link", { name: /Perform/ }).click();
    await page.getByRole("heading", { level: 1, name: "Perform" }).waitFor();
  } finally {
    await context.close();
  }
});
