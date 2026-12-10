#!/usr/bin/env node
/**
 * Full-cycle health walk of a running MixInKey server (normally mock mode).
 *
 *   node qa/capture.mjs --phase=phase-0 [--base-url=http://localhost:3000 | BASE_URL=…]
 *                       [--viewport=desktop|mobile|both] [--no-screenshots] [--strict]
 *
 * Walks today's pages (Compatibility empty → one track → two-track report),
 * then the DJ set cycle gigs → gig page → brief → research → pool →
 * reactions → taste → seed track → set → prep (library scan, export) → perform (Perform mode, guest
 * requests from a second page as the guest's phone, Chill mode) → review, then
 * Favorites, Recommendations and History. Cycle stages that don't
 * exist yet (route 404s or its landmark is missing) are skipped with a log line
 * naming the phase that adds them; that phase replaces the stage's `path`,
 * `landmark` and `run` below with the real ones.
 *
 * Fixed inputs come from `qa/harness.mjs` (frozen clock, reduced motion,
 * seeded Math.random). Each run walks as a new visitor per viewport (the demo
 * seed is the same for every visitor): a run leaves state behind (a share
 * link, its visitor id claimed by an account in Settings), so a second run
 * against the same server must not reuse its ids. Unlike `qa/pairs.mjs` the
 * app runs "live" here (mosaic crossfades on) — this is a health check, not
 * evidence.
 *
 * Outputs:
 *   qa/screenshots/<phase>/capture/<NN>-<step>-<viewport>.png   (gitignored, kept local)
 *   qa/console/<phase>.log   every console message, page error and failed request
 *                            (network or HTTP >= 400), grouped by step, with totals (committed)
 * Exit code: 1 if the script crashes or the server is unreachable; with --strict
 * also when any console error / page error was seen; otherwise 0.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import {
  CLOCK,
  ConsoleLog,
  REPO_ROOT,
  VIEWPORTS,
  clientIdFor,
  ensureDir,
  loadLargestSavedSet,
  openPage,
  parseArgs,
  pickTrack,
  relPath,
  settle,
  waitForCompatibility,
} from "./harness.mjs";
import { musicFolder } from "./prep-fixture.mjs";

const args = parseArgs();
const phase = args.phase ?? "phase-0";
const baseURL = (args["base-url"] ?? process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const viewports = args.viewport && args.viewport !== "both" ? [args.viewport] : ["desktop", "mobile"];
const screenshots = !args["no-screenshots"];

/**
 * Ordered walk. `path` is probed first (404 → skip); `landmark` must become
 * visible after navigation (else skip); `run` performs the step's actions.
 * Steps share one page per viewport, so later steps may rely on earlier ones.
 * Placeholder routes for unbuilt stages are guesses — the phase that builds a
 * stage sets the real path/landmark/run.
 */
