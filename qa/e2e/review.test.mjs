/**
 * Post-set review (Phase 6a), end to end in mock mode: perform a short set
 * on the demo gig "Blue Light Friday" (a guest request accepted, crowd taps,
 * an off-plan pick, a skip), end it → the gig is played → "Review the set"
 * opens the review (the set in numbers, planned vs played, transitions with
 * badges, the key journey, the curves, the crowd, the requests) → rate it
 * and add a note → the gig is reviewed → `/review` shows insight cards
 * (with the demo seed's past sets) and lists the gig → the taste profile's
 * learned signals took what the sets show. Plus the phone layout and the
 * nav. `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { CLOCK, clientIdFor, openPage } from "../harness.mjs";
import { installFakeWakeLock } from "./fake-wake-lock.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const T0 = new Date(CLOCK).getTime();
const RUN = Date.now();

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const api = (path, clientId, init = {}) => fetch(`${BASE_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", "x-client-id": clientId, ...init.headers } });

async function gigByName(clientId, name) {
  const { gigs } = await (await api("/api/gigs", clientId)).json();
  return gigs.find((g) => g.name === name);
}

/** Retries `fn` until it returns truthy (guest pages and now playing are polled). */
async function eventually(fn, { timeout = 15_000, step = 300 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, step));
  }
}

