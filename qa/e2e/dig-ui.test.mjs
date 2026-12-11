/**
 * Dig UI end to end (Phase 2b), in a real browser against the app in mock
 * mode (`pnpm test:e2e` starts it with MOCK_LATENCY=0, so a dig finishes in
 * a few seconds): brief → research → pool of 50 → each reaction → the bench
 * refill keeps the pool at 50 → promote, lock, sort, transitions, preview →
 * the taste quiz and profile reset → the seed-one-track flow; plus the
 * research-paused state, Dig's "needs a database update" state, and the
 * one-thumb phone layout.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const GIG_URL = /\/gigs\/[0-9a-f-]{36}$/;

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const open = (viewport, key) => openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-dig-ui:${key}`) });
const poolRows = (page) => page.getByRole("list", { name: "Track pool" }).locator(":scope > li");
const toast = (page, title) => page.getByRole("dialog").filter({ hasText: title }).first();

async function waitForPool(page, timeout = 60_000) {
  await page.getByRole("region", { name: "Research" }).getByText("Pool ready", { exact: true }).first().waitFor({ timeout });
  await page.waitForFunction(() => document.querySelectorAll('[aria-label="Track pool"] > li[data-rfd-draggable-id]').length === 50, null, { timeout });
}

test("brief → research → pool of 50 → reactions → bench keeps it at 50 → sort, transitions, preview", async () => {
  const { context, page } = await open("desktop", "flow");
  try {
    await page.goto("/gigs");
    await page.getByRole("navigation", { name: "Ways to start a gig" }).getByRole("link", { name: /Describe the night/ }).click();
    const form = page.getByRole("form", { name: "Describe the night" });
    await form.getByRole("button", { name: "Rooftop day party" }).click();
    assert.match(await form.getByLabel("The brief").inputValue(), /^Rooftop day party in San Francisco/);
    assert.equal(await form.getByRole("button", { name: "Afro House" }).getAttribute("aria-pressed"), "true");
    await form.getByRole("button", { name: "Optional settings" }).getByText(/ROOFTOP|Rooftop/).waitFor();

    const search = form.getByLabel("Search for Tracks I already want");
    await search.fill("low tide");
    await form.getByRole("option", { name: /Low Tide Signals/ }).click();
    await form.getByRole("list", { name: "Tracks I already want" }).getByText("Low Tide Signals").waitFor();

    const popularity = form.getByRole("slider", { name: /Popularity/ });
    await popularity.focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await form.getByText("Leaning underground").waitFor();

    await form.getByLabel("Gig name (optional)").fill("E2E Rooftop");
    await form.getByRole("button", { name: "Build the 50" }).click();
    await page.waitForURL(GIG_URL);
    await page.getByRole("heading", { level: 1, name: "E2E Rooftop" }).waitFor();
    await page.getByText(/Rooftop \/ day party · .*Leaning underground/).waitFor();
    await waitForPool(page);

    const research = page.getByRole("region", { name: "Research" });
    assert.match(await research.innerText(), /50\/50 pool · \d+ bench/);
    await research.getByRole("button", { name: "Research log" }).click();
    await research.getByRole("list", { name: "Research log" }).getByText(/^Done: 50\/50 in the pool/).waitFor();
    assert.equal(await poolRows(page).filter({ hasText: "Low Tide Signals" }).count(), 1, "the wanted track is in the pool");

    // 🔥: stays, pressed, Krate's toast.
    const fire = poolRows(page).nth(0).getByRole("button", { name: /^Fire:/ });
    await fire.click();
    await toast(page, "Fire. Finding more like this for the bench.").waitFor();
    assert.equal(await fire.getAttribute("aria-pressed"), "true");
    // 👍: stays, pressed, no toast.
    const keep = poolRows(page).nth(1).getByRole("button", { name: /^Keep:/ });
    await keep.click();
    await page.waitForFunction((el) => el.getAttribute("aria-pressed") === "true", await keep.elementHandle());

    // 👎 and 🧊: removed, replaced from the bench, pool stays at 50.
    const thirdTitle = (await poolRows(page).nth(2).locator("p").first().innerText()).split("\n")[0];
    await poolRows(page).nth(2).getByRole("button", { name: /^Skip:/ }).click();
    await toast(page, "Skipped. Replaced from the bench.").waitFor();
    assert.equal(await poolRows(page).count(), 50);
    assert.notEqual((await poolRows(page).nth(2).locator("p").first().innerText()).split("\n")[0], thirdTitle);

    await poolRows(page).nth(3).getByRole("button", { name: /^Ice:/ }).click();
    await toast(page, "Iced. Replaced and steering away from that lane.").waitFor();
    assert.equal(await poolRows(page).count(), 50);

    // The 🔥 refill finishes in the background; the pool is still 50 and the bench is ranked.
    await page.waitForFunction(() => !document.querySelector('[aria-label="Refilling"]'), null, { timeout: 30_000 });
    assert.match(await research.innerText(), /50\/50 pool · \d+ bench · \d+ ✨ · 1 🔥/);

    // + Pool from the bench: the pool stays at 50 and says which track went to the bench.
    const bench = page.getByRole("complementary", { name: /Might also work/ });
    await bench.getByRole("button", { name: /^Add .+ to the pool$/ }).first().click();
    await toast(page, "Pool stays at 50").waitFor();
    assert.equal(await poolRows(page).count(), 50);

    // Lock: skip and ice are disabled on a locked track.
    const fifth = poolRows(page).nth(4);
    await fifth.getByRole("button", { name: /^Lock / }).click();
    await fifth.getByRole("button", { name: /^Unlock / }).waitFor();
    assert.equal(await fifth.getByRole("button", { name: /^Skip:/ }).isDisabled(), true);
    assert.equal(await fifth.getByRole("button", { name: /^Ice:/ }).isDisabled(), true);

    // Sort by BPM; Transitions turns on with multi-factor badges.
    await page.getByRole("button", { name: /^Sort/ }).click();
    await page.getByRole("menuitemradio", { name: "By BPM, low to high" }).click();
    await page.getByRole("button", { name: /Sort · By BPM, low to high/ }).waitFor();
    const bpms = await poolRows(page).evaluateAll((rows) =>
      rows.map((row) => Number(row.querySelector(".w-14")?.textContent?.replace(/\D+$/, "") ?? NaN)).filter(Number.isFinite)
    );
    assert.ok(bpms.length >= 40, `read ${bpms.length} BPMs`);
    assert.deepEqual(bpms, [...bpms].sort((a, b) => a - b));
    assert.equal(await page.getByRole("switch", { name: "Show transition badges" }).getAttribute("aria-checked"), "true");
    await page.getByText(/(Smooth Mix|Subtle Shift|Building Energy|Energy Push|Wind Down|Hard Transition|Energy Drop)$/).first().waitFor();

    // Preview: one shared player bar.
    await poolRows(page).nth(0).getByRole("button", { name: "Play 30-second preview" }).click();
    const player = page.getByRole("region", { name: "Preview player" });
    await player.getByText(/^30s preview/).waitFor();
    await player.getByRole("button", { name: "Stop" }).click();
    await player.waitFor({ state: "detached" });

    // The confidence popover lists the sources.
    await poolRows(page).nth(1).getByRole("button", { name: /BPM\/key confidence: .*Show sources/ }).click();
    await page.getByRole("list", { name: "Sources" }).waitFor();
    await page.keyboard.press("Escape");

    // The gig list shows the pool size.
    await page.locator('a[href="/gigs"]').filter({ visible: true }).first().click(); // the nav's Gigs (the page's "All gigs" link went in the UI cleanup)
    await page.getByRole("link", { name: /E2E Rooftop/ }).getByText(/50\s+in pool/).waitFor();
  } finally {
    await context.close();
  }
});

test("previews: a failed load can be retried, a refused resume shows Play, one that lands after leaving the page stays quiet; a typed theme keeps what's typed", async () => {
  const { context, page } = await open("desktop", "previews");
  // Count every play() and let the test refuse them, as a browser's autoplay policy can.
  await context.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    window.__media = { plays: 0, refuse: false };
    HTMLMediaElement.prototype.play = function () {
      window.__media.plays += 1;
      return window.__media.refuse ? Promise.reject(new DOMException("Refused", "NotAllowedError")) : play.call(this);
    };
  });
  try {
    await page.goto("/gigs");
    const gigs = await page.evaluate(async () => (await (await fetch("/api/gigs", { headers: { "x-client-id": localStorage.getItem("dj-companion-client-id") } })).json()).gigs);
    const gig = gigs.find((g) => g.name === "Blue Light Friday");
    await page.goto(`/gigs/${gig.id}`);
    await poolRows(page).first().waitFor();
    const row = (i) => poolRows(page).nth(i);
    const player = page.getByRole("region", { name: "Preview player" });

    // The first Deezer request fails; the next try fetches it again and plays.
    let failures = 1;
    await page.route("**/api/deezer/preview", (route) => (failures-- > 0 ? route.fulfill({ status: 502, body: "{}" }) : route.continue()));
    await row(0).getByRole("button", { name: "Play 30-second preview" }).click();
    await player.getByText("No preview available for this track").waitFor();
    await row(0).getByRole("button", { name: "Play 30-second preview" }).click();
    await row(0).getByRole("button", { name: "Pause preview" }).waitFor();
    // The playing row's waveform lights up what's been played.
    await row(0).locator("[data-waveform=ready] svg path").nth(1).waitFor({ state: "attached" });

    // Paused, then the browser refuses to resume: the row offers Play again, not Pause.
    await row(0).getByRole("button", { name: "Pause preview" }).click();
    await row(0).getByRole("button", { name: "Play 30-second preview" }).waitFor();
    const plays = await page.evaluate(() => {
      window.__media.refuse = true;
      return window.__media.plays;
    });
    await row(0).getByRole("button", { name: "Play 30-second preview" }).click();
    await page.waitForFunction((n) => window.__media.plays > n, plays);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
    assert.equal(await row(0).getByRole("button", { name: "Pause preview" }).count(), 0);
    await page.evaluate(() => (window.__media.refuse = false));

    // Hold each preview request until the test lets it through.
    await page.unroute("**/api/deezer/preview");
    let release;
    const hold = () => new Promise((resolve) => (release = resolve));
    let held = hold();
    await page.route("**/api/deezer/preview", async (route) => {
      await held;
      await route.continue();
    });

    // Asked for again after Stop while its preview is still on its way: it plays once that lands.
    await row(1).getByRole("button", { name: "Play 30-second preview" }).click();
    await player.getByRole("button", { name: "Stop" }).click();
    await row(1).getByRole("button", { name: "Play 30-second preview" }).click();
    release();
    await row(1).getByRole("button", { name: "Pause preview" }).waitFor();
    await player.getByRole("button", { name: "Stop" }).click();

    // A preview still loading when the DJ leaves the page never plays.
    held = hold();
    const before = await page.evaluate(() => window.__media.plays);
    await row(2).getByRole("button", { name: "Play 30-second preview" }).click();
    await player.getByRole("button", { name: "Play" }).waitFor();
    await page.getByRole("link", { name: "Gigs", exact: true }).first().click();
    await page.waitForURL(/\/gigs$/);
    release();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 1_000)));
    assert.equal(await page.evaluate(() => window.__media.plays), before);

    // Typing a theme that starts with a chip's name ("Summer") keeps every letter.
    await page.goto("/gigs/new");
    const form = page.getByRole("form", { name: "Describe the night" });
    const settings = form.getByRole("button", { name: /Optional settings/ });
    if ((await settings.getAttribute("aria-expanded")) !== "true") await settings.click();
    const theme = form.getByLabel("Your own theme");
    await theme.pressSequentially("Summer party");
    assert.equal(await theme.inputValue(), "Summer party");
    await form.locator("fieldset").filter({ hasText: "Theme / holiday" }).getByRole("button", { name: "Halloween" }).click();
    assert.equal(await theme.inputValue(), "");
  } finally {
    await context.close();
  }
});

