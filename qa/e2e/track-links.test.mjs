/**
 * SoundCloud/Hypeddit link-outs end to end (Phase 7b), in a real browser
 * against the app in mock mode: a freshly researched pool shows the pages
 * research found as link-out icons (validated hosts, new tab, noopener); a
 * Set Planner set linked to a gig shows them on its rows; a played gig's
 * review shows them on its transitions; and the export dialog says why the
 * Beatport buy list is search links.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const LINK_OUT = /^https:\/\/(?:(?:www\.|m\.|on\.)?soundcloud\.com|(?:www\.)?hypeddit\.com)\/\S+$/;

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const open = (key, viewport = "desktop") => openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-track-links:${key}`) });

async function api(page, path, init) {
  return page.evaluate(
    async ({ path, init }) => {
      const res = await fetch(path, {
        ...init,
        headers: { "x-client-id": localStorage.getItem("dj-companion-client-id"), "content-type": "application/json" },
      });
      return { status: res.status, body: await res.json() };
    },
    { path, init }
  );
}

/** Every link-out icon in `scope`: service, href, target, rel, accessible name. */
const linkOuts = (scope) =>
  scope.locator("a[data-link-out]").evaluateAll((links) =>
    links.map((a) => ({ service: a.dataset.linkOut, href: a.getAttribute("href"), target: a.target, rel: a.rel, name: a.getAttribute("aria-label") }))
  );

function assertSafe(links) {
  for (const link of links) {
    assert.match(link.href, LINK_OUT, `${link.service} link on a SoundCloud/Hypeddit host`);
    assert.equal(link.target, "_blank");
    assert.match(link.rel, /\bnoopener\b/);
    assert.match(link.rel, /\bnoreferrer\b/);
    assert.match(link.name, /^(Listen on SoundCloud|Open on Hypeddit): \S/);
  }
}

test("a researched pool shows SoundCloud and Hypeddit link-outs where research found them", async () => {
  const { context, page } = await open("pool");
  try {
    await page.goto("/gigs");
    const created = await api(page, "/api/gigs", {
      method: "POST",
      body: JSON.stringify({ name: "Links rooftop", brief: "Rooftop day party: deep and Afro house through golden hour, then UK garage to finish.", brief_settings: { genres: ["Afro House", "UK Garage"] } }),
    });
    assert.equal(created.status, 201);
    const id = created.body.gig.id;
    assert.equal((await api(page, `/api/gigs/${id}/research`, { method: "POST" })).status, 201);

    await page.goto(`/gigs/${id}`);
    await page.mouse.move(700, 5);
    await page.getByRole("region", { name: "Research" }).getByText("Pool ready", { exact: true }).first().waitFor({ timeout: 90_000 });
    const pool = page.getByRole("list", { name: "Track pool" });
    await page.waitForFunction(() => document.querySelectorAll('[aria-label="Track pool"] > li[data-rfd-draggable-id]').length === 50, null, { timeout: 60_000 });

    const links = await linkOuts(pool);
    assertSafe(links);
    assert.ok(links.some((l) => l.service === "soundcloud"), "some pool track has a SoundCloud page");
    assert.ok(links.some((l) => l.service === "hypeddit"), "some pool track has a Hypeddit page");
    assert.ok(links.length < 50, "only tracks research found a page for get an icon");

    // Every icon matches its row's stored sources (the API's pool), and names the row's track.
    const { body } = await api(page, `/api/gigs/${id}`);
    const stored = body.dig.pool.flatMap((t) => t.sources.filter((s) => s.url && LINK_OUT.test(s.url)).map((s) => s.url));
    assert.deepEqual(new Set(links.map((l) => l.href)), new Set(stored));
    const row = pool.locator(":scope > li").filter({ has: page.locator("a[data-link-out]") }).first();
    const title = (await row.locator("p").first().innerText()).split("\n")[0].trim();
    assert.ok((await row.locator("a[data-link-out]").first().getAttribute("aria-label")).endsWith(`: ${title}`));
    // The research log's source links and the confidence popover still list every page; the icons don't replace them.
  } finally {
    await context.close();
  }
});

test("a set linked to a gig shows its tracks' pages; the export dialog explains the Beatport buy list", async () => {
  const { context, page } = await open("planner");
  try {
    await page.goto("/gigs");
    const { gigs } = (await api(page, "/api/gigs")).body;
    const friday = gigs.find((g) => g.name === "Blue Light Friday");
    const { dig } = (await api(page, `/api/gigs/${friday.id}`)).body;
    const withPage = dig.pool.filter((t) => t.sources.some((s) => LINK_OUT.test(s.url ?? ""))).slice(0, 2);
    const without = dig.pool.find((t) => !t.sources.some((s) => LINK_OUT.test(s.url ?? "")));
    const rows = [...withPage, without].map((t, i) => ({
      spotify_id: t.spotify_id, position: i + 1, name: t.title, artist: t.artist, album: t.album ?? "", image: t.artwork_url,
      bpm: t.bpm, original_bpm: t.bpm, musical_key: t.musical_key, camelot_label: t.camelot, duration_ms: t.duration_ms ?? 0,
    }));
    await page.evaluate(
      ({ rows, gig }) => {
        localStorage.setItem("dj-companion-setlist", JSON.stringify(rows));
        localStorage.setItem("dj-companion-setlist-gig", JSON.stringify(gig));
      },
      { rows, gig: { id: friday.id, name: friday.name } }
    );
    await page.goto("/setlist");
    await page.mouse.move(700, 5);
    await page.getByRole("link", { name: friday.name }).waitFor();
    const icon = page.locator("[data-set-index] a[data-link-out]").first();
    await icon.waitFor();
    const links = await linkOuts(page.locator("[data-set-index]"));
    assertSafe(links);
    for (const [i, track] of withPage.entries()) {
      const row = await linkOuts(page.locator(`[data-set-index="${i}"]`));
      assert.ok(row.length > 0 && row.every((l) => l.name.endsWith(`: ${track.title}`)), `row ${i + 1} links ${track.title}`);
    }
    assert.equal(await page.locator(`[data-set-index="2"] a[data-link-out]`).count(), 0, "a track without a page gets no icon");

    await page.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText(/Beatport has no public API that lets other apps add tracks to your cart or wishlist/).waitFor();
  } finally {
    await context.close();
  }
});

test("a played gig's review shows the pages on its transitions", async () => {
  const { context, page } = await open("review", "mobile");
  try {
    await page.goto("/gigs");
    const { gigs } = (await api(page, "/api/gigs")).body;
    const played = gigs.filter((g) => g.status === "reviewed" || g.status === "played");
    let found = false;
    for (const gig of played) {
      const { body } = await api(page, `/api/gigs/${gig.id}/review`);
      const incoming = (body.review?.transitions ?? []).map((t) => body.review.played[t.to].track.spotify_id);
      if (!incoming.some((id) => body.links[id])) continue;
      await page.goto(`/gigs/${gig.id}/review`);
      const transitions = page.getByRole("list", { name: "Transitions", exact: true });
      await transitions.locator("a[data-link-out]").first().waitFor();
      const links = await linkOuts(transitions);
      assertSafe(links);
      const expected = incoming.flatMap((id) => ["soundcloud", "hypeddit"].map((service) => body.links[id]?.[service]).filter(Boolean));
      assert.deepEqual(links.map((l) => l.href), expected);
      found = true;
      break;
    }
    assert.ok(found, "a seeded past night has a transition into a track with a page");
  } finally {
    await context.close();
  }
});
