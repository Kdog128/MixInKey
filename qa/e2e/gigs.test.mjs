/**
 * Gigs (Phase 1): create a gig (from the Dig composer since Phase 2), edit
 * it, link a saved set (which moves it from Dig to Plan in the cycle
 * indicator), change its stage, delete it, and the "needs the database
 * update" state when the gig tables are missing.
 * `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const GIG_URL = /\/gigs\/[0-9a-f-]{36}$/;
const GIG_ID = /\/gigs\/([0-9a-f-]{36})/;

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const open = (viewport, key) => openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-gigs:${key}`) });
const stage = (page) => page.getByRole("list", { name: /^Gig stage:/ });
const openTab = async (page, name) => {
  await page.getByRole("navigation", { name: "Gig stages" }).getByRole("link", { name: new RegExp(`^${name}\\b`) }).click();
  await page.waitForURL(name === "Dig" ? GIG_URL : new RegExp(`/${name.toLowerCase()}$`));
};

test("lists the visitor's gigs with their sets and stages", async () => {
  const { context, page } = await open("desktop", "list");
  try {
    await page.goto("/gigs");
    const upcoming = page.getByRole("list", { name: "Upcoming" });
    const blueLight = upcoming.getByRole("link", { name: /Blue Light Friday/ });
    await blueLight.waitFor();
    assert.match(await blueLight.innerText(), /UKG Peak Hour · 8 tracks/);
    assert.equal(await blueLight.getByRole("list").getAttribute("aria-label"), "Gig stage: Plan, 2 of 5");
    const rooftop = upcoming.getByRole("link", { name: /Rooftop Day Party/ });
    assert.match(await rooftop.innerText(), /No set linked yet/);
    assert.equal(await rooftop.getByRole("list").getAttribute("aria-label"), "Gig stage: Dig, 1 of 5");
  } finally {
    await context.close();
  }
});

test("create → edit → link a set → change stage → delete", async () => {
  const { context, page } = await open("desktop", "lifecycle");
  try {
    await page.goto("/gigs");
    await page.getByRole("navigation", { name: "Ways to start a gig" }).getByRole("link", { name: /Describe the night/ }).click();
    await page.waitForURL("**/gigs/new");
    const form = page.getByRole("form", { name: "Describe the night" });
    assert.equal(await form.getByRole("button", { name: "Build the 50" }).isDisabled(), true);
    await form.getByLabel("The brief").fill("New Year's Eve in a warehouse: peak-time house and UK garage for 400 people.");
    await form.getByLabel("Gig name (optional)").fill("Warehouse NYE");
    await form.getByLabel("Date (optional)").fill("2026-12-31");
    await form.getByRole("button", { name: "Build the 50" }).click();
    await page.waitForURL(GIG_URL);
    await page.getByRole("heading", { level: 1, name: "Warehouse NYE" }).waitFor();
    assert.equal(await stage(page).getAttribute("aria-label"), "Gig stage: Dig, 1 of 5");
    assert.match(await stage(page).locator('[aria-current="step"]').innerText(), /^Dig\b/);

    const details = page.getByRole("form", { name: "Details" });
    await details.getByLabel("Start", { exact: true }).fill("23:00");
    await details.getByLabel("Peak", { exact: true }).fill("01:30");
    await details.getByLabel("End", { exact: true }).fill("04:00");
    await details.getByLabel("Venue notes").fill("Warehouse, 400 cap, two CDJ-3000s");
    await details.getByLabel("Name").fill("Warehouse New Year's Eve");
    await details.getByRole("button", { name: "Save changes" }).click();
    await details.getByRole("status").filter({ hasText: "Saved" }).waitFor();
    await page.getByRole("heading", { level: 1, name: "Warehouse New Year's Eve" }).waitFor();

    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Warehouse New Year's Eve" }).waitFor();
    assert.equal(await details.getByLabel("Peak", { exact: true }).inputValue(), "01:30");
    assert.equal(await details.getByLabel("Venue notes").inputValue(), "Warehouse, 400 cap, two CDJ-3000s");
    await page.getByText("Thu, Dec 31, 2026 · 23:00–04:00 · peak 01:30").waitFor();

    await openTab(page, "Plan");
    const setCard = page.getByRole("region", { name: "Set" });
    await setCard.getByRole("combobox", { name: "Saved set" }).selectOption({ label: "Friday Warm-up — Deep & Afro · 6 tracks" });
    await setCard.getByRole("button", { name: "Link set" }).click();
    await setCard.getByText("Friday Warm-up — Deep & Afro", { exact: true }).waitFor();
    await page.getByRole("list", { name: "Gig stage: Plan, 2 of 5" }).waitFor();
    assert.match(await stage(page).getByRole("listitem").first().innerText(), /Dig\s*, done/);
    assert.equal(
      await setCard.getByRole("link", { name: "Perform this set" }).getAttribute("href"),
      `/perform?gig=${GIG_ID.exec(page.url())[1]}`
    );

    await page.getByLabel("Move to stage").selectOption("prepped");
    await page.getByRole("list", { name: "Gig stage: Prep, 3 of 5" }).waitFor();

    await page.getByRole("main").getByRole("link", { name: "Gigs", exact: true }).click();
    const card = page.getByRole("link", { name: /Warehouse New Year's Eve/ });
    assert.equal(await card.getByRole("list").getAttribute("aria-label"), "Gig stage: Prep, 3 of 5");
    await card.click();
    await page.waitForURL(/\/gigs\/[0-9a-f-]{36}\/prep$/); // a gig opens on its stage's tab

    await openTab(page, "Dig");
    await page.getByRole("button", { name: "Delete gig" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete this gig?" });
    await dialog.getByRole("button", { name: "Delete gig" }).click();
    await page.waitForURL("**/gigs");
    await page.getByRole("link", { name: /Blue Light Friday/ }).waitFor();
    assert.equal(await page.getByRole("link", { name: /Warehouse New Year's Eve/ }).count(), 0);
  } finally {
    await context.close();
  }
});

test("missing gig tables: a clear notice, /perform opens the gig list, and the launcher still works", async () => {
  const { context, page } = await open("mobile", "no-migration");
  try {
    await context.route("**/api/gigs**", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Gigs need a database update", code: "needs_migration" }),
      })
    );
    await page.goto("/gigs");
    await page.getByRole("heading", { name: "Gigs need a database update" }).waitFor();
    assert.equal(await page.getByRole("navigation", { name: "Ways to start a gig" }).count(), 0);

    await page.goto("/perform");
    await page.waitForURL(/\/gigs$/);
    await page.goto("/perform?set=local");
    const picker = page.getByRole("radiogroup", { name: "Set to perform" });
    await picker.waitFor();
    assert.equal(await picker.getByText("Gigs", { exact: true }).count(), 0);
    await page.getByRole("radio", { name: /UKG Peak Hour/ }).check();
    await page.getByRole("heading", { name: "UKG Peak Hour" }).waitFor();
  } finally {
    await context.close();
  }
});

test("an unknown gig id shows 'Gig not found'", async () => {
  const { context, page } = await open("desktop", "missing");
  try {
    await page.goto("/gigs/00000000-0000-4000-8000-000000000000");
    await page.getByRole("heading", { name: "Gig not found" }).waitFor();
  } finally {
    await context.close();
  }
});

test("a stage change isn't undone by a poll that left before it", async () => {
  const clientId = clientIdFor(`e2e-gigs:poll-save:${Date.now()}`);
  const created = await fetch(`${BASE_URL}/api/gigs`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-client-id": clientId },
    body: JSON.stringify({ name: "Poll Race", gig_date: "2026-12-20" }),
  });
  assert.equal(created.status, 201);
  const { gig } = await created.json();

  const { page, context } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId });
  try {
    // Keep the page polling (as it does while research runs), and hold chosen polls until released.
    const held = [];
    let holdNext = false;
    await page.route(
      (url) => new URL(url).pathname === `/api/gigs/${gig.id}`,
      async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        const res = await route.fetch();
        const body = await res.json();
        if (body.dig) body.dig.poll = true;
        if (holdNext) {
          holdNext = false;
          await new Promise((release) => held.push(release));
        }
        await route.fulfill({ response: res, json: body });
      }
    );
    const nextHeld = async () => {
      const count = held.length;
      holdNext = true;
      while (held.length === count) await page.waitForTimeout(50);
      return held.at(-1);
    };

    await page.goto(`/gigs/${gig.id}`);
    await page.getByRole("list", { name: "Gig stage: Dig, 1 of 5" }).waitFor();
    // A poll leaves with the gig at Dig and is held; meanwhile the DJ moves it to Prep, which saves.
    const releaseOld = await nextHeld();
    await page.getByLabel("Move to stage").selectOption("prepped");
    await page.getByRole("list", { name: "Gig stage: Prep, 3 of 5" }).waitFor();
    // The old poll lands; the page must still show Prep when the next poll leaves.
    const nextPoll = nextHeld();
    releaseOld();
    const releaseNext = await nextPoll;
    assert.equal(await stage(page).getAttribute("aria-label"), "Gig stage: Prep, 3 of 5");
    releaseNext();
  } finally {
    await context.close();
  }
});

