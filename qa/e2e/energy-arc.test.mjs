/**
 * The Set Planner's Energy Arc (Phase 3): 160 px per track with horizontal
 * scroll, the last cover reachable and whole, the fixed BPM axis, maximize,
 * the hover card's mini Camelot wheel, drag / keyboard BPM changes, the line
 * colour toggle, auto-scroll to a new track, and the arc following a dragged
 * track-list row live. Sets come from `qa/planner-sets.mjs` (mock catalog).
 * `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage, settle } from "../harness.mjs";
import { seedPlannerSet } from "../planner-sets.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

async function planner(viewport, key, set) {
  const opened = await openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-arc:${key}`) });
  const rows = await seedPlannerSet(opened.page, set);
  await opened.page.locator("[data-arc-node]").first().waitFor();
  await settle(opened.page);
  return { ...opened, rows };
}

const nodes = (page) => page.locator("[data-arc-node]");
const scroller = (page) => page.locator(".energy-arc-scroll").first();

/** Node centres (plot px), scroll metrics and whether the last cover is fully inside the visible chart. */
const geometry = (page) =>
  scroller(page).evaluate((el) => {
    const box = el.getBoundingClientRect();
    const covers = [...el.querySelectorAll("[data-arc-node]")].map((n) => n.firstElementChild.getBoundingClientRect());
    const last = covers[covers.length - 1];
    return {
      xs: covers.map((r) => Math.round(r.left + r.width / 2 - box.left + el.scrollLeft)),
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      scrollLeft: el.scrollLeft,
      lastVisible: last.left >= box.left && last.right <= box.right,
    };
  });

const axis = (page) =>
  page.locator("svg[data-axis-min]").first().evaluate((svg) => [Number(svg.dataset.axisMin), Number(svg.dataset.axisMax)]);

const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("dj-companion-setlist") ?? "[]"));

test("20 tracks: 160 px per track, horizontal scroll, the last cover reachable and whole", async () => {
  const { context, page } = await planner("desktop", "twenty", "twenty");
  try {
    assert.deepEqual(await axis(page), [111, 136]);
    const rest = await geometry(page);
    assert.equal(rest.xs.length, 20);
    assert.ok(rest.xs.slice(1).every((x, i) => x - rest.xs[i] === 160), `spacing ${rest.xs}`);
    assert.equal(rest.xs[0], 80);
    assert.equal(rest.scrollWidth, 3200);
    assert.ok(rest.clientWidth < rest.scrollWidth);
    assert.equal(rest.lastVisible, false);

    // The "scroll on" button pages through to the end.
    const next = page.getByRole("button", { name: "Scroll the arc on" });
    while (await next.isVisible()) {
      await next.click();
      await page.waitForTimeout(450);
    }
    const end = await geometry(page);
    assert.equal(end.scrollLeft, end.scrollWidth - end.clientWidth);
    assert.equal(end.lastVisible, true);
    assert.ok(await page.getByRole("button", { name: "Scroll the arc back" }).isVisible());
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
  } finally {
    await context.close();
  }
});

test("4 tracks (122–127 BPM) fill the card without scrolling on an 118–136 axis", async () => {
  const { context, page } = await planner("desktop", "four", "four");
  try {
    assert.deepEqual(await axis(page), [118, 136]);
    const g = await geometry(page);
    assert.equal(g.scrollWidth, g.clientWidth);
    assert.ok(g.xs[1] - g.xs[0] >= 160);
    assert.equal(g.lastVisible, true);
  } finally {
    await context.close();
  }
});

test("hover and keyboard focus show the track card with a mini Camelot wheel", async () => {
  const { context, page } = await planner("desktop", "hover", "eight");
  try {
    await nodes(page).nth(2).hover();
    const card = page.locator("[data-arc-card]");
    await card.waitFor();
    assert.match(await card.innerText(), /Kwaito Memory/);
    assert.match(await card.innerText(), /Smooth Mix/);
    assert.equal(await card.getByRole("img", { name: /^Camelot wheel/ }).count(), 1);

    await page.mouse.move(5, 5);
    await card.waitFor({ state: "hidden" });
    await nodes(page).first().focus();
    await card.waitFor();
    assert.match(await card.innerText(), /Low Tide Signals/);
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-arc-node") === "1");
    assert.match(await card.innerText(), /Umoya/);
  } finally {
    await context.close();
  }
});

test("dragging a cover, or ↑/↓ on it, changes the track's BPM and keeps the original", async () => {
  const { context, page, rows } = await planner("desktop", "drag", "eight");
  try {
    const node = nodes(page).nth(1);
    const box = await node.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 30, { steps: 6 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 60, { steps: 6 });
    await page.getByText("Release to set").waitFor();
    await page.mouse.up();
    let after = await stored(page);
    assert.ok(after[1].bpm > rows[1].bpm, `${after[1].bpm} > ${rows[1].bpm}`);
    assert.equal(after[1].original_bpm, rows[1].bpm);

    await nodes(page).nth(3).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    after = await stored(page);
    assert.equal(after[3].bpm, rows[3].bpm - 6);
  } finally {
    await context.close();
  }
});

