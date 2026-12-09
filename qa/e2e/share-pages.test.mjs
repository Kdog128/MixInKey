/**
 * Share pages (Phase 6b), end to end in mock mode: the DJ makes a read-only
 * tracklist link from a played gig's review (with a SoundCloud mix link) and
 * a pool link from the gig page's pool toolbar; a stranger opens each in a
 * separate browser context (another visitor, no app navigation, nothing to
 * edit) and sees the played set with timestamps, BPM and key, or the pool
 * without the brief; a pool link never opens a tracklist; "New link" kills
 * the old address and "Turn off" kills the link with a clear message. The
 * tracklist also on a phone (no sideways scroll). `pnpm test:e2e` starts the
 * app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now();
const GONE = "This link was turned off or never existed.";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const api = (path, clientId) => fetch(`${BASE_URL}${path}`, { headers: { "x-client-id": clientId } });

async function gigByName(clientId, name) {
  const { gigs } = await (await api("/api/gigs", clientId)).json();
  return gigs.find((g) => g.name === name);
}

/** What a stranger sees: a fresh visitor in its own context, on a page with no app navigation and nothing to edit. */
async function stranger(viewport = "desktop") {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-share-stranger:${RUN}:${viewport}`) });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { context, page, errors };
}

async function assertReadOnly(page) {
  const shared = page.locator("[data-guest-page]");
  assert.equal(await shared.locator("input, textarea, select, [contenteditable=true]").count(), 0, "nothing to type into");
  for (const name of [/Copy link/, /New link/, /Turn off/, /Save/, /Share/, /Delete/, /🔥|Keep|Ice/]) {
    assert.equal(await shared.getByRole("button", { name }).count(), 0, `no ${name} control`);
  }
  const covered = await page.evaluate(() =>
    [
      [24, 200],
      [24, innerHeight - 24],
      [innerWidth / 2, innerHeight - 24],
    ].every(([x, y]) => document.elementFromPoint(x, y)?.closest("[data-guest-page]") != null)
  );
  assert.ok(covered, "the app's navigation is covered by the shared page");
}

test("tracklist link from the review: a stranger sees the played set read-only; new link and turn off take effect at once", async () => {
  const clientId = clientIdFor(`e2e-share:${RUN}`);
  const gig = await gigByName(clientId, "Sunset Terrace");
  assert.ok(gig, "the demo seed has the played gig");
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId });
  const guest = await stranger();
  try {
    await page.goto(`/gigs/${gig.id}/review`);
    const card = page.locator("#share");
    await card.getByRole("heading", { name: "Share the tracklist" }).waitFor();

    // The recorded mix: a non-SoundCloud link is refused as you type; a SoundCloud link saves (canonical).
    const field = card.getByLabel(/Recorded mix/);
    await field.fill("https://example.com/my-set");
    await card.getByText(/full https link to a SoundCloud track/).waitFor();
    await field.fill("https://m.soundcloud.com/dj-kyn/sunset-terrace?si=share");
    await card.getByRole("button", { name: "Save link" }).click();
    await page.getByText("Mix link saved").waitFor();
    assert.equal(await field.inputValue(), "https://soundcloud.com/dj-kyn/sunset-terrace");

    await card.getByRole("button", { name: "Share the tracklist" }).click();
    const url = new URL(await card.getByTestId("share-tracklist-url").textContent());
    assert.match(url.pathname, /^\/t\/[A-Za-z0-9_-]{22,64}$/);

    // The stranger: the night, the mix (its player waits for a press), numbered rows with timestamps, BPM and key.
    await guest.page.goto(url.pathname);
    await guest.page.getByRole("heading", { level: 1, name: "Sunset Terrace" }).waitFor();
    const rows = guest.page.getByTestId("tracklist-row");
    const count = await rows.count();
    assert.ok(count >= 8, `the played set (${count} rows)`);
    assert.equal(await rows.first().getByTestId("tracklist-time").textContent(), "0:00");
    const times = await guest.page.getByTestId("tracklist-time").allTextContents();
    assert.ok(times.every((t, i) => i === 0 || t !== "0:00"), `timestamps climb: ${times.join(", ")}`);
    assert.match(await rows.nth(1).innerText(), /\d+ BPM/);
    assert.match(await rows.nth(1).innerText(), /\d{1,2}[AB] · [A-G]/);
    assert.ok((await guest.page.locator("[data-guest-page] [data-mix-badge]").count()) >= 1, "mix badges between tracks");
    assert.match(await guest.page.getByTestId("tracklist-meta").textContent(), new RegExp(`${count} tracks · \\d+:\\d\\d:\\d\\d`));
    await guest.page.getByRole("button", { name: "Play the mix on SoundCloud" }).waitFor();
    assert.equal(await guest.page.locator("iframe").count(), 0, "no third-party player before the listener asks");
    assert.equal(await guest.page.getByRole("link", { name: /Open on SoundCloud/ }).getAttribute("href"), "https://soundcloud.com/dj-kyn/sunset-terrace");
    await assertReadOnly(guest.page);
    const body = await (await fetch(`${BASE_URL}/api/share/${url.pathname.split("/").at(-1)}`)).text();
    assert.ok(!/client_id|review_notes|Perfect slow burn|Hotel Vera/.test(body), "no ids, review notes or venue notes in the public answer");

    // A pool link is a different thing: a tracklist token isn't a pool page.
    await guest.page.goto(url.pathname.replace("/t/", "/s/"));
    await guest.page.getByText(GONE).waitFor();

    // New link: the old address stops working, the new one works.
    await card.getByRole("button", { name: "New link" }).click();
    await card.getByTestId("share-tracklist-url").filter({ hasNotText: url.pathname }).waitFor();
    const fresh = new URL(await card.getByTestId("share-tracklist-url").textContent());
    await guest.page.goto(url.pathname);
    await guest.page.getByText(GONE).waitFor();
    await guest.page.getByText("Ask the DJ for a fresh link.").waitFor();
    await guest.page.goto(fresh.pathname);
    await guest.page.getByRole("heading", { level: 1, name: "Sunset Terrace" }).waitFor();

    // Turn off: the stranger gets the clear message.
    await card.getByRole("button", { name: "Turn off" }).click();
    await card.getByRole("button", { name: "Share the tracklist" }).waitFor();
    await guest.page.reload();
    await guest.page.getByText(GONE).waitFor();
    assert.deepEqual(guest.errors, []);
  } finally {
    await context.close();
    await guest.context.close();
  }
});

test("pool link from the gig page: a stranger sees the pool without the brief; a pool link isn't a tracklist; turn off", async () => {
  const clientId = clientIdFor(`e2e-share-pool:${RUN}`);
  const gig = await gigByName(clientId, "Blue Light Friday");
  const { pool } = (await (await api(`/api/gigs/${gig.id}`, clientId)).json()).dig;
  assert.ok(pool.length > 0, "the demo gig has a pool");
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId });
  const guest = await stranger();
  try {
    await page.goto(`/gigs/${gig.id}`);
    await page.getByRole("heading", { name: /Track pool/ }).waitFor();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    const popover = page.getByRole("dialog", { name: "Read-only pool link" });
    await popover.getByRole("button", { name: "Share the pool" }).click();
    const url = new URL(await popover.getByTestId("share-pool-url").textContent());
    assert.match(url.pathname, /^\/s\/[A-Za-z0-9_-]{22,64}$/);

    await guest.page.goto(url.pathname);
    await guest.page.getByRole("heading", { level: 1, name: "Blue Light Friday" }).waitFor();
    assert.equal(await guest.page.getByTestId("pool-row").count(), pool.length);
    assert.match(await guest.page.getByTestId("pool-row").first().innerText(), new RegExp(pool[0].title.replace(/[()]/g, ".")));
    assert.match(await guest.page.getByTestId("pool-row").first().innerText(), /\d+ BPM/);
    assert.ok(!(await guest.page.locator("[data-guest-page]").innerText()).includes(gig.brief.slice(0, 30)), "the brief stays private");
    await assertReadOnly(guest.page);

    await guest.page.goto(url.pathname.replace("/s/", "/t/"));
    await guest.page.getByText(GONE).waitFor();

    await popover.getByRole("button", { name: "Turn off" }).click();
    await popover.getByRole("button", { name: "Share the pool" }).waitFor();
    await guest.page.goto(url.pathname);
    await guest.page.getByText(GONE).waitFor();
    assert.deepEqual(guest.errors, []);
  } finally {
    await context.close();
    await guest.context.close();
  }
});

test("the shared tracklist on a phone: one column, no sideways scroll", async () => {
  const clientId = clientIdFor(`e2e-share-phone:${RUN}`);
  const gig = await gigByName(clientId, "Halloween Warehouse");
  const res = await fetch(`${BASE_URL}/api/gigs/${gig.id}/share?scope=tracklist`, { method: "POST", headers: { "Content-Type": "application/json", "x-client-id": clientId }, body: "{}" });
  const { path } = await res.json();
  const guest = await stranger("mobile");
  try {
    await guest.page.goto(path);
    await guest.page.getByRole("heading", { level: 1, name: "Halloween Warehouse" }).waitFor();
    assert.ok((await guest.page.getByTestId("tracklist-row").count()) > 0);
    const overflow = await guest.page.locator("[data-guest-page]").evaluate((el) => el.scrollWidth - el.clientWidth);
    assert.ok(overflow <= 0, `no sideways scroll (${overflow}px)`);
    const row = await guest.page.getByTestId("tracklist-row").nth(1).boundingBox();
    assert.ok(row.width <= 390, `rows fit the phone (${row.width}px)`);
    assert.deepEqual(guest.errors, []);
  } finally {
    await guest.context.close();
  }
});
