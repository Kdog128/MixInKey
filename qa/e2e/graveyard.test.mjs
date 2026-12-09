/**
 * The graveyard (Phase 6b), end to end in mock mode: a never-play mark from
 * a pool row and an always-play mark from the review's transitions, and the
 * next bench refill and research name both in their logs (the lists reach
 * the research input); then `/review/graveyard` — the demo's iced, skipped
 * and never-played tracks, brought back (thaw the ice, into an upcoming
 * gig's pool) or laid to rest, the lists edited in place, the fog still
 * with reduced motion, and the phone layout. `pnpm test:e2e` starts the app
 * in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now();

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const api = async (path, clientId, init = {}) => {
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", "x-client-id": clientId, ...init.headers } });
  return { status: res.status, body: await res.json() };
};

async function gigByName(clientId, name) {
  const { body } = await api("/api/gigs", clientId);
  return body.gigs.find((g) => g.name === name);
}

async function eventually(fn, { timeout = 60_000, step = 400 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, step));
  }
}

const line = (mark) => `${mark.artist} — ${mark.title}`;
const logText = (run) => run.log.map((l) => l.message).join("\n");

/** Opens the list menu on `scope` (a row) and picks `choice`. */
async function mark(page, scope, choice) {
  await scope.getByRole("button", { name: /^Track lists for/ }).click();
  await page.getByRole("menuitemradio", { name: new RegExp(choice) }).click();
}

test("never-play from a pool row and always-play from the review → the next refill and research steer by both", async () => {
  const clientId = clientIdFor(`e2e-graveyard-lists:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  try {
    const blue = await gigByName(clientId, "Blue Light Friday");
    await page.goto(`/gigs/${blue.id}`);
    const row = page.locator("[data-track-id]").nth(1);
    await mark(page, row, "Never play again");
    await row.locator("[data-mark=never]").filter({ visible: true }).waitFor();
    await page.getByText("On your never-play list.").first().waitFor();
    const { body: afterPool } = await api("/api/graveyard", clientId);
    assert.equal(afterPool.never.length, 1);
    assert.equal(afterPool.never[0].context, "pool");
    const never = afterPool.never[0];

    // 🔥 another track: its bench refill names the list in its log.
    const unreacted = page.locator("[data-track-id]").filter({ has: page.getByRole("button", { name: /^Fire:/, pressed: false }) });
    await unreacted.nth(2).getByRole("button", { name: /^Fire:/ }).click();
    const refill = await eventually(async () => {
      const run = (await api(`/api/gigs/${blue.id}`, clientId)).body.dig?.refill;
      return run && !run.active && run;
    });
    assert.match(logText(refill), new RegExp(`Your lists: leaving out ${line(never)}`));

    // Always-play from a past night's review.
    const terrace = await gigByName(clientId, "Sunset Terrace");
    await page.goto(`/gigs/${terrace.id}/review`);
    const transition = page.getByRole("list", { name: "Transitions" }).getByRole("listitem").first();
    await mark(page, transition, "Always play");
    await transition.locator("[data-mark=always]").filter({ visible: true }).waitFor();
    const { body: lists } = await api("/api/graveyard", clientId);
    assert.equal(lists.always.length, 1);
    assert.equal(lists.always[0].context, "review");

    // The next research carries both lists (log, prompt lines, don't-suggest list).
    const rooftop = await gigByName(clientId, "Rooftop Day Party");
    const started = await api(`/api/gigs/${rooftop.id}/research`, clientId, { method: "POST" });
    assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.match(logText(started.body.run), new RegExp(`Your lists: leaving out ${line(never)}; leaning toward ${line(lists.always[0])}`));
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("/review/graveyard: plots, bring back (thaw, into a pool), lay to rest, lists edited in place, still fog with reduced motion", async () => {
  const clientId = clientIdFor(`e2e-graveyard-page:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  try {
    await page.goto("/review");
    await page.getByRole("link", { name: /Track graveyard/ }).click();
    await page.waitForURL("**/review/graveyard");
    const plot = (reason) => page.locator(`[data-plot=${reason}]`);
    for (const reason of ["iced", "skipped", "never_played"]) await plot(reason).waitFor();
    assert.equal(await page.locator(".graveyard-fog").first().evaluate((el) => getComputedStyle(el).animationName), "none", "the fog holds still with reduced motion");

    // Thaw the only iced track: the plot empties.
    await page.getByRole("button", { name: "Bring back Somebody Like You Tonight" }).click();
    await page.getByRole("menuitem", { name: /Clear the ice/ }).click();
    await page.getByText("Somebody Like You Tonight is thawed").waitFor();
    await plot("iced").waitFor({ state: "detached" });

    // Into an upcoming gig's pool.
    const rooftop = await gigByName(clientId, "Rooftop Day Party");
    await page.getByRole("button", { name: "Bring back Discoteca" }).click();
    await page.getByRole("menuitem", { name: /Rooftop Day Party/ }).click();
    await page.getByText(/Discoteca is (back in|on) Rooftop Day Party/).waitFor();
    await page.locator("[data-grave]", { hasText: "Discoteca" }).getByText("In Rooftop Day Party’s pool").waitFor();
    const { body: gig } = await api(`/api/gigs/${rooftop.id}`, clientId);
    assert.ok([...gig.dig.pool, ...gig.dig.bench].some((t) => t.title === "Discoteca" && /graveyard/.test(t.reason ?? t.rank_reason ?? "")));

    // Lay one to rest, then change its list in place.
    await page.getByRole("button", { name: "Bring back Funky Bus Home" }).click();
    await page.getByRole("menuitem", { name: /Never play again/ }).click();
    const neverList = page.locator("[data-list=never]");
    await neverList.getByText("Funky Bus Home").waitFor();
    await page.locator("[data-grave]", { hasText: "Funky Bus Home" }).waitFor({ state: "detached" });
    await mark(page, neverList.getByRole("listitem").first(), "Always play");
    await page.locator("[data-list=always]").getByText("Funky Bus Home").waitFor();
    await neverList.getByText(/^Nothing yet/).waitFor();
    const { body: lists } = await api("/api/graveyard", clientId);
    assert.deepEqual([lists.always.map((m) => m.title), lists.never.length], [["Funky Bus Home"], 0]);

    // Motion on: the fog drifts.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    assert.equal(await page.locator(".graveyard-fog").first().evaluate((el) => getComputedStyle(el).animationName), "graveyard-fog-drift");
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }

  const phone = await openPage(browser, { baseURL: BASE_URL, viewport: "phone", clientId });
  try {
    await phone.page.goto("/review/graveyard");
    await phone.page.locator("[data-plot=skipped]").waitFor();
    assert.equal(await phone.page.evaluate(() => document.scrollingElement.scrollWidth <= window.innerWidth), true, "no sideways scroll on a phone");
  } finally {
    await phone.context.close();
  }
});
