/**
 * Guest requests and crowd reactions (Phase 5c), two devices: the DJ in
 * Perform mode on the demo gig "Blue Light Friday" (its set "UKG Peak Hour")
 * opens requests from the Requests tab; a guest on a phone (its own browser
 * context, no login) opens the request link, searches and requests a track.
 * The DJ's queue scores it against what's playing and the rest of the set;
 * Accept slots it in at its best position and logs `request_accepted`, and
 * the guest's page says it's in the set. Also: strong language turned away,
 * the per-guest rate limit (page and API), and 🔥/🙌 taps reaching the DJ's
 * live meter and the log as `crowd_reaction`. `pnpm test:e2e` starts the app
 * in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";
import { installFakeWakeLock } from "./fake-wake-lock.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now();
const SET = ["Tension Wire", "Pirate Radio Sunday", "Rooftop in Peckham", "Overtime", "Wobble Theory", "Lights on Lower Marsh", "Sheffield Shuffle", "Speed Trap"];

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

/** Polls `fn` until it returns something truthy. */
async function eventually(fn, what, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}

const api = (path, clientId, init = {}) => fetch(`${BASE_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", "x-client-id": clientId, ...init.headers } });

async function readSession(id, clientId) {
  const res = await api(`/api/perform/sessions/${id}`, clientId);
  assert.equal(res.status, 200);
  return res.json();
}

/** The DJ: Perform mode on the demo gig, the set started (and saved), requests opened from the Requests tab. */
async function djWithRequests(key) {
  const clientId = clientIdFor(`e2e-guest-requests:dj:${key}:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId });
  await installFakeWakeLock(context);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto("/perform");
  await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
  await page.getByRole("button", { name: "Start Perform mode" }).click();
  const mode = page.getByRole("dialog", { name: "Perform mode: UKG Peak Hour" });
  await mode.getByRole("button", { name: "Start set" }).click();
  await page.waitForFunction((t) => document.querySelector("[data-testid=now-playing-title]")?.textContent === t, SET[0]);
  await page.locator("[data-testid=log-status][data-log=saved]").waitFor();

  await page.keyboard.press("r");
  const panel = page.getByRole("dialog", { name: "The set" });
  await panel.getByRole("tab", { name: "Requests", selected: true }).waitFor();
  await panel.getByRole("button", { name: "Open requests" }).click();
  const url = new URL(await panel.getByTestId("request-url").textContent());
  assert.equal(url.origin, new URL(BASE_URL).origin);
  assert.match(url.pathname, /^\/request\/[A-Za-z0-9_-]{22,}$/);
  const sessionId = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("mixinkey:perform-live:"));
    return key ? JSON.parse(localStorage.getItem(key)).sessionId : null;
  });
  assert.ok(sessionId);
  return { context, page, mode, panel, clientId, sessionId, path: url.pathname, errors };
}

/** A guest's phone: its own browser, nobody's visitor id that matters, the request link. */
async function guestPhone(path, key) {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "mobile", clientId: clientIdFor(`e2e-guest-requests:guest:${key}:${RUN}`) });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(path);
  await page.getByRole("heading", { level: 1, name: "Blue Light Friday" }).waitFor();
  return { context, page, errors };
}

/** Search, then tap the result whose title is `name`. */
async function pick(page, query, name) {
  await page.getByTestId("guest-search").fill(query);
  await page.getByTestId("guest-results").getByRole("button").filter({ hasText: name }).first().click();
  await page.getByTestId("guest-compose").getByText(name, { exact: true }).waitFor();
}

async function send(page, { name, message } = {}) {
  if (name != null) await page.getByTestId("guest-name").fill(name);
  if (message != null) await page.getByTestId("guest-message").fill(message);
  // While the request is on its way, the guest can't pick another track (its answer would replace that pick).
  let release;
  const held = new Promise((resolve) => (release = resolve));
  const route = (url) => /\/api\/guest\/[^/]+$/.test(new URL(url).pathname);
  await page.route(route, async (r) => {
    if (r.request().method() === "POST") await held;
    await r.continue().catch(() => undefined);
  });
  await page.getByRole("button", { name: "Send request" }).click();
  await page.getByRole("button", { name: "Pick another track" }).and(page.locator(":disabled")).waitFor();
  release();
  await page.unroute(route, { behavior: "ignoreErrors" });
}

