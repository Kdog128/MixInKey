/**
 * The Set Planner's 🔥/🧊 (Phase 3): a set linked to a gig (`/setlist?gig=`)
 * sends reactions on its pool tracks to the gig's reaction API (Krate's
 * toasts, 🧊 swaps the track out of the pool but not out of the set); other
 * tracks and unlinked sets keep their feedback on this device.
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

const api = (page, path, init) =>
  page.evaluate(
    async ({ path, init }) => {
      const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", "x-client-id": localStorage.getItem("dj-companion-client-id") } });
      return res.json();
    },
    { path, init }
  );

test("linked to a gig: 🔥 and 🧊 reach the gig's pool, the set keeps both tracks", async () => {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, clientId: clientIdFor("e2e-feedback:gig") });
  try {
    const rows = await seedPlannerSet(page, "eight");
    const { gigs } = await api(page, "/api/gigs");
    const friday = gigs.find((g) => g.name === "Blue Light Friday");
    await page.goto(`/setlist?gig=${friday.id}`);
    await page.getByRole("link", { name: "Blue Light Friday" }).waitFor();
    assert.equal(new URL(page.url()).search, "", "the ?gig= param is dropped once linked");
    await settle(page);

    const before = (await api(page, `/api/gigs/${friday.id}`)).dig;
    const inPool = (name) => before.pool.find((t) => t.title === name);
    assert.ok(inPool(rows[0].name), `${rows[0].name} is in the seeded pool`);

    await page.getByRole("button", { name: /^Fire: Keep it in Blue Light Friday's pool/ }).first().click();
    await page.getByText("Fire. Finding more like this for the bench.").waitFor();
    let pool = (await api(page, `/api/gigs/${friday.id}`)).dig.pool;
    assert.equal(pool.find((t) => t.title === rows[0].name).reaction, "fire");

    const iceRow = rows.find((r, i) => i > 0 && inPool(r.name));
    await page.getByRole("group", { name: `React to ${iceRow.name}` }).getByRole("button", { name: /^Ice:/ }).click();
    await page.getByText(/^Iced\./).first().waitFor();
    pool = (await api(page, `/api/gigs/${friday.id}`)).dig.pool;
    assert.equal(pool.length, 50, "the pool stays at 50");
    assert.equal(pool.find((t) => t.title === iceRow.name), undefined, "🧊 took it out of the pool");
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("dj-companion-setlist")).map((t) => t.name));
    assert.ok(stored.includes(iceRow.name), "…but not out of the set");
    const ice = page.getByRole("group", { name: `React to ${iceRow.name}` }).getByRole("button", { name: /^Ice:/ });
    assert.equal(await ice.getAttribute("aria-pressed"), "true");

    await page.getByRole("button", { name: "Unlink this set from the gig" }).click();
    await page.getByRole("link", { name: "Blue Light Friday" }).waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => localStorage.getItem("dj-companion-setlist-gig")), null);
  } finally {
    await context.close();
  }
});

test("no gig: 🔥/🧊 are kept on this device and survive a reload", async () => {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, clientId: clientIdFor("e2e-feedback:local") });
  try {
    const rows = await seedPlannerSet(page, "four");
    await settle(page);
    const group = (name) => page.getByRole("group", { name: `React to ${name}` });
    await group(rows[1].name).getByRole("button", { name: /^Fire: More like this/ }).click();
    await page.getByText("Fire. More like this.").waitFor();
    await group(rows[2].name).getByRole("button", { name: /^Ice: Less like this/ }).click();
    const feedback = await page.evaluate(() => JSON.parse(localStorage.getItem("mixinkey:set-feedback")));
    assert.deepEqual(feedback, { [rows[1].spotify_id]: "fire", [rows[2].spotify_id]: "ice" });

    await page.reload();
    await group(rows[1].name).waitFor();
    assert.equal(await group(rows[1].name).getByRole("button", { name: /^Fire/ }).getAttribute("aria-pressed"), "true");
    await group(rows[2].name).getByRole("button", { name: /^Ice/ }).click();
    assert.equal(await group(rows[2].name).getByRole("button", { name: /^Ice/ }).getAttribute("aria-pressed"), "false");
  } finally {
    await context.close();
  }
});