test("seed one track → six vibe questions → the brief → research", async () => {
  const { context, page } = await open("desktop", "seed");
  try {
    await page.goto("/gigs/new?from=track");
    const flow = page.getByRole("region", { name: "Seed one track" });
    const search = flow.getByLabel("Search for 1 · Pick one track");
    await search.fill("rubber floor");
    await flow.getByRole("option", { name: /Rubber Floor/ }).click();
    // A double-click on an answer moves on one question, not two.
    await flow.getByRole("button", { name: "Club" }).dblclick();
    await flow.getByText("2 · The vibe · 2 / 6").waitFor();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)));
    await flow.getByText("2 · The vibe · 2 / 6").waitFor({ timeout: 1_000 });
    for (const answer of ["Peak time", "Mixed crowd", "Build it up", "A bit of both", "Mix of eras"]) {
      await flow.getByRole("button", { name: answer }).click();
    }
    await flow.getByText("The brief this builds").waitFor();
    await flow.getByText(/^Build a pool around "Rubber Floor" by /).waitFor();
    await flow.getByText(/^Rubber Floor vibes · Peak time$/).waitFor();
    await flow.getByRole("button", { name: "Build the 50" }).click();
    await page.waitForURL(GIG_URL);
    await page.getByRole("heading", { level: 1, name: "Rubber Floor vibes · Peak time" }).waitFor();
    await waitForPool(page);
    assert.equal(await poolRows(page).filter({ hasText: "Rubber Floor" }).count() >= 1, true, "the seed is in the pool");
  } finally {
    await context.close();
  }
});

