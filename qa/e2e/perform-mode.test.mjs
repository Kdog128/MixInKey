/**
 * Full-screen Perform mode (Phase 5a), opened from the `/perform` launcher on
 * the demo gig "Blue Light Friday" (its linked set "UKG Peak Hour"): Next /
 * Back / Swap by buttons and keys, the live chips and the arc, the wake lock
 * (a fake `navigator.wakeLock`, re-taken when the tab is shown again), an
 * off-plan pick from the gig's pool and bench, the perform log read back
 * through the API, the "needs the database update" fallback (log kept in the
 * browser, uploaded later), resuming after a reload, a controller advancing
 * it (fake DDJ-400), and the phone layout. `pnpm test:e2e` starts the app in
 * mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { CLOCK, clientIdFor, openPage } from "../harness.mjs";
import { ddj400 } from "../../lib/midi/ddj-400.fixture.ts";
import { installFakeMidi, playMidi } from "./fake-midi.mjs";
import { installFakeWakeLock } from "./fake-wake-lock.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const T0 = new Date(CLOCK).getTime();
const RUN = Date.now();
const SET = ["Tension Wire", "Pirate Radio Sunday", "Rooftop in Peckham", "Overtime", "Wobble Theory", "Lights on Lower Marsh", "Sheffield Shuffle", "Speed Trap"];

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

async function open(key, { viewport = "desktop", midi = false } = {}) {
  // A fresh visitor per run: the perform log lives in the server's DB, which outlives a run against your own server.
  const clientId = clientIdFor(`e2e-perform-mode:${key}:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport, clientId });
  await installFakeWakeLock(context);
  if (midi) await installFakeMidi(context);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  return { context, page, clientId, errors };
}

/** The launcher on the demo gig, then Perform mode. */
async function startPerformMode(page) {
  await page.goto("/perform");
  await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
  await page.getByRole("button", { name: "Start Perform mode" }).click();
  const mode = page.getByRole("dialog", { name: "Perform mode: UKG Peak Hour" });
  await mode.waitFor();
  return mode;
}

const upNext = (page) => page.getByTestId("up-next-title");

async function expectTracks(page, now, next) {
  await page.waitForFunction(
    ([n, x]) => document.querySelector("[data-testid=now-playing-title]")?.textContent === n && document.querySelector("[data-testid=up-next-title]")?.textContent === x,
    [now, next]
  );
}

const at = (page, minutes) => page.clock.setFixedTime(new Date(T0 + minutes * 60_000));

async function sessionId(page) {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("mixinkey:perform-live:"));
    return key ? JSON.parse(localStorage.getItem(key)).sessionId : null;
  });
}

async function readSession(id, clientId) {
  const res = await fetch(`${BASE_URL}/api/perform/sessions/${id}`, { headers: { "x-client-id": clientId } });
  assert.equal(res.status, 200);
  return res.json();
}

const logSaved = (page) => page.locator("[data-testid=log-status][data-log=saved]").waitFor();

