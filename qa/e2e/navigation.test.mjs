/**
 * Cycle navigation (Phase 1): the desktop sidebar's Cycle and Tools groups,
 * the phone bar with its Tools sheet, and every existing page still loading.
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

test("desktop sidebar: the cycle stages, then the tools", async () => {
  const { context, page } = await open("desktop", "sidebar");
  try {
    await page.goto("/gigs");
    const sidebar = page.getByRole("complementary", { name: "Main navigation" });
    const group = (name) => sidebar.getByRole("group", { name });
    const links = async (name) =>
      group(name).getByRole("link").evaluateAll((els) => els.map((el) => [el.getAttribute("title"), el.getAttribute("href")]));

    assert.deepEqual(await links("Cycle"), [
      ["Dig", "/gigs"],
      ["Plan", "/setlist"],
      ["Prep", "/prep"],
      ["Perform", "/perform"],
    ]);
    assert.deepEqual(await links("Tools"), [
      ["Compatibility", "/"],
      ["Studio", "/studio"],
      ["Mashups", "/mashups"],
      ["Favorites", "/favorites"],
      ["Recommendations", "/recommendations"],
      ["History", "/history"],
      ["Taste", "/taste"],
    ]);
    assert.equal(await sidebar.locator('[aria-current="page"]').getAttribute("title"), "Dig");

    await group("Cycle").getByRole("link", { name: "Perform" }).click();
    await page.waitForURL("**/perform");
    await page.getByRole("heading", { level: 1, name: "Perform" }).waitFor();
    assert.equal(await sidebar.locator('[aria-current="page"]').getAttribute("title"), "Perform");

    await group("Tools").getByRole("link", { name: "History" }).click();
    await page.getByRole("heading", { level: 1, name: "History" }).waitFor();
  } finally {
    await context.close();
  }
});

test("desktop sidebar fits a 1280×720 laptop without a scrollbar, and Tools folds away (remembered)", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, baseURL: BASE_URL, reducedMotion: "reduce" });
  const page = await context.newPage();
  try {
    await page.goto("/");
    const sidebar = page.getByRole("complementary", { name: "Main navigation" });
    const tools = sidebar.getByRole("group", { name: "Tools" });
    await tools.getByRole("link", { name: "Compatibility" }).waitFor();
    const toolCount = await tools.getByRole("link").count();

    const nav = await sidebar.locator("nav").evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      scrollbarWidth: getComputedStyle(el).scrollbarWidth,
    }));
    assert.ok(nav.scrollHeight <= nav.clientHeight, `nav scrolls at 1280×720 (${nav.scrollHeight} > ${nav.clientHeight})`);
    assert.equal(nav.scrollbarWidth, "none", "no native scrollbar if it ever has to scroll");

    const toggle = tools.getByRole("button", { name: "Tools" });
    assert.equal(await toggle.getAttribute("aria-expanded"), "true", "open by default");
    await toggle.click();
    assert.equal(await toggle.getAttribute("aria-expanded"), "false");
    // Folded, only the current page's tool stays.
    assert.deepEqual(await tools.getByRole("link").evaluateAll((els) => els.map((el) => el.getAttribute("title"))), ["Compatibility"]);

    await page.reload();
    await tools.getByRole("link", { name: "Compatibility" }).waitFor();
    assert.equal(await toggle.getAttribute("aria-expanded"), "false", "remembered across reloads");
    await page.goto("/gigs");
    await sidebar.getByRole("group", { name: "Cycle" }).getByRole("link", { name: "Dig" }).waitFor();
    assert.equal(await tools.getByRole("link").count(), 0, "no tool is current on Dig");

    await toggle.click();
    assert.equal(await tools.getByRole("link").count(), toolCount);
  } finally {
    await context.close();
  }
});

test("phone bar: Dig, Plan, Prep, Perform and a Tools sheet with every tool", async () => {
  const { context, page } = await open("mobile", "bar");
  try {
    await page.goto("/setlist");
    const nav = page.getByRole("navigation", { name: "Main navigation" }).filter({ visible: true });
    const barLinks = await nav.getByRole("link").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
    assert.deepEqual(barLinks, ["Dig", "Plan", "Prep", "Perform"]);
    assert.equal(await nav.locator('[aria-current="page"]').getAttribute("aria-label"), "Plan");

    const tools = nav.getByRole("button", { name: "Tools", exact: true });
    await tools.click();
    const sheet = page.getByRole("dialog", { name: "Tools" });
    assert.deepEqual(await sheet.getByRole("link").allInnerTexts().then((t) => t.map((s) => s.split("\n")[0])), [
      "Compatibility",
      "Studio",
      "Mashups",
      "Favorites",
      "Recommendations",
      "History",
      "Taste",
    ]);
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Tools");

    await tools.click();
    await sheet.getByRole("link", { name: /Favorites/ }).click();
    await page.getByRole("heading", { level: 1, name: "Favorites" }).waitFor();
    await sheet.waitFor({ state: "detached" });
    assert.equal(await tools.getAttribute("aria-expanded"), "false");

    await nav.getByRole("link", { name: "Dig" }).click();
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
