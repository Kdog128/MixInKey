#!/usr/bin/env node
/**
 * Scroll smoothness for pages with many cards (Phase 3's artwork backgrounds
 * and dark texture must stay cheap): scrolls a page 12 px per animation
 * frame for `--frames` frames and reports the frame-time median and p95 and
 * how many frames took longer than 1.5× a 60 Hz frame. Headless Chromium
 * renders in software, so compare before and after on the same machine, not
 * against a real GPU.
 *
 *   node qa/scroll-perf.mjs --url=http://127.0.0.1:3100 [--frames=240]
 *
 * Pages: the gig page (50 pool rows + bench) and the Set Planner with 20
 * tracks. Mock mode only.
 */
import { chromium } from "playwright";
import { openPage, parseArgs, settle } from "./harness.mjs";
import { seedPlannerSet } from "./planner-sets.mjs";

const args = parseArgs();
const url = args.url ?? "http://127.0.0.1:3100";
const frames = Number(args.frames ?? 240);

const PAGES = {
  "gig pool (50 rows)": async (page) => {
    await page.goto("/gigs");
    await page.getByRole("link", { name: /Blue Light Friday/ }).click();
    await page.getByRole("navigation", { name: "Gig stages" }).getByRole("link", { name: /^Dig\b/ }).click();
    await page.locator("[data-track-id]").nth(40).waitFor();
  },
  "Set Planner (20 tracks)": async (page) => {
    await seedPlannerSet(page, "twenty");
  },
};

function measure(n) {
  return new Promise((done) => {
    const times = [];
    let last = performance.now();
    let i = 0;
    const step = (now) => {
      times.push(now - last);
      last = now;
      window.scrollBy(0, 12);
      if (++i < n) requestAnimationFrame(step);
      else done(times.slice(5));
    };
    requestAnimationFrame(step);
  });
}

const browser = await chromium.launch();
try {
  for (const [name, open] of Object.entries(PAGES)) {
    // Not frozen: the mosaic runs as it does for a visitor.
    const { context, page } = await openPage(browser, { baseURL: url });
    await open(page);
    await settle(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    const times = (await page.evaluate(measure, frames)).sort((a, b) => a - b);
    const q = (p) => times[Math.min(times.length - 1, Math.floor(p * times.length))].toFixed(1);
    const slow = times.filter((t) => t > 25).length;
    console.log(`${name.padEnd(24)} median ${q(0.5)} ms  p95 ${q(0.95)} ms  >25 ms: ${slow}/${times.length}`);
    await context.close();
  }
} finally {
  await browser.close();
}
