/**
 * Full-screen pages (`lib/full-screen-routes.ts`): the guest pages a phone
 * opens from a QR and the crowd screens cover the whole window, so the app's
 * nav and artwork wall aren't rendered under them (nothing invisible to tab
 * through, no cover art downloaded on a guest's phone). A guest page whose
 * link is gone stops polling. `pnpm test:e2e` starts the app in mock mode
 * (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const DEAD = "e2e-dead-link-000000000000";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

for (const [name, viewport] of [
  ["desktop", { width: 1440, height: 900 }],
  ["phone", { width: 390, height: 844 }],
]) {
  test(`${name}: no app nav or artwork wall under the guest pages and crowd screens`, async () => {
    const context = await browser.newContext({ viewport, baseURL: BASE_URL, reducedMotion: "reduce" });
    const page = await context.newPage();
    try {
      for (const path of [`/request/${DEAD}`, `/party/${DEAD}`, `/crowd/${DEAD}`, "/perform/crowd"]) {
        const covers = [];
        const onRequest = (req) => req.resourceType() === "image" && covers.push(req.url());
        page.on("request", onRequest);
        await page.goto(path, { waitUntil: "load" });
        await page.waitForTimeout(2000); // the wall would have started loading covers by now (these pages poll, so no networkidle)
        page.off("request", onRequest);
        assert.equal(await page.getByRole("complementary", { name: "Main navigation" }).count(), 0, `${path}: sidebar rendered`);
        assert.equal(await page.getByRole("navigation", { name: "Main navigation" }).count(), 0, `${path}: phone bar rendered`);
        assert.equal(await page.locator("a[href='/gigs']").count(), 0, `${path}: an app nav link is in the tab order`);
        assert.deepEqual(covers, [], `${path}: downloaded cover art for a wall nobody sees`);
      }

      // The app pages still have their nav.
      await page.goto("/perform?set=local");
      await page.getByRole("heading", { level: 1, name: "Perform" }).waitFor();
      const nav = name === "desktop"
        ? page.getByRole("complementary", { name: "Main navigation" })
        : page.getByRole("navigation", { name: "Main navigation" });
      await nav.waitFor();
    } finally {
      await context.close();
    }
  });
}

test("a guest page whose link is gone stops polling", async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, baseURL: BASE_URL, reducedMotion: "reduce" });
  const page = await context.newPage();
  try {
    await page.clock.install();
    const polls = [];
    page.on("request", (req) => {
      if (req.method() === "GET" && new URL(req.url()).pathname === `/api/guest/${DEAD}`) polls.push(req.url());
    });
    const first = page.waitForResponse((res) => new URL(res.url()).pathname === `/api/guest/${DEAD}`);
    await page.goto(`/request/${DEAD}`);
    await page.clock.runFor(100);
    assert.equal((await first).status(), 404);
    await page.waitForTimeout(300); // the 404 lands in state

    await page.clock.runFor(30_000); // six poll intervals
    await page.waitForTimeout(300);
    assert.equal(polls.length, 1, `polled a dead link ${polls.length} times`);
  } finally {
    await context.close();
  }
});