const pending = async (dj) => (await (await api(`/api/perform/sessions/${dj.sessionId}/requests`, dj.clientId)).json()).pending;

test("a guest's phone requests a track; the DJ sees it scored with its best slot, accepts it into that slot, and it's logged", async () => {
  const dj = await djWithRequests("accept");
  const guest = await guestPhone(dj.path, "accept");
  try {
    await dj.panel.getByRole("button", { name: "Close the panel" }).click();
    // The guest: now playing (the name stays hidden unless the DJ shows it), search, request.
    assert.equal(await guest.page.getByTestId("guest-now").textContent(), "React to what’s on");
    await pick(guest.page, "garage gospel", "Garage Gospel");
    await send(guest.page, { name: "Ana", message: "It’s my birthday!" });
    await guest.page.getByTestId("guest-sent").getByText("Sent to the DJ").waitFor();
    const mine = guest.page.getByTestId("guest-mine").getByRole("listitem");
    await mine.filter({ hasText: "Garage Gospel" }).getByText("With the DJ").waitFor();

    // The DJ: the header counts it (polled); the queue shows it with a score, a verdict, the badge out of now playing and its best slot.
    await dj.page.getByRole("button", { name: "Requests (1 waiting)" }).click();
    const row = dj.panel.getByTestId("guest-request").filter({ hasText: "Garage Gospel" });
    await row.waitFor();
    const score = Number(await row.getAttribute("data-score"));
    const slot = Number(await row.getAttribute("data-slot"));
    assert.ok(Number.isInteger(score) && score >= 0 && score <= 100, `score ${score}`);
    assert.ok(slot >= 1 && slot <= SET.length, `slot ${slot}`);
    assert.match(await row.getByLabel(`Score ${score} of 100`).textContent(), new RegExp(`^${score}\\b`));
    const text = await row.innerText();
    assert.match(text, /Fits now|Fits later|Tricky/i, "a verdict (the pipeline read its BPM and key)");
    assert.match(text, /\d+ BPM · \d{1,2}[AB]/);
    assert.match(text, /Ana · just now · “It’s my birthday!”/);
    assert.equal(await row.locator("[data-mix-badge]").count(), 1, "the badge out of now playing");
    const wait = slot - 1;
    assert.match(text, wait === 0 ? /Best slot: up next/ : new RegExp(`Best slot: in ${wait} tracks?, after ${SET[slot - 1]}`));

    // Accept: it goes in at that slot; the queue empties.
    await row.getByRole("button", { name: "Accept Garage Gospel" }).click();
    await dj.page.getByText("Garage Gospel is in").waitFor();
    await dj.panel.getByText("No requests yet").waitFor();
    await dj.panel.getByRole("tab", { name: "Running order" }).click();
    const order = dj.panel.getByRole("list", { name: "Running order" }).getByRole("listitem");
    assert.equal(await order.count(), SET.length + 1);
    assert.match(await order.nth(slot).innerText(), /Garage Gospel/);
    if (wait === 0) assert.equal(await dj.page.getByTestId("up-next-title").textContent(), "Garage Gospel");

    // The log: request_accepted at that position, with the score and the guest.
    const accepted = await eventually(async () => (await readSession(dj.sessionId, dj.clientId)).events.find((e) => e.type === "request_accepted"), "request_accepted in the log");
    assert.equal(accepted.position, slot);
    assert.equal(accepted.track.name, "Garage Gospel");
    assert.equal(accepted.payload.score, score);
    assert.equal(accepted.payload.guest, "Ana");
    assert.match(accepted.payload.request_id, /^[0-9a-f-]{36}$/);
    await eventually(async () => (await pending(dj)).length === 0, "the request marked accepted on the server");

    // The guest's page (polled) says it's in the set.
    await mine.filter({ hasText: "Garage Gospel" }).getByText("In the set").waitFor();

    // It plays: marked played, even when the first try to save that fails (it's tried again).
    let refused = 0;
    await dj.page.route(/\/api\/perform\/sessions\/[^/]+\/requests\/[^/]+$/, async (route) => {
      const body = route.request().postData() ?? "";
      if (route.request().method() === "PATCH" && body.includes('"played"') && refused++ === 0) return route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
      await route.continue();
    });
    await dj.panel.getByRole("button", { name: "Close the panel" }).click();
    for (let i = 0; i < slot; i++) await dj.mode.getByRole("button", { name: "Next", exact: true }).click();
    await dj.page.waitForFunction((t) => document.querySelector("[data-testid=now-playing-title]")?.textContent === t, "Garage Gospel");
    await mine.filter({ hasText: "Garage Gospel" }).getByText("Played").waitFor({ timeout: 30_000 });
    assert.equal(refused >= 1, true);
    assert.deepEqual(dj.errors, []);
    assert.deepEqual(guest.errors, []);
  } finally {
    await guest.context.close();
    await dj.context.close();
  }
});