test("the research log keeps following when a poll adds many lines at once", async () => {
  const { context, page } = await open("desktop", "log-follow");
  try {
    await page.goto("/gigs");
    const gigs = await page.evaluate(async () => (await (await fetch("/api/gigs", { headers: { "x-client-id": localStorage.getItem("dj-companion-client-id") } })).json()).gigs);
    const gig = gigs.find((g) => g.name === "Blue Light Friday");
    // The gig's dig, with a run whose log grows by 40 lines between two polls.
    let polls = 0;
    await page.route((url) => url.pathname === `/api/gigs/${gig.id}`, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const res = await route.fetch();
      const body = await res.json();
      assert.ok(body.dig?.run, "the demo gig has a research run");
      polls += 1;
      const count = polls === 1 ? 3 : 43;
      body.dig.poll = true;
      body.dig.run.log = Array.from({ length: count }, (_, i) => ({ at: new Date(Date.UTC(2026, 11, 10, 20, 0, i)).toISOString(), level: "info", message: `Line ${i + 1}` }));
      await route.fulfill({ response: res, json: body });
    });
    await page.goto(`/gigs/${gig.id}`);
    await page.getByRole("button", { name: "Research log" }).click();
    const log = page.getByRole("list", { name: "Research log" });
    await log.getByText("Line 3", { exact: true }).waitFor();
    await log.getByText("Line 43", { exact: true }).waitFor({ timeout: 15_000 });
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
    const gap = await log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    assert.ok(gap < 2, `the log follows to its last line (${gap}px above the bottom)`);
  } finally {
    await context.close();
  }
});