test("maximize opens the arc full screen and closes with the button or Escape", async () => {
  const { context, page } = await planner("desktop", "max", "twenty");
  try {
    await page.getByRole("button", { name: "Maximize the Energy Arc" }).click();
    const dialog = page.getByRole("dialog", { name: "Energy Arc, full screen" });
    await dialog.waitFor();
    await dialog.locator("[data-arc-node]").first().waitFor();
    const size = await dialog.boundingBox();
    assert.ok(size.width > 1300 && size.height > 800, JSON.stringify(size));
    assert.equal(await dialog.locator("[data-arc-node]").count(), 20);
    await dialog.getByRole("button", { name: "Close the full-screen arc" }).click();
    await dialog.waitFor({ state: "hidden" });

    await page.getByRole("button", { name: "Maximize the Energy Arc" }).click();
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  } finally {
    await context.close();
  }
});

test("the line colour toggle switches to build / peak / comedown and is remembered", async () => {
  const { context, page } = await planner("desktop", "line", "twenty");
  try {
    const colors = () => page.locator("[data-arc-segment]").evaluateAll((els) => [...new Set(els.map((e) => e.dataset.fromColor))]);
    assert.ok(!(await colors()).includes("#ef4444"));
    await page.getByRole("button", { name: /^Line colours/ }).click();
    await page.getByRole("menuitemradio", { name: /Build · peak · comedown/ }).click();
    await page.waitForFunction(() => document.querySelector('[data-arc-segment="12"]')?.dataset.fromColor === "#ef4444");
    assert.deepEqual((await colors()).sort(), ["#3b82f6", "#a855f7", "#ef4444"]);
    await page.reload();
    await nodes(page).first().waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("mixinkey:arc-line")), "phases");
    assert.ok((await colors()).includes("#ef4444"));
  } finally {
    await context.close();
  }
});

test("rings take the outgoing mix badge's tone", async () => {
  const { context, page } = await planner("desktop", "rings", "eight");
  try {
    const tones = await nodes(page).evaluateAll((els) => els.map((e) => e.dataset.ringTone));
    // Smooth mixes through the house run, a clash into the last track (Tension Wire, 4A), nothing after the last.
    assert.deepEqual(tones, ["good", "good", "good", "good", "good", "good", "hard", "none"]);
  } finally {
    await context.close();
  }
});

test("a newly added track scrolls into view", async () => {
  const { context, page } = await planner("desktop", "add", "twenty");
  try {
    assert.equal((await geometry(page)).scrollLeft, 0);
    const input = page.getByLabel("Search for Add Track");
    await input.fill("Umoya");
    await page.getByRole("listbox").getByRole("option").filter({ hasText: "Umoya" }).first().click();
    await page.getByText('Added "Umoya" to set').waitFor();
    await page.waitForFunction(() => document.querySelectorAll("[data-arc-node]").length === 21);
    await page.waitForFunction(() => {
      const el = document.querySelector(".energy-arc-scroll");
      return el && el.scrollLeft === el.scrollWidth - el.clientWidth;
    });
    assert.equal((await geometry(page)).lastVisible, true);
  } finally {
    await context.close();
  }
});

test("dragging a track-list row reorders the arc live, before the drop", async () => {
  const { context, page, rows } = await planner("desktop", "rows", "eight");
  try {
    const firstNode = () => nodes(page).first().getAttribute("aria-label");
    assert.match(await firstNode(), new RegExp(`^1\\. ${rows[0].name}`));
    // Pick the row up by its grip and move it one row down, without dropping.
    const grip = page.getByRole("button", { name: `Reorder ${rows[0].name}` });
    await grip.scrollIntoViewIfNeeded();
    const box = await grip.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(x, y + i * 10);
      await page.waitForTimeout(30);
    }
    await page.waitForFunction((name) => document.querySelector("[data-arc-node]")?.getAttribute("aria-label")?.startsWith(`1. ${name}`), rows[1].name);
    assert.deepEqual(
      (await stored(page)).map((r) => r.name),
      rows.map((r) => r.name),
      "nothing is saved until the drop"
    );
    await page.mouse.up();
    await page.waitForFunction((name) => JSON.parse(localStorage.getItem("dj-companion-setlist"))[1].name === name, rows[0].name);
    assert.match(await firstNode(), new RegExp(`^1\\. ${rows[1].name}`));
  } finally {
    await context.close();
  }
});

test("phone: the arc scrolls sideways inside the card, the page doesn't", async () => {
  const { context, page } = await planner("mobile", "phone", "eight");
  try {
    const g = await geometry(page);
    assert.ok(g.scrollWidth === 8 * 160 && g.clientWidth < 400);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
    await nodes(page).nth(0).tap();
    await page.locator("[data-arc-card]").waitFor();
  } finally {
    await context.close();
  }
});