test("search: the previous query's tracks aren't tappable while a new search is on its way or after it failed", async () => {
  const dj = await djWithRequests("stale-search");
  const guest = await guestPhone(dj.path, "stale-search");
  try {
    const field = guest.page.getByTestId("guest-search");
    const results = guest.page.getByTestId("guest-results");
    await field.fill("garage gospel");
    await results.getByRole("button").filter({ hasText: "Garage Gospel" }).first().waitFor();
    // The next search is slow, then fails.
    let answer;
    const answered = new Promise((resolve) => (answer = resolve));
    await guest.page.route("**/api/spotify/search?q=amani*", async (route) => {
      await answered;
      await route.fulfill({ status: 500, body: "{}" });
    });
    await field.fill("amani sol");
    await guest.page.getByText("Searching…").waitFor();
    assert.equal(await results.count(), 0, "no stale results while the new search is on its way");
    answer();
    await guest.page.getByText("Search isn’t answering. Try again in a moment.").waitFor();
    assert.equal(await results.count(), 0, "no stale results after the new search failed");
    // Back to the first query: its remembered answer shows at once.
    await field.fill("garage gospel");
    await results.getByRole("button").filter({ hasText: "Garage Gospel" }).first().waitFor();
    assert.deepEqual(guest.errors, []);
  } finally {
    await guest.context.close();
    await dj.context.close();
  }
});

test("strong language is turned away on the page and nothing reaches the DJ; the same request without it goes through", async () => {
  const dj = await djWithRequests("profanity");
  const guest = await guestPhone(dj.path, "profanity");
  try {
    await pick(guest.page, "pager", "Pager");
    await send(guest.page, { name: "Ana", message: "play this sh1t" });
    const error = guest.page.getByTestId("guest-error");
    assert.equal(await error.textContent(), "Let's keep it friendly — try that without the strong language.");
    // A disguised word in the name is caught too.
    await send(guest.page, { name: "f.u.c.k", message: "" });
    await guest.page.getByTestId("guest-error").getByText(/strong language/).waitFor();
    assert.deepEqual(await pending(dj), []);
    await dj.panel.getByText("No requests yet").waitFor();

    // Clean: sent (and the rejected tries didn't use up the guest's limit).
    await send(guest.page, { name: "Ana", message: "One for the dancefloor" });
    await guest.page.getByTestId("guest-sent").getByText("Sent to the DJ").waitFor();
    await dj.panel.getByTestId("guest-request").filter({ hasText: "Pager" }).getByText(/Ana · .*One for the dancefloor/).waitFor();
    assert.equal((await pending(dj)).length, 1);
  } finally {
    await guest.context.close();
    await dj.context.close();
  }
});