const STEPS = [
  { id: "compat-empty", title: "Compatibility — empty state", path: "/", landmark: "Compatibility" },
  {
    id: "compat-one-track",
    title: "Compatibility — one track selected",
    run: (page) => pickTrack(page, "Track 1", "low tide", "Low Tide Signals"),
  },
  {
    id: "compat-results",
    title: "Compatibility — two-track report",
    fullPage: true,
    async run(page) {
      await pickTrack(page, "Track 2", "rubber floor", "Rubber Floor");
      await waitForCompatibility(page);
    },
  },
  { id: "gigs", title: "Dig — gig list", addedIn: "Phase 1 (Foundations)", path: "/gigs", landmark: "Gigs", fullPage: true },
  {
    id: "gig",
    title: "Dig — gig page with the cycle indicator",
    addedIn: "Phase 1 (Foundations)",
    fullPage: true,
    async run(page) {
      await page.getByRole("link", { name: /Blue Light Friday/ }).click();
      await page.getByRole("heading", { level: 1, name: "Blue Light Friday" }).waitFor();
    },
  },
  {
    id: "brief",
    title: "Dig — brief composer with the rooftop example",
    addedIn: "Phase 2 (Dig)",
    path: "/gigs/new",
    landmark: "New gig",
    fullPage: true,
    run: (page) => page.getByRole("form", { name: "Describe the night" }).getByRole("button", { name: "Rooftop day party" }).click(),
  },
  {
    id: "research",
    title: "Dig — research streaming into the pool",
    addedIn: "Phase 2 (Dig)",
    async run(page) {
      await page.getByRole("button", { name: "Build the 50" }).click();
      await page.waitForURL(/\/gigs\/[0-9a-f-]{36}$/);
      await page.getByText(/Your gig is safe; research keeps running on the server\.|Pool ready/).first().waitFor();
    },
  },
  {
    id: "pool",
    title: "Dig — finished pool of 50 and the bench",
    addedIn: "Phase 2 (Dig)",
    async run(page) {
      await page.getByRole("region", { name: "Research" }).getByText("Pool ready", { exact: true }).first().waitFor({ timeout: 120000 });
    },
  },
  {
    id: "reactions",
    title: "Dig — 🔥 and 🧊 with their toasts; the bench refills and the pool stays at 50",
    addedIn: "Phase 2 (Dig)",
    async run(page) {
      const rows = page.getByRole("list", { name: "Track pool" }).locator(":scope > li");
      await rows.nth(0).getByRole("button", { name: /^Fire:/ }).click();
      await page.getByRole("dialog").filter({ hasText: "Fire. Finding more like this for the bench." }).first().waitFor();
      await rows.nth(1).getByRole("button", { name: /^Ice:/ }).click();
      await page.getByRole("dialog").filter({ hasText: /^Iced\.|Removed\./ }).first().waitFor();
      await page.waitForFunction(() => document.querySelectorAll('[aria-label="Track pool"] > li[data-rfd-draggable-id]').length === 50);
    },
  },
  {
    id: "taste",
    title: "Dig — taste quiz, then the taste profile (what MixInKey knows about you)",
    addedIn: "Phase 2 (Dig)",
    path: "/taste",
    landmark: /^(Taste quiz|Taste profile)$/,
    fullPage: true,
    async run(page) {
      // The page is titled "Taste profile" while it loads, and a tap before hydration is lost
      // (seen on the phone run): let it settle before telling the quiz from the profile.
      await page.waitForLoadState("networkidle");
      if (await page.getByRole("heading", { level: 1, name: "Taste quiz" }).isVisible()) {
        for (let i = 1; i <= 10; i++) {
          await page.getByText(`Taste profile · ${i} / 10`).waitFor();
          await page.getByRole("button", { name: i % 2 ? /^This/ : /^Or that/ }).click();
        }
      }
      await page.getByRole("heading", { level: 1, name: "Taste profile" }).waitFor();
    },
  },
  {
    id: "seed",
    title: "Dig — seed one track and answer the vibe questions",
    addedIn: "Phase 2 (Dig)",
    path: "/gigs/new?from=track",
    landmark: "New gig",
    async run(page) {
      const flow = page.getByRole("region", { name: "Seed one track" });
      await flow.getByLabel("Search for 1 · Pick one track").fill("rubber floor");
      await flow.getByRole("option", { name: /Rubber Floor/ }).click();
      for (const answer of ["Club", "Peak time", "Mixed crowd", "Build it up", "A bit of both", "Mix of eras"]) {
        await flow.getByRole("button", { name: answer }).click();
      }
      await flow.getByText(/^Build a pool around "Rubber Floor"/).waitFor();
    },
  },
  {
    id: "plan-build",
    title: "Plan — build a set from the Blue Light Friday pool (Peak in the middle), open it in the Set Planner: pacing chips, gap filling, tracks that would fit",
    addedIn: "Phase 3 (Plan)",
    path: "/gigs",
    landmark: "Gigs",
    fullPage: true,
    async run(page) {
      await page.getByRole("link", { name: /Blue Light Friday/ }).click();
      const card = page.getByRole("region", { name: /Build a set/ });
      await card.getByRole("radio", { name: /Peak in the middle/ }).click();
      await card.getByRole("button", { name: "Build the set" }).click();
      await card.getByRole("button", { name: "Open in the Set Planner" }).click();
      await page.waitForURL(/\/setlist$/);
      await page.getByRole("region", { name: "Pacing" }).waitFor();
      await page.getByRole("list", { name: "Tracks that would fit your set" }).getByRole("listitem").first().waitFor();
    },
  },
  {
    id: "plan-rekordbox",
    title: "Plan — import a Rekordbox playlist into the working set",
    addedIn: "Phase 3 (Plan)",
    path: "/setlist",
    landmark: "Energy Arc",
    async run(page) {
      await page.getByRole("button", { name: "Import from Rekordbox" }).click();
      const dialog = page.getByRole("dialog", { name: "Import from Rekordbox" });
      const xml = `<DJ_PLAYLISTS Version="1.0.0"><COLLECTION Entries="2"><TRACK TrackID="1" Name="Umoya" Artist="Amani Sol" AverageBpm="122.00" Tonality="Am" TotalTime="421"/><TRACK TrackID="2" Name="Pager" Artist="Dex Carrow" AverageBpm="132.00" Tonality="Dm" TotalTime="312"/></COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT"><NODE Type="1" Name="Capture" KeyType="0"><TRACK Key="1"/><TRACK Key="2"/></NODE></NODE></PLAYLISTS></DJ_PLAYLISTS>`;
      await dialog.getByLabel("Rekordbox XML file").setInputFiles({ name: "rekordbox.xml", mimeType: "text/xml", buffer: Buffer.from(xml) });
      await dialog.getByRole("radio", { name: /Add to the set/ }).click();
      await dialog.getByRole("button", { name: /^Import 2 tracks$/ }).click();
      await dialog.getByText("Imported “Capture”").waitFor({ timeout: 30000 });
    },
  },
  {
    id: "set",
    title: "Plan — Set Planner with the largest saved set",
    addedIn: "Phase 3 (Plan)",
    path: "/setlist",
    landmark: "Energy Arc",
    fullPage: true,
    run: loadLargestSavedSet,
  },
  {
    id: "prep",
    title: "Prep — /prep → Blue Light Friday's checklist: scan a music folder (synthetic tagged files), export Rekordbox XML",
    addedIn: "Phase 4 (Prep)",
    path: "/prep",
    landmark: "Prep",
    fullPage: true,
    async run(page) {
      await page.getByRole("link", { name: /Blue Light Friday/ }).click();
      const prep = page.locator("#prep");
      await prep.locator('[aria-label="Prep checklist"][aria-busy=false]').waitFor();
      const music = musicFolder();
      try {
        await prep.locator("input[type=file][webkitdirectory]").setInputFiles(music.dir);
        await prep.locator("[data-library-summary]").waitFor();
      } finally {
        music.remove();
      }
      await prep.getByRole("button", { name: "Export", exact: true }).click();
      await Promise.all([page.waitForEvent("download"), page.getByRole("dialog").getByRole("button", { name: /^Rekordbox XML/ }).click()]);
      await page.keyboard.press("Escape");
      await prep.locator("[data-prep-item=exported][data-done=true]").waitFor();
    },
  },
  {
    id: "perform",
    title: "Perform — launcher with the working set and Live sync",
    addedIn: "Phase 1 (launcher; full-screen Perform mode in Phase 5)",
    path: "/perform?set=local",
    landmark: "Perform",
    fullPage: true,
    run: (page) => page.getByRole("button", { name: "Connect controller" }).waitFor(),
  },
  {
    id: "perform-mode",
    title: "Perform mode — full screen on the working set: start, next, the off-plan picks",
    addedIn: "Phase 5 (Perform mode)",
    path: "/perform?set=local",
    landmark: "Perform",
    async run(page) {
      await page.getByRole("button", { name: "Start Perform mode" }).click();
      const mode = page.getByRole("dialog", { name: /^Perform mode/ });
      await mode.getByRole("button", { name: "Start set" }).click();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("o");
      await page.getByRole("dialog", { name: /^Off-plan/ }).getByText(/Play next|Stay on the plan/).first().waitFor();
      await page.getByRole("button", { name: "Close off-plan" }).click();
    },
  },
  {
    id: "perform-requests",
    title: "Guest requests — Perform mode on Blue Light Friday opens requests, a guest's phone requests a track and taps 🔥, the DJ accepts it",
    addedIn: "Phase 5c (guest requests)",
    path: "/perform",
    landmark: "Perform",
    async run(page) {
      await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
      await page.getByRole("button", { name: "Start Perform mode" }).click();
      const mode = page.getByRole("dialog", { name: /^Perform mode/ });
      await mode.getByRole("button", { name: "Start set" }).click();
      await mode.locator("[data-testid=log-status][data-log=saved]").waitFor();
      await page.keyboard.press("r");
      await page.getByRole("button", { name: "Open requests" }).click();
      const url = new URL(await page.getByTestId("request-url").textContent());
      const guest = await page.context().newPage();
      log.attach(guest);
      await guest.setViewportSize(VIEWPORTS.mobile.viewport);
      await guest.goto(url.pathname);
      await guest.getByTestId("guest-search").fill("Quay Lights");
      await guest.getByTestId("guest-results").getByRole("button", { name: /Quay Lights/ }).first().click();
      await guest.getByRole("button", { name: "Send request" }).click();
      await guest.getByTestId("guest-sent").waitFor();
      await guest.getByRole("button", { name: "Fire", exact: true }).click();
      await page.getByRole("button", { name: "Accept Quay Lights" }).click();
      await guest.getByTestId("guest-mine").locator("[data-status=accepted]").waitFor();
      await guest.close();
    },
  },
  {
    id: "chill-mode",
    title: "Chill mode — Blue Light Friday's previews with the visualizer, the queue and rolling recommendations",
    addedIn: "Phase 5c (Chill mode)",
    path: "/perform",
    landmark: "Perform",
    async run(page) {
      await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
      await page.getByRole("button", { name: "Start Chill mode" }).click();
      const mode = page.getByRole("dialog", { name: /^Chill mode/ });
      await mode.locator("[data-testid=chill-now-playing]").waitFor();
      await mode.getByTestId("chill-fits").locator(":scope > li").first().waitFor({ timeout: 20000 });
    },
  },
  {
    id: "review",
    title: "Review — insight cards from every played set (the demo's past nights) and the played gigs",
    addedIn: "Phase 6a (Review)",
    path: "/review",
    landmark: "Review",
    fullPage: true,
    async run(page) {
      await page.getByRole("list", { name: "Insights" }).waitFor();
    },
  },
  {
    id: "gig-review",
    title: "Review — a past night's post-set review (Halloween Warehouse: timelines, key journey, curves, transitions, crowd, rating)",
    addedIn: "Phase 6a (Review)",
    path: "/review",
    landmark: "Review",
    fullPage: true,
    async run(page) {
      await page.getByTestId("played-gig").filter({ hasText: "Halloween Warehouse" }).click();
      await page.getByRole("heading", { name: "Planned vs played" }).waitFor();
    },
  },
  {
    id: "share-tracklist",
    title: "Review — Share the tracklist from a past night's review, then the public /t/<token> page a stranger sees",
    addedIn: "Phase 6b (Review)",
    path: "/review",
    landmark: "Review",
    fullPage: true,
    async run(page) {
      await page.getByTestId("played-gig").filter({ hasText: "Sunset Terrace" }).click();
      const panel = page.getByTestId("share-tracklist");
      await panel.getByRole("button", { name: "Share the tracklist" }).click();
      const url = await panel.getByTestId("share-tracklist-url").textContent();
      await page.goto(new URL(url).pathname);
      await page.getByTestId("tracklist-row").first().waitFor();
    },
  },
  {
    id: "graveyard",
    title: "Review — the track graveyard: never/always lists, iced / skipped / never-played plots, Bring back",
    addedIn: "Phase 6b (Review)",
    path: "/review/graveyard",
    landmark: "Track graveyard",
    fullPage: true,
    async run(page) {
      await page.locator("[data-plot]").first().waitFor();
      await page.getByRole("button", { name: /^Bring back/ }).first().click();
      await page.getByRole("menu").waitFor();
      await page.keyboard.press("Escape");
    },
  },
  {
    id: "settings",
    title: "Settings — Account (sign in by email link, claim this browser's data with preview + confirm), Spotify, Last.fm, Backup & restore",
    addedIn: "Phase 6b (Review); Account in Phase 7b",
    path: "/settings",
    landmark: "Settings",
    fullPage: true,
    async run(page) {
      const card = page.getByTestId("account-card");
      if (!(await card.waitFor({ timeout: 5000 }).then(() => true, () => false))) return log.note("no Account card (ACCOUNTS off)");
      const clientId = await page.evaluate(() => localStorage.getItem("dj-companion-client-id"));
      await card.getByLabel("Email").fill(`capture-${clientId.slice(0, 8)}@example.com`);
      await card.getByRole("button", { name: "Email me a sign-in link" }).click();
      await card.getByTestId("account-mock-link").click();
      const step = card.getByTestId(/^account-step-/);
      await step.waitFor();
      if ((await step.getAttribute("data-testid")) === "account-step-claim") {
        await step.getByRole("button", { name: "Claim this browser’s data" }).click();
        await step.getByTestId("account-confirm").getByRole("button", { name: "Yes, claim it" }).click();
        await card.getByTestId("account-linked").waitFor();
      }
    },
  },
  {
    id: "festival",
    title: "Tools — Festival Match: the example lineup → must-see / maybe / skip with reasons",
    addedIn: "Phase 7b (Integrations)",
    path: "/festival",
    landmark: "Festival Match",
    fullPage: true,
    async run(page) {
      await page.getByRole("button", { name: "Try an example" }).click();
      await page.getByRole("button", { name: "Match the lineup" }).click();
      await page.getByTestId("festival-results").waitFor({ timeout: 30000 });
    },
  },
  { id: "favorites", title: "Favorites", path: "/favorites", landmark: "Favorites", fullPage: true },
  { id: "recommendations", title: "Recommendations", path: "/recommendations", landmark: "Recommendations", fullPage: true },
  { id: "history", title: "History", path: "/history", landmark: "History", fullPage: true },
];