test("taste quiz → profile → reset", async () => {
  const { context, page } = await open("desktop", "taste");
  try {
    await page.goto("/taste");
    await page.getByRole("heading", { level: 1, name: "Taste quiz" }).waitFor();
    await page.getByText("Taste profile · 1 / 10").waitFor();
    assert.equal(await page.getByRole("button", { name: "Back", exact: true }).isDisabled(), true);
    await page.getByRole("button", { name: /Groovy tech house/ }).click();
    await page.getByText("Taste profile · 2 / 10").waitFor();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByText("Taste profile · 1 / 10").waitFor();
    assert.equal(await page.getByRole("button", { name: /Groovy tech house/ }).getAttribute("aria-pressed"), "true");
    for (let i = 1; i <= 10; i++) {
      await page.getByText(`Taste profile · ${i} / 10`).waitFor();
      await page.getByRole("button", { name: /^Or that/ }).click();
    }
    await page.getByRole("heading", { level: 1, name: "Taste profile" }).waitFor();
    await toast(page, "Saved. Every new dig is tuned to you.").waitFor();
    const answers = page.getByRole("region", { name: "Quiz answers" });
    await answers.getByText("Keep it four-on-the-floor").waitFor();

    await page.getByRole("button", { name: "Reset" }).click();
    await toast(page, "Learned signals cleared").waitFor();
    assert.equal(await page.getByText("Nothing yet.", { exact: true }).count(), 2);
    // Phase 6: what played sets taught is cleared too (a fresh visitor has none yet).
    await page.getByRole("group", { name: "From your sets" }).getByText(/^Nothing yet\. Once two played sets are reviewed/).waitFor();

    await page.getByRole("button", { name: "Retake" }).click();
    await page.getByText("Taste profile · 1 / 10").waitFor();
    assert.equal(await page.getByRole("button", { name: /Groovy tech house/ }).getAttribute("aria-pressed"), "true");
  } finally {
    await context.close();
  }
});