test("opens from /perform for the demo gig; Next, Back and Swap by buttons and keys; chips, arc and mix cue; wake lock", async () => {
  const { context, page, errors } = await open("transport");
  try {
    const mode = await startPerformMode(page);
    assert.match(page.url(), /\/perform\?gig=[0-9a-f-]{36}&mode=perform$/);
    await mode.getByText("Ready when you are").waitFor();
    assert.equal(await upNext(page).textContent(), "Tension Wire");
    await page.locator("[data-testid=wake-lock][data-wake=on]").waitFor();
    assert.ok((await page.evaluate(() => window.__wakeLock.requests)) >= 1);
    // The shortcuts are documented on screen.
    await mode.getByLabel("Keyboard shortcuts").getByText("Swap").waitFor();

    await page.keyboard.press("Space");
    await expectTracks(page, SET[0], SET[1]);
    await at(page, 6);
    await mode.getByRole("button", { name: "Next", exact: true }).click();
    await expectTracks(page, SET[1], SET[2]);
    await page.keyboard.press("ArrowLeft");
    await expectTracks(page, SET[0], SET[1]);
    await page.keyboard.press("ArrowRight");
    await expectTracks(page, SET[1], SET[2]);

    await page.keyboard.press("s");
    await expectTracks(page, SET[1], SET[3]);
    await mode.getByRole("button", { name: "Swap" }).click();
    await expectTracks(page, SET[1], SET[2]);

    // Space on a focused button is Next, never that button as well.
    await mode.getByRole("button", { name: "Swap" }).focus();
    await at(page, 12);
    await page.keyboard.press("Space");
    await expectTracks(page, SET[2], SET[3]);

    // Chips, arc, cue: quiet, glanceable, all there.
    await at(page, 14);
    const live = mode.getByRole("region", { name: "Live set intelligence" });
    await live.locator("[data-chip=peak-hour]").getByText(/Peak hour in .*rehearsal clock/).waitFor();
    await live.locator("[data-chip=set-peak]").waitFor();
    await live.locator("[data-chip=no-fatigue]").waitFor();
    await mode.getByTestId("you-are-here").waitFor();
    // The clock ticks once a second: 2 minutes into Rooftop in Peckham (4:52, a 32-bar blend at 129 BPM before its end).
    await page.waitForFunction(() => document.querySelector("[data-testid=mix-cue]")?.textContent?.startsWith("2:00"));
    assert.match(await mode.getByTestId("mix-cue").innerText(), /^2:00\s+Start the mix in\s+1:52\s+4:52\s+32-bar blend$/);
    // 14 minutes played of about 43 (the rest at planned lengths).
    const progress = Number(await mode.getByRole("progressbar", { name: "Set progress" }).getAttribute("aria-valuenow"));
    assert.ok(progress >= 30 && progress <= 36, `progress ${progress}`);
    await mode.getByText("Track 3 of 8").waitFor();
    await mode.getByText("Elapsed").waitFor();

    // The browser drops the lock when the tab hides; showing it again takes it back.
    const requests = await page.evaluate(() => window.__wakeLock.requests);
    await page.evaluate(() => window.__wakeLock.held.release());
    await page.locator("[data-testid=wake-lock][data-wake=off]").waitFor();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.locator("[data-testid=wake-lock][data-wake=on]").waitFor();
    assert.equal(await page.evaluate(() => window.__wakeLock.requests), requests + 1);

    // Escape is the browser's full-screen key: it never drops the DJ out of the set.
    await page.keyboard.press("Escape");
    assert.equal(await mode.isVisible(), true);

    // Exit keeps the set running; the launcher resumes it, and so does a reload.
    await mode.getByRole("button", { name: "Exit" }).click();
    await page.waitForURL(/\/perform\?gig=[0-9a-f-]{36}$/);
    await page.getByRole("button", { name: "Resume Perform mode" }).waitFor();
    await page.getByRole("region", { name: "Running order" }).locator('[aria-current="true"]').getByText(SET[2]).waitFor();
    await page.getByRole("button", { name: "Resume Perform mode" }).click();
    await page.reload();
    await page.getByRole("dialog", { name: "Perform mode: UKG Peak Hour" }).waitFor();
    await expectTracks(page, SET[2], SET[3]);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("Space presses a button reached with Tab; on a clicked one it stays Next, so it can't confirm End set", async () => {
  const { context, page, errors } = await open("space-on-buttons");
  try {
    const mode = await startPerformMode(page);
    await page.keyboard.press("Space");
    await expectTracks(page, SET[0], SET[1]);
    await page.keyboard.press("ArrowRight");
    await expectTracks(page, SET[1], SET[2]);

    // Keyboard users: Shift+Tab from Swap reaches Back, and Space presses it.
    await mode.getByRole("button", { name: "Swap" }).focus();
    await page.keyboard.press("Shift+Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Back");
    await page.keyboard.press("Space");
    await expectTracks(page, SET[0], SET[1]);

    // A clicked button keeps focus, but Space is still Next: after a click on End set it moves on and doesn't end the set.
    await mode.getByRole("button", { name: "End set" }).click();
    await mode.getByRole("button", { name: "Tap again to end" }).waitFor();
    await page.keyboard.press("Space");
    await expectTracks(page, SET[1], SET[2]);
    await mode.getByRole("button", { name: "End set" }).waitFor();
    assert.equal(await mode.getByRole("region", { name: "Set done" }).count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("off-plan: the best fit from the gig's pool and bench goes in as up next, and everything is logged and readable via the API", async () => {
  const { context, page, clientId, errors } = await open("off-plan");
  try {
    const mode = await startPerformMode(page);
    await page.keyboard.press("Space");
    await at(page, 6);
    await page.keyboard.press("ArrowRight");
    await expectTracks(page, SET[1], SET[2]);

    await at(page, 9);
    await page.keyboard.press("o");
    const dialog = page.getByRole("dialog", { name: "Off-plan: best for right now" });
    await dialog.getByText(`After ${SET[1]}`).waitFor();
    const picks = dialog.getByRole("list", { name: "Off-plan picks" }).getByRole("listitem");
    await picks.first().waitFor();
    const first = picks.first();
    const title = (await first.locator("p").first().innerText()).trim();
    assert.match(await first.innerText(), /pool|bench|recs engine/i);
    // Keys inside the dialog are the dialog's: S here doesn't swap the set (checked below: SET[2] still follows the pick).
    await page.keyboard.press("s");
    await first.getByRole("button", { name: "Play next" }).click();
    await dialog.waitFor({ state: "hidden" });
    await expectTracks(page, SET[1], title);
    await mode.getByText(/Off-plan · (Pool|Bench|Recs engine)/).waitFor();
    await page.getByText(`${title} is up next`).waitFor();

    await at(page, 12);
    await page.keyboard.press("Space");
    await expectTracks(page, title, SET[2]);

    // Skip the planned up next; then end the set (two taps).
    await mode.getByRole("button", { name: "Skip it" }).click();
    await expectTracks(page, title, SET[3]);
    await mode.getByRole("button", { name: "End set" }).click();
    await mode.getByRole("button", { name: "Tap again to end" }).click();
    await mode.getByRole("region", { name: "Set done" }).getByText(/3 tracks played · 1 off-plan · 1 skipped/).waitFor();
    await logSaved(page);

    const id = await page.evaluate(() => JSON.parse(localStorage.getItem("mixinkey:perform-outbox") ?? "{}"));
    assert.deepEqual(id, {}, "the outbox is empty once saved");
    const { sessions } = await (await fetch(`${BASE_URL}/api/perform/sessions`, { headers: { "x-client-id": clientId } })).json();
    // The demo seed's past nights have ended sessions too; this test's is the only one played from a saved set.
    const ours = sessions.filter((s) => s.setlist_id);
    assert.equal(ours.length, 1);
    const { session, events } = await readSession(ours[0].id, clientId);
    assert.equal(session.status, "ended");
    assert.equal(session.plan.length, 8);
    assert.ok(session.gig_id && session.setlist_id);
    assert.deepEqual(
      events.map((e) => [e.type, e.position, e.track?.name ?? null]),
      [
        ["session_started", null, null],
        ["track_started", 0, SET[0]],
        ["track_started", 1, SET[1]],
        ["off_plan", 2, title],
        ["track_started", 2, title],
        ["skipped", 3, SET[2]],
        ["session_ended", null, null],
      ]
    );
    assert.equal(events[2].at, new Date(T0 + 6 * 60_000).toISOString());
    assert.match(events[3].payload.off_plan, /^(pool|bench|recs)$/);
    assert.deepEqual(events.at(-1).payload, { played: 3, skipped: 1, off_plan: 1, requests: 0, unplayed: 5 });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("needs the database update: the log is kept in this browser and goes up once the database can take it", async () => {
  const { context, page, clientId } = await open("needs-migration");
  try {
    await page.route("**/api/perform/**", (route) =>
      route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "The perform log needs a database update", code: "needs_migration" }) })
    );
    await startPerformMode(page);
    await page.keyboard.press("Space");
    await at(page, 6);
    await page.keyboard.press("Space");
    await page.locator("[data-testid=log-status][data-log=local]").waitFor();
    await page.getByText("Log kept in this browser").waitFor();
    await expectTracks(page, SET[1], SET[2]);
    const queued = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("mixinkey:perform-outbox")))[0]);
    assert.ok(queued.create);
    assert.deepEqual(queued.events.map((e) => e.type), ["session_started", "track_started", "track_started"]);

    // The database update lands: the next visit uploads what was kept.
    await page.unroute("**/api/perform/**");
    await page.reload();
    await logSaved(page);
    const { events } = await readSession(await sessionId(page), clientId);
    assert.deepEqual(events.map((e) => e.type), ["session_started", "track_started", "track_started"]);
  } finally {
    await context.close();
  }
});

test("a connected controller advances Perform mode, and its deck events are logged", async () => {
  const { context, page, clientId } = await open("controller", { midi: true });
  try {
    const mode = await startPerformMode(page);
    await mode.getByRole("button", { name: "Controller" }).first().click();
    const panel = page.getByRole("dialog", { name: "The set" });
    await panel.getByRole("button", { name: "Connect controller" }).click();
    await panel.getByText("DDJ-400 mapping").waitFor();
    await panel.getByRole("button", { name: "Close the panel" }).click();

    await playMidi(page, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]);
    await playMidi(page, [...ddj400.load(1), ...ddj400.load(2), ...ddj400.play(1)]);
    await expectTracks(page, SET[0], SET[1]);
    await mode.getByRole("region", { name: "Decks" }).getByText("Deck 1").waitFor();
    await mode.getByText("DDJ-400", { exact: true }).waitFor();

    // Blend into deck 2: the controller moves now playing on.
    await at(page, 5);
    await playMidi(page, [...ddj400.play(2), ...ddj400.fader(2, 127)]);
    await at(page, 6);
    await playMidi(page, [...ddj400.fader(1, 0)]);
    await expectTracks(page, SET[1], SET[2]);
    // Our Next keeps the controller in step (it would load the track after this on the next LOAD).
    await page.keyboard.press("Space");
    await expectTracks(page, SET[2], SET[3]);

    await logSaved(page);
    const { events } = await readSession(await sessionId(page), clientId);
    const started = events.filter((e) => e.type === "track_started");
    assert.deepEqual(started.map((e) => [e.position, e.source]), [
      [0, "controller"],
      [1, "controller"],
      [2, "manual"],
    ]);
    assert.ok(started[0].deck === 1 && started[0].confidence > 0);
    const deckEvents = events.filter((e) => e.source === "controller" && e.type !== "track_started").map((e) => e.type);
    assert.ok(deckEvents.includes("deck_started") && deckEvents.includes("transition_started"), deckEvents.join(","));
  } finally {
    await context.close();
  }
});

test("after a Swap, the track already loaded on a deck is the one that plays when that deck goes live", async () => {
  const { context, page, clientId } = await open("controller-swap", { midi: true });
  try {
    const mode = await startPerformMode(page);
    await mode.getByRole("button", { name: "Controller" }).first().click();
    const panel = page.getByRole("dialog", { name: "The set" });
    await panel.getByRole("button", { name: "Connect controller" }).click();
    await panel.getByText("DDJ-400 mapping").waitFor();
    await panel.getByRole("button", { name: "Close the panel" }).click();

    await playMidi(page, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]);
    await playMidi(page, [...ddj400.load(1), ...ddj400.load(2), ...ddj400.play(1)]);
    await expectTracks(page, SET[0], SET[1]);
    // Swap brings track 3 up next; track 2 is still the one on deck 2.
    await page.keyboard.press("s");
    await expectTracks(page, SET[0], SET[2]);

    await playMidi(page, [...ddj400.play(2), ...ddj400.fader(2, 127)]);
    await playMidi(page, ddj400.fader(1, 0));
    await page.waitForFunction((t) => document.querySelector("[data-testid=now-playing-title]")?.textContent === t, SET[1]);
    await logSaved(page);
    const { events } = await readSession(await sessionId(page), clientId);
    assert.deepEqual(events.filter((e) => e.type === "track_started").map((e) => e.track?.name), [SET[0], SET[1]]);
  } finally {
    await context.close();
  }
});

test("Perform it again starts the controller from track 1 too", async () => {
  const { context, page, clientId } = await open("controller-restart", { midi: true });
  try {
    const mode = await startPerformMode(page);
    await mode.getByRole("button", { name: "Controller" }).first().click();
    const panel = page.getByRole("dialog", { name: "The set" });
    await panel.getByRole("button", { name: "Connect controller" }).click();
    await panel.getByText("DDJ-400 mapping").waitFor();
    await panel.getByRole("button", { name: "Close the panel" }).click();

    // Blend from deck 1 to deck 2, stop deck 1, then end the set and start it again.
    await playMidi(page, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]);
    await playMidi(page, [...ddj400.load(1), ...ddj400.load(2), ...ddj400.play(1)]);
    await playMidi(page, [...ddj400.play(2), ...ddj400.fader(2, 127)]);
    await playMidi(page, [...ddj400.fader(1, 0), ...ddj400.play(1)]);
    await expectTracks(page, SET[1], SET[2]);
    const first = await sessionId(page);
    await mode.getByRole("button", { name: "End set" }).click();
    await mode.getByRole("button", { name: "Tap again to end" }).click();
    await mode.getByRole("button", { name: "Perform it again" }).click();
    await mode.getByRole("region", { name: "Set done" }).waitFor({ state: "detached" });

    // The next LOAD is track 1 again, not the one after the old set's deck 2 (which skipped the first two tracks).
    await playMidi(page, [...ddj400.load(1), ...ddj400.fader(1, 127), ...ddj400.play(1)]);
    await playMidi(page, ddj400.fader(2, 0));
    await expectTracks(page, SET[0], SET[1]);
    await logSaved(page);
    const id = await sessionId(page);
    assert.ok(id && id !== first, "a new session");
    const { events } = await readSession(id, clientId);
    assert.deepEqual(events.filter((e) => e.type === "skipped" || e.type === "track_started").map((e) => [e.type, e.position]), [["track_started", 0]]);
  } finally {
    await context.close();
  }
});

test("phone: Perform mode fits the screen and the transport stays in reach", async () => {
  const { context, page } = await open("phone", { viewport: "mobile" });
  try {
    const mode = await startPerformMode(page);
    await mode.getByRole("button", { name: "Start set" }).tap();
    await expectTracks(page, SET[0], SET[1]);
    const next = mode.getByRole("button", { name: "Next", exact: true });
    const box = await next.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, JSON.stringify(box));
    const overflow = await mode.evaluate((el) => el.scrollWidth - el.clientWidth);
    assert.equal(overflow, 0);
    await next.tap();
    await expectTracks(page, SET[1], SET[2]);
    await mode.getByRole("button", { name: "Back" }).tap();
    await expectTracks(page, SET[0], SET[1]);
  } finally {
    await context.close();
  }
});