const shotDir = ensureDir(resolve(REPO_ROOT, "qa/screenshots", phase, "capture"));
const logPath = resolve(ensureDir(resolve(REPO_ROOT, "qa/console")), `${phase}.log`);
const run = Date.now().toString(36);
const clientIds = Object.fromEntries(viewports.map((viewport) => [viewport, clientIdFor(`capture:${run}:${viewport}`)]));
const log = new ConsoleLog([
  `# capture ${phase} — ${baseURL} — viewports: ${viewports.join(", ")}`,
  `# browser clock frozen at ${CLOCK}; client_id per viewport: ${viewports.map((v) => `${v}=${clientIds[v]}`).join(", ")}`,
]);
const tally = { ok: 0, failed: 0, skipped: 0 };
let crashed = false;

async function runStep(page, step, nn, viewport) {
  log.step(`[${viewport}] ${nn} ${step.id} — ${step.title}`);
  if (step.path) {
    const res = await page.request.get(step.path, { failOnStatusCode: false });
    if (res.status() === 404) {
      tally.skipped++;
      log.note(`skip: ${step.path} is 404 — not built yet${step.addedIn ? ` (arrives in ${step.addedIn})` : ""}`);
      return;
    }
    await page.goto(step.path);
    const found = await page
      .getByRole("heading", { name: step.landmark })
      .first()
      .waitFor({ timeout: 15000 })
      .then(() => true, () => false);
    if (!found) {
      tally.skipped++;
      log.note(`skip: ${step.path} has no "${step.landmark}" landmark${step.addedIn ? ` (arrives in ${step.addedIn})` : ""}`);
      return;
    }
  }
  try {
    await step.run?.(page);
    tally.ok++;
    log.note("step: ok");
  } catch (err) {
    tally.failed++;
    log.note(`step: FAILED — ${String(err?.message ?? err).split("\n")[0]}`);
    await page.keyboard.press("Escape"); // close any open search dropdown so the next step can act
  }
  await settle(page);
  if (screenshots) {
    const path = resolve(shotDir, `${nn}-${step.id}-${viewport}.png`);
    await page.screenshot({ path, animations: "disabled", fullPage: step.fullPage ?? false });
    log.note(`shot: ${relPath(path)}`);
  }
  await log.flush();
}