test("phone: one-thumb pool — big reaction targets, bench sheet with + Pool", async () => {
  const { context, page } = await open("mobile", "phone");
  try {
    await page.goto("/gigs");
    await page.getByRole("link", { name: /Blue Light Friday/ }).getByText(/50\s+in pool/).waitFor();
    await page.getByRole("link", { name: /Blue Light Friday/ }).click();
    await poolRows(page).first().waitFor();
    for (const name of [/^Fire:/, /^Keep:/, /^Skip:/, /^Ice:/]) {
      const box = await poolRows(page).nth(1).getByRole("button", { name }).boundingBox();
      assert.ok(box && box.width >= 44 && box.height >= 44, `${name} is ${box?.width}×${box?.height}`);
    }
    await page.getByRole("button", { name: /^Bench \(\d+\)/ }).click();
    const sheet = page.getByRole("complementary", { name: /Might also work/ });
    const add = sheet.getByRole("button", { name: /^Add .+ to the pool$/ }).first();
    const box = await add.boundingBox();
    assert.ok(box && box.height >= 44, `+ Pool is ${box?.height} px tall`);
    await add.click();
    await toast(page, "Pool stays at 50").waitFor();
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });
  } finally {
    await context.close();
  }
});

test("research paused: the composer says why and still saves the gig", async () => {
  const key = "paused";
  const { context, page } = await open("desktop", key);
  const clientId = clientIdFor(`e2e-dig-ui:${key}`);
  try {
    const call = (path, body) =>
      fetch(`${BASE_URL}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "x-client-id": clientId, "content-type": "application/json" },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      }).then((res) => res.json());
    // Use up today's digs (distinct briefs, so the brief cache can't serve them).
    const { limits } = await call("/api/dig/status");
    for (let i = 0; i < limits.visitor; i++) {
      const { gig } = await call("/api/gigs", { name: `Cap ${i}`, brief: `Cap test ${i}: a warehouse night of deep house number ${i}.` });
      await call(`/api/gigs/${gig.id}/research`, {});
    }
    const deadline = Date.now() + 30_000;
    while ((await call("/api/dig/status")).code !== "cap_visitor") {
      assert.ok(Date.now() < deadline, "the visitor cap never kicked in");
      await new Promise((r) => setTimeout(r, 500));
    }

    await page.goto("/gigs/new");
    const form = page.getByRole("form", { name: "Describe the night" });
    await form.getByText("Research is paused for today", { exact: true }).waitFor();
    await form.getByLabel("The brief").fill("A brand-new brief nobody has dug: minimal and dub techno at a loft party.");
    await form.getByRole("button", { name: "Save the gig" }).click();
    await page.waitForURL(GIG_URL);
    await toast(page, "Gig saved. Research is paused").waitFor();
    const research = page.getByRole("region", { name: "Research" });
    await research.getByText("Research is paused for today", { exact: true }).waitFor();
    await page.getByText("No pool yet. Build the 50 to start research.").waitFor();
  } finally {
    await context.close();
  }
});

test("Dig's migration missing: the gig page still loads and says Dig needs a database update", async () => {
  const { context, page } = await open("desktop", "dig-migration");
  try {
    await context.route(/\/api\/gigs\/[0-9a-f-]{36}$/, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({
        response: res,
        json: { gig: body.gig, dig: null, dig_error: { code: "needs_migration", error: "Dig needs a database update that hasn't been applied to this site yet. Everything else keeps working." } },
      });
    });
    await page.goto("/gigs");
    await page.getByRole("link", { name: /Blue Light Friday/ }).click();
    await page.getByRole("heading", { level: 1, name: "Blue Light Friday" }).waitFor();
    await page.getByRole("heading", { name: "Dig needs a database update" }).waitFor();
    await page.getByRole("region", { name: "Set" }).waitFor();
    assert.equal(await page.getByRole("list", { name: "Track pool" }).count(), 0);
  } finally {
    await context.close();
  }
});
