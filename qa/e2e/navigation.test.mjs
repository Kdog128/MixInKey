/**
 * Navigation: the desktop sidebar's Core, Gigs, Create and You groups, the
 * phone bar with its More sheet, every page loading with a "| MixInKey"
 * title, stage and nav-label URLs redirecting, and the 404.
 * `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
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

    await group("You").getByRole("link", { name: "Venues" }).click();
    await page.getByRole("heading", { level: 1, name: "Venues" }).waitFor();
    assert.equal(await sidebar.locator('[aria-current="page"]').getAttribute("title"), "Venues");
  } finally {
    await context.close();
  }
});

test("phone bar: Mix, Set, Gigs, Perform and a More sheet with the rest", async () => {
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
    for (const [path, heading, title] of [
      ["/", "Compatibility", "Compatibility"],
      ["/setlist", "Set Planner", "Set Planner"],
      ["/favorites", "Favorites", "Favorites"],
      ["/recommendations", "Recommendations", "Recommendations"],
      ["/history", "History", "History"],
      ["/studio", "Studio", "Studio"],
      ["/gigs", "Gigs", "Gigs"],
      ["/gigs/new", "New gig", "New gig"],
      ["/gigs/new?from=track", "New gig", "New gig"],
      ["/gigs/venues", "Venues", "Venues"],
      ["/taste", /^Taste (quiz|profile)$/, /^Taste (quiz|profile)$/],
      ["/prep", "Prep", "Prep"],
      ["/perform", "Perform", "Perform"],
    ]) {
      const res = await page.goto(path);
      assert.equal(res?.status(), 200, path);
      await page.getByRole("heading", { level: 1, name: heading }).first().waitFor();
      // Every tab title is "<page> | MixInKey".
      const [name, suffix, ...rest] = (await page.title()).split(" | ");
      assert.deepEqual([suffix, rest], ["MixInKey", []], path);
      if (typeof title === "string") assert.equal(name, title, path);
      else assert.match(name, title, path);
    }
    await page.waitForLoadState("networkidle");
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("a stage's or nav label's own URL goes to its page", async () => {
  const { context, page } = await open("desktop", "aliases");
  try {
    for (const [alias, path, heading] of [
      ["/dig", "/gigs", "Gigs"],
      ["/plan", "/setlist", "Set Planner"],
      ["/set-planner", "/setlist", "Set Planner"],
      ["/venues", "/gigs/venues", "Venues"],
    ]) {
      await page.goto(alias);
      assert.equal(new URL(page.url()).pathname, path, alias);
      await page.getByRole("heading", { level: 1, name: heading }).first().waitFor();
    }
  } finally {
    await context.close();
  }
});

test("an unknown route shows the app's 404 with links into the cycle", async () => {
  const { context, page } = await open("mobile", "404");
  try {
    const res = await page.goto("/no-such-page");
    assert.equal(res?.status(), 404);
    assert.equal(await page.title(), "Page not found | MixInKey");
    await page.getByRole("heading", { level: 1, name: "This page doesn't exist" }).waitFor();
    await page.getByRole("main").getByRole("link", { name: /Perform/ }).click();
    await page.getByRole("heading", { level: 1, name: "Perform" }).waitFor();
  } finally {
    await context.close();
  }
});