test("rate limits: one request every 15 s per guest (page and API, with Retry-After), other guests unaffected", async () => {
  const dj = await djWithRequests("rate-limit");
  const guest = await guestPhone(dj.path, "rate-limit");
  try {
    await pick(guest.page, "pager", "Pager");
    await send(guest.page, { name: "Ana" });
    await guest.page.getByTestId("guest-sent").getByText("Sent to the DJ").waitFor();
    await guest.page.getByRole("button", { name: "Request another" }).click();
    await pick(guest.page, "say it twice", "Say It Twice");
    await send(guest.page);
    assert.match(await guest.page.getByTestId("guest-error").textContent(), /^Easy — the DJ has your requests\. Try again in (1[0-5]|[1-9]) s\.$/);

    // The same through the API: per guest (a device on this link), so another guest's request still goes in.
    const token = dj.path.split("/").at(-1);
    const track = (id, name) => ({ track: { id, name, artist: "Kayla Strand" } });
    const post = (device, body) => fetch(`${BASE_URL}/api/guest/${token}`, { method: "POST", headers: { "Content-Type": "application/json", "x-guest-device": device }, body: JSON.stringify(body) });
    const first = await post("e2e-device-aaaa-1111", track("nUmlf4It1aVJMoVXSmH7Ls", "Say It Twice"));
    assert.equal(first.status, 201);
    const again = await post("e2e-device-aaaa-1111", track("gmZnAE13KC6fpQybxcWzMM", "Overtime"));
    assert.equal(again.status, 429);
    const retry = Number(again.headers.get("retry-after"));
    assert.ok(retry >= 1 && retry <= 15, `Retry-After ${retry}`);
    const body = await again.json();
    assert.match(body.error, /^Easy — /);
    assert.ok(body.retry_after_ms > 0 && body.retry_after_ms <= 15_000);
    const other = await post("e2e-device-bbbb-2222", track("gmZnAE13KC6fpQybxcWzMM", "Overtime"));
    assert.equal(other.status, 201);

    assert.deepEqual((await pending(dj)).map((r) => r.track.name).sort(), ["Overtime", "Pager", "Say It Twice"]);
    await dj.panel.getByText("3 waiting · best fit first").waitFor();
    await dj.panel.getByRole("button", { name: "Close the panel" }).click();
    await dj.page.getByRole("button", { name: "Requests (3 waiting)" }).waitFor();
  } finally {
    await guest.context.close();
    await dj.context.close();
  }
});

test("crowd reactions: a guest's 🔥 and 🙌 taps show on the DJ's live meter and are logged as crowd_reaction at now playing", async () => {
  const dj = await djWithRequests("reactions");
  const guest = await guestPhone(dj.path, "reactions");
  try {
    await dj.panel.getByRole("button", { name: "Close the panel" }).click();
    const meter = dj.mode.getByTestId("reaction-meter");
    await meter.getByText("No taps on this track yet").waitFor();

    const fire = guest.page.getByRole("button", { name: "Fire" });
    // Off until the DJ's screen has told guests what's playing (the page polls).
    await guest.page.getByText("Tap as often as you feel it — the DJ sees it live.").waitFor();
    for (let i = 0; i < 3; i++) await fire.click();
    await guest.page.getByRole("button", { name: "Hands up" }).click();
    // One batch goes; the room's totals come back.
    await guest.page.getByText("4 taps in the room on this track").waitFor();
    assert.equal(await guest.page.getByTestId("room-fire").textContent(), "3");
    assert.equal(await guest.page.getByTestId("room-hands").textContent(), "1");

    // The DJ's meter (polled).
    await dj.mode.locator("[data-testid=reaction-meter][data-total='4']").waitFor();
    assert.equal(await meter.getByLabel("Fire: 3").count(), 1);
    assert.equal(await meter.getByLabel("Cold: 0").count(), 1);
    assert.equal(await meter.getByLabel("Hands up: 1").count(), 1);
    await meter.getByText("The room is on fire").waitFor();

    const { events } = await readSession(dj.sessionId, dj.clientId);
    const reactions = events.filter((e) => e.type === "crowd_reaction");
    assert.equal(reactions.length, 1);
    assert.equal(reactions[0].source, "crowd");
    assert.equal(reactions[0].position, 0);
    assert.equal(reactions[0].track.name, SET[0]);
    assert.deepEqual(reactions[0].payload.counts, { fire: 3, ice: 0, hands: 1 });

    // Next track: the meter starts again for it, and so do the guest's room totals.
    await dj.page.keyboard.press("Space");
    await dj.page.waitForFunction((t) => document.querySelector("[data-testid=now-playing-title]")?.textContent === t, SET[1]);
    await meter.getByText("No taps on this track yet").waitFor();
    // The guest's page polls; the new track's position (sent even with the name hidden) resets it.
    await guest.page.getByText("Tap as often as you feel it — the DJ sees it live.").waitFor();
    assert.equal((await guest.page.getByTestId("room-fire").textContent()).trim(), "");
    assert.deepEqual(dj.errors, []);
    assert.deepEqual(guest.errors, []);
  } finally {
    await guest.context.close();
    await dj.context.close();
  }
});