test("perform → end → played → review (timelines, transitions, key journey, curves, crowd, requests) → rate → reviewed → /review insights → learned signals", async () => {
  const clientId = clientIdFor(`e2e-review:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId });
  await installFakeWakeLock(context);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const at = (minutes) => page.clock.setFixedTime(new Date(T0 + minutes * 60_000));
  try {
    const before = await gigByName(clientId, "Blue Light Friday");
    assert.equal(before.status, "planned");
    const tasteBefore = await (await api("/api/taste", clientId)).json();
    assert.equal(tasteBefore.learned.sets ?? null, null, "nothing learned from sets before the first review");

    // Perform: start, an off-plan pick on the second track, then guest requests: a guest's request and taps (through the public API), accepted.
    await page.goto("/perform");
    await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
    await page.getByRole("button", { name: "Start Perform mode" }).click();
    const mode = page.getByRole("dialog", { name: "Perform mode: UKG Peak Hour" });
    await mode.getByRole("button", { name: "Start set" }).click();
    await page.locator("[data-testid=log-status][data-log=saved]").waitFor();
    await at(6);
    await page.keyboard.press("Space");
    await at(9);
    await page.keyboard.press("o");
    const offPlan = page.getByRole("dialog", { name: "Off-plan: best for right now" });
    await offPlan.getByRole("list", { name: "Off-plan picks" }).getByRole("listitem").first().getByRole("button", { name: "Play next" }).click();
    await offPlan.waitFor({ state: "hidden" });

    await page.keyboard.press("r");
    const panel = page.getByRole("dialog", { name: "The set" });
    await panel.getByRole("button", { name: "Open requests" }).click();
    const token = new URL(await panel.getByTestId("request-url").textContent()).pathname.split("/").at(-1);
    const guest = (path, body) => fetch(`${BASE_URL}/api/guest/${token}${path}`, { method: "POST", headers: { "Content-Type": "application/json", "x-guest-device": "e2e-review-guest-0001" }, body: JSON.stringify(body) });
    const sent = await guest("", { track: { id: "nUmlf4It1aVJMoVXSmH7Ls", name: "Say It Twice", artist: "Kayla Strand" }, guest_name: "Ana" });
    assert.equal(sent.status, 201);
    await eventually(async () => (await guest("/react", { counts: { fire: 4, hands: 2 } })).ok);
    await panel.getByRole("button", { name: "Accept Say It Twice" }).click();
    await page.getByText("Say It Twice is in").waitFor();
    await panel.getByRole("button", { name: "Close the panel" }).click();
    await panel.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-perform-mode")), true, "closing the side panel hands focus back to Perform mode");

    // Play on from the keyboard (focus is back on Perform mode), end.
    for (const minute of [12, 18, 24]) {
      await at(minute);
      const playing = await mode.getByTestId("now-playing-title").textContent();
      await page.keyboard.press("Space");
      await eventually(async () => (await mode.getByTestId("now-playing-title").textContent()) !== playing);
    }
    await at(30);
    await mode.getByRole("button", { name: "End set" }).click();
    await mode.getByRole("button", { name: "Tap again to end" }).click();
    await mode.getByRole("region", { name: "Set done" }).waitFor();
    await page.locator("[data-testid=log-status][data-log=saved]").waitFor();
    assert.equal((await gigByName(clientId, "Blue Light Friday")).status, "played", "ending the set moves the gig to played");

    // The review, from Set done.
    await mode.getByRole("link", { name: "Review the set" }).click();
    await page.waitForURL(`**/gigs/${before.id}/review`);
    await page.getByRole("heading", { name: "Planned vs played" }).waitFor();
    const stat = (label) => page.locator(`[data-stat="${label}"]`);
    assert.equal(await stat("Tracks played").locator(".font-mono").textContent(), "5");
    assert.match(await stat("Tracks played").innerText(), /of 8 planned/);
    assert.equal(await stat("Off-plan").locator(".font-mono").textContent(), "1");
    assert.equal(await stat("Requests").locator(".font-mono").textContent(), "1");
    assert.equal(await stat("Crowd taps").locator(".font-mono").textContent(), "6");
    assert.match(await stat("Set length").innerText(), /30:00/);

    const timelines = page.locator("#timelines");
    assert.equal(await timelines.getByRole("group", { name: "Played running order" }).getByRole("button").count(), 5);
    assert.equal(await timelines.getByTestId("played-off_plan").count(), 1);
    assert.ok((await timelines.getByTestId("planned-unplayed").count()) >= 1);
    await timelines.getByTestId("played-off_plan").hover();
    await timelines.getByText(/Off-plan\.$/).waitFor();

    const transitions = page.locator("#transitions");
    assert.equal(await transitions.getByRole("listitem").count(), 4);
    assert.equal(await transitions.locator("[data-transition-kind=off_plan]").count(), 1);
    assert.ok((await transitions.locator("[data-mix-badge]").count()) >= 3, "multi-factor badges on the transitions");
    await transitions.getByText(/^Plan had /).first().waitFor();

    const journey = page.getByTestId("key-journey");
    await journey.getByText(/^Key 1 of \d+/).waitFor();
    await journey.getByRole("slider", { name: "Step through the key journey" }).press("End");
    await journey.getByText(/→/).first().waitFor();
    assert.match(await page.locator("#curves").getByRole("img").getAttribute("aria-label"), /^BPM over the set\. Planned \d+ → \d+ BPM/);

    const crowd = page.locator("#crowd");
    await crowd.getByLabel("Fire: 4").first().waitFor();
    assert.equal(await crowd.getByTestId("track-reactions").count(), 1);
    const requests = page.locator("#requests");
    assert.match(await requests.getByTestId("request-taken").innerText(), /Say It Twice[\s\S]*from Ana/);

    // Rate it and add a note → reviewed.
    await page.getByRole("radio", { name: "5 stars" }).click();
    await page.getByLabel("Notes").fill("Peak landed right on time; the off-plan pick saved the middle.");
    await page.getByRole("button", { name: "Save review" }).click();
    await page.getByText("Review saved").waitFor();
    await page.getByRole("button", { name: "Update review" }).waitFor();
    const after = await gigByName(clientId, "Blue Light Friday");
    assert.equal(after.status, "reviewed");
    assert.deepEqual([after.review.rating, after.review.notes], [5, "Peak landed right on time; the off-plan pick saved the middle."]);

    // /review: the gig, reviewed, and insight cards from every set (the demo seed's past gigs + this one).
    await page.goto("/review");
    await page.getByRole("heading", { name: "What your sets say" }).waitFor();
    const insights = page.getByRole("list", { name: "Insights" }).getByRole("listitem");
    assert.ok((await insights.count()) >= 2, "insight cards");
    assert.match(await insights.first().innerText(), /\S/);
    const card = page.getByTestId("played-gig").filter({ hasText: "Blue Light Friday" });
    assert.equal(await card.getByLabel("Rated 5 of 5").count(), 1);

    // The loop closes: the taste profile learned from the sets, explicitly, and Reset clears it.
    const taste = await (await api("/api/taste", clientId)).json();
    assert.ok(taste.learned.sets?.set_count >= 2, "learned.sets fed");
    assert.ok(taste.learned.sets.lines.length >= 1);
    const answers = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, i % 2 ? "b" : "a"]));
    assert.equal((await api("/api/taste", clientId, { method: "PUT", body: JSON.stringify({ answers }) })).status, 200);
    await page.goto("/taste");
    const fromSets = page.getByRole("list", { name: "What your sets say" }).getByRole("listitem");
    await fromSets.first().waitFor();
    assert.equal(await fromSets.count(), taste.learned.sets.lines.length);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("the nav has Review on a phone (in More); a gig can be marked as played by hand", async () => {
  const clientId = clientIdFor(`e2e-review-nav:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "mobile", clientId });
  try {
    await page.goto("/review");
    const nav = page.getByRole("navigation", { name: "Main navigation" }).filter({ visible: true });
    await nav.getByRole("button", { name: "More", exact: true }).click();
    const review = page.getByRole("dialog", { name: "More" }).getByRole("link", { name: /^Review/ });
    assert.equal(await review.getAttribute("aria-current"), "page");
    await page.keyboard.press("Escape");

    const gig = await gigByName(clientId, "Rooftop Day Party");
    await page.goto(`/gigs/${gig.id}`);
    await page.getByRole("button", { name: "Mark as played" }).click();
    await page.getByRole("link", { name: "Review the set" }).click();
    await page.getByRole("heading", { name: "No set logged for this gig" }).waitFor();
    await page.getByRole("radio", { name: "3 stars" }).click();
    await page.getByRole("button", { name: "Save review" }).click();
    await page.getByText("Review saved").waitFor();
    assert.equal((await gigByName(clientId, "Rooftop Day Party")).status, "reviewed");
  } finally {
    await context.close();
  }
});