test("saved sets that fail to load say so, with Try again, instead of 'No saved sets yet'", async () => {
  const key = `set-load:${Date.now()}`;
  const { context, page } = await open("desktop", key);
  try {
    const created = await fetch(`${BASE_URL}/api/gigs`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-client-id": clientIdFor(`e2e-gigs:${key}`) },
      body: JSON.stringify({ name: "Set Load", gig_date: "2026-12-21" }),
    });
    assert.equal(created.status, 201);
    const { gig } = await created.json();

    const setlists = (url) => new URL(url).pathname === "/api/setlists";
    await page.route(setlists, (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Database unavailable." }) }));
    await page.goto(`/gigs/${gig.id}/plan`); // the Set card is on the Plan tab
    const setCard = page.getByRole("region", { name: "Set", exact: true });
    await setCard.getByRole("alert").getByText("Couldn't load your saved sets.").waitFor();
    assert.equal(await setCard.getByText("No saved sets yet").count(), 0);

    await page.unroute(setlists);
    await setCard.getByRole("button", { name: "Try again" }).click();
    await setCard.getByRole("combobox").selectOption({ label: "Friday Warm-up — Deep & Afro · 6 tracks" });
    await setCard.getByRole("button", { name: "Link set" }).click();
    await setCard.getByText("Friday Warm-up — Deep & Afro", { exact: true }).waitFor();
  } finally {
    await context.close();
  }
});

test("a gig with two linked sets: each row's Perform this set opens that set", async () => {
  const key = `two-sets:${Date.now()}`;
  const clientId = clientIdFor(`e2e-gigs:${key}`);
  const api = (path, init = {}) => fetch(`${BASE_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", "x-client-id": clientId } });
  const { gig } = await (await api("/api/gigs", { method: "POST", body: JSON.stringify({ name: "Two Sets", gig_date: "2026-12-22" }) })).json();
  const { setlists } = await (await api("/api/setlists")).json();
  const names = ["Friday Warm-up — Deep & Afro", "UKG Peak Hour"];
  // The page only offers linking while a gig has no set; a second one comes from the API.
  for (const name of names) {
    const res = await api(`/api/gigs/${gig.id}`, { method: "PATCH", body: JSON.stringify({ link_set_id: setlists.find((s) => s.name === name).id }) });
    assert.equal(res.status, 200);
  }

  const { context, page } = await open("desktop", key);
  try {
    for (const name of names) {
      await page.goto(`/gigs/${gig.id}/plan`);
      const row = page.getByRole("region", { name: "Set", exact: true }).getByRole("listitem").filter({ hasText: name });
      await row.getByRole("link", { name: "Perform this set" }).click();
      await page.waitForURL("**/perform?**");
      await page.getByRole("heading", { level: 2, name }).waitFor();
    }
  } finally {
    await context.close();
  }
});