const browser = await chromium.launch();
try {
  const probe = await fetch(baseURL).catch((err) => err);
  if (probe instanceof Error) throw new Error(`Server at ${baseURL} is unreachable (${probe.message}). Start it first (see qa/run-capture.sh).`);
  for (const viewport of viewports) {
    const { context, page } = await openPage(browser, { baseURL, viewport, clientId: clientIds[viewport] });
    log.attach(page);
    for (const [index, step] of STEPS.entries()) {
      await runStep(page, step, String(index + 1).padStart(2, "0"), viewport);
    }
    await context.close();
  }
} catch (err) {
  crashed = true;
  log.step("crash");
  log.note(String(err?.stack ?? err));
  console.error(err);
} finally {
  await browser.close();
  await log.flush();
  writeFileSync(
    logPath,
    log.format([`steps: ${tally.ok} ok, ${tally.failed} failed, ${tally.skipped} skipped${crashed ? " — SCRIPT CRASHED" : ""}`])
  );
}

const { errors, pageErrors, failedRequests } = log.counts();
console.log(
  `[capture] ${tally.ok} ok, ${tally.failed} failed, ${tally.skipped} skipped; console errors ${errors}, page errors ${pageErrors}, failed requests ${failedRequests} → ${relPath(logPath)}`
);
process.exitCode = crashed || (args.strict && errors + pageErrors > 0) ? 1 : 0;
