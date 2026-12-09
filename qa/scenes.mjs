/**
 * Before/after scenes per phase, for `qa/pairs.mjs` (CONVENTIONS.md
 * "Screenshot policy": one labeled pair per visible change, same scene,
 * camera and time of day; no look-alikes; invisible changes get numbers).
 *
 * Each phase entry has the half labels and a list of scenes:
 *   { id, title (what changed), viewport: "desktop" | "mobile",
 *     steps: async (page, h) => void, fullPage?: boolean,
 *     keepScroll?: boolean (shoot where the steps scrolled to),
 *     live?: boolean (shoot right after the steps, without waiting for the
 *       page to settle — for states that move on, like research streaming) }
 * `steps` runs identically against the base and head servers; a throwing step
 * is logged and the shot is still taken at whatever state the page reached
 * (e.g. search erroring on keyless `main`). `h` is the harness module.
 *
 * Phase 0 has no separate artwork-mosaic scene: its "before" would repeat
 * scene 1's (keyless empty Compatibility page) and scene 1's "after" already
 * shows the covers — the no-look-alikes rule.
 *
 * To add a phase: add `"phase-N": { labels, scenes }` covering only the
 * screens that phase changed. Scenes may also `clip(page)` the shot and
 * stack `rows` ([{ label, steps }]) in one composite (see `qa/pairs.mjs`).
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ddj400 } from "../lib/midi/ddj-400.fixture.ts";
import { installFakeMidi, playMidi } from "./e2e/fake-midi.mjs";
import { installFakeWakeLock } from "./e2e/fake-wake-lock.mjs";
import { CLOCK } from "./harness.mjs";
import { seedPlannerSet } from "./planner-sets.mjs";
import { PREP_SET, linkPrepSet, musicFolder, taggedMp3 } from "./prep-fixture.mjs";

const PHASE_0 = {
  labels: {
    before: "Before — main, no API keys",
    after: "After — this branch, MOCK_APIS=1",
  },
  scenes: [
    {
      id: "compatibility-results",
      title: "Compatibility works with no API keys: search finds tracks, the two-track report renders (score + Camelot wheel) and the artwork mosaic fills with mock covers",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/");
        await h.settle(page);
        await h.pickTrack(page, "Track 1", "low tide", "Low Tide Signals");
        await h.pickTrack(page, "Track 2", "rubber floor", "Rubber Floor");
        await h.waitForCompatibility(page);
      },
    },
    {
      id: "history-seeded",
      title: "History shows the visitor's seeded comparison history (mock in-memory DB)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/history");
      },
    },
    {
      id: "set-planner-saved-set",
      title: "Set Planner loads a seeded saved set (UKG Peak Hour: 8 tracks, 48 min) and draws its Energy Arc",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await h.loadLargestSavedSet(page);
      },
    },
  ],
};

/**
 * Phase 1: both sides run in mock mode (`run-capture.sh --base-mock`) so the
 * only difference is the phase's own change. Brand-new routes (/gigs,
 * /gigs/[id], /perform) show main's 404 as their "before"; it looks empty
 * because Next's default 404 draws black text on the app's dark background
 * (fixed by Phase 1's app/not-found.tsx, the last scene).
 */
const PHASE_1 = {
  labels: {
    before: "Before — main (mock mode)",
    after: "After — Phase 1 (mock mode)",
  },
  scenes: [
    {
      id: "sidebar",
      title: "Sidebar organised around the cycle: Dig, Plan, Perform, then the tools (shown expanded on hover)",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await page.locator("aside.app-sidebar").hover();
        await page.waitForTimeout(600);
      },
    },
    {
      id: "phone-nav",
      title: "Phone bar: Dig · Plan · Perform · Mix, with Favorites, Recommendations and History in a Tools sheet",
      viewport: "mobile",
      async steps(page, h) {
        await page.goto("/favorites");
        await h.settle(page);
        await page.getByRole("button", { name: "Tools", exact: true }).click({ timeout: 3000 });
      },
    },
    {
      id: "set-planner-perform",
      title: "Set Planner: the Live sync panel moves to /perform; a 'Perform this set →' button opens it there",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await h.loadLargestSavedSet(page);
        await page.getByRole("button", { name: "Live sync" }).click({ timeout: 3000 });
      },
    },
    {
      id: "perform-launcher",
      title: "New /perform launcher: pick a set or gig, connect a controller, Live sync follows the set (before: 404 on main)",
      viewport: "desktop",
      fullPage: true,
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await h.loadLargestSavedSet(page);
        await page.goto("/perform?set=local&name=UKG+Peak+Hour");
        await page.getByRole("button", { name: "Connect controller" }).waitFor({ timeout: 5000 });
      },
    },
    {
      id: "gig-list",
      title: "New gig list (Dig): upcoming gigs with their set and a cycle indicator each (before: 404 on main)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/gigs");
        await page.getByRole("link", { name: /Blue Light Friday/ }).waitFor({ timeout: 5000 });
      },
    },
    {
      id: "gig-page",
      title: "New gig page: the cycle indicator (Dig done, Plan current), its linked set and details (before: 404 on main)",
      viewport: "mobile",
      async steps(page) {
        await page.goto("/gigs");
        await page.getByRole("link", { name: /Blue Light Friday/ }).click({ timeout: 5000 });
        await page.getByRole("heading", { level: 1, name: "Blue Light Friday" }).waitFor();
      },
    },
    {
      id: "not-found",
      title: "404 page in the app's style with links into the cycle (before: Next's default 404, black text on the dark background)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/no-such-page");
      },
    },
  ],
};


/**
 * Phase 2 (Dig UI): both sides in mock mode; the base is the Phase 1 branch
 * (`run-capture.sh --base-ref=origin/murmur/phase-1-foundations`). New
 * screens show what the same route did on Phase 1 as their "before":
 * `/gigs/new` was an unknown gig id ("Gig not found"), `/taste` was the 404,
 * and the gig page had no Dig section. Waits that only the head can pass use
 * short timeouts, so the base's failing step costs seconds, not the default.
 * One viewport per scene; the phone scenes are the ones whose layout differs.
 */
const QUICK = { timeout: 8000 };
const poolRows = (page) => page.getByRole("list", { name: "Track pool" }).locator(":scope > li");

async function scrollTo(page, locator, offset = 96) {
  const top = await locator.evaluate((el, off) => el.getBoundingClientRect().top + window.scrollY - off, offset);
  await page.evaluate((y) => window.scrollTo(0, y), top);
}

async function openGig(page, name) {
  await page.goto("/gigs");
  await page.getByRole("link", { name }).click(QUICK);
  await page.getByRole("heading", { level: 1, name }).waitFor(QUICK);
}

/** Teaches the visitor a few signals and completes the quiz through the API (both sides; Phase 1 answers 404). */
async function seedTaste(page) {
  await page.goto("/gigs");
  const clientId = await page.evaluate(() => localStorage.getItem("dj-companion-client-id"));
  const headers = { "x-client-id": clientId };
  const { gigs = [] } = await (await page.request.get("/api/gigs", { headers })).json();
  const gig = gigs.find((g) => g.name === "Blue Light Friday");
  const { dig } = gig ? await (await page.request.get(`/api/gigs/${gig.id}`, { headers })).json() : {};
  const react = (track, reaction) => page.request.post(`/api/gigs/${gig.id}/pool/${track.id}/react`, { headers, data: { reaction } });
  if (dig?.pool?.length) {
    await react(dig.pool[4], "fire");
    await react(dig.pool[9], "fire");
    await react(dig.pool[6], "ice");
  }
  const answers = { q1: "b", q2: "b", q3: "a", q4: "b", q5: "a", q6: "a", q7: "b", q8: "a", q9: "b", q10: "a" };
  await page.request.put("/api/taste", { headers, data: { answers } });
}

const PHASE_2 = {
  labels: {
    before: "Before — Phase 1 (mock mode)",
    after: "After — Phase 2 (mock mode)",
  },
  scenes: [
    {
      id: "brief",
      title: "New brief composer at /gigs/new: the brief, examples, name/date/venue, tracks I already want, the popularity slider and Krate's optional settings (before: an unknown gig on Phase 1)",
      viewport: "desktop",
      fullPage: true,
      async steps(page) {
        await page.goto("/gigs/new");
        const form = page.getByRole("form", { name: "Describe the night" });
        await form.getByRole("button", { name: "Rooftop day party" }).click(QUICK);
        await form.getByLabel("Search for Tracks I already want").fill("low tide");
        await form.getByRole("option", { name: /Low Tide Signals/ }).click(QUICK);
        await form.getByLabel("Date (optional)").fill("2027-06-12");
      },
    },
    {
      id: "seed-vibe",
      title: "Second way in: seed one track, then six vibe questions as big emoji buttons (before: an unknown gig on Phase 1)",
      viewport: "mobile",
      async steps(page) {
        await page.goto("/gigs/new?from=track");
        const flow = page.getByRole("region", { name: "Seed one track" });
        await flow.getByLabel("Search for 1 · Pick one track").fill("rubber floor", QUICK);
        await flow.getByRole("option", { name: /Rubber Floor/ }).click(QUICK);
        await flow.getByRole("button", { name: "Club" }).click(QUICK);
        await flow.getByRole("button", { name: "Peak time" }).click(QUICK);
        await flow.getByText("Who's on the floor?").waitFor(QUICK);
        await scrollTo(page, flow, 72);
      },
      keepScroll: true,
    },
    {
      id: "research-streaming",
      title: "Research streams in live: stage, counters and progress, 'Your gig is safe…', the research log, verified tracks with skeletons under them (before: the Phase 1 gig page)",
      viewport: "desktop",
      live: true,
      keepScroll: true,
      async steps(page) {
        await openGig(page, "Rooftop Day Party");
        await page.getByRole("button", { name: "Build the 50" }).click(QUICK);
        await page.getByText(/candidates checked/).waitFor(QUICK);
        await page.waitForFunction(() => document.querySelectorAll('[aria-label="Track pool"] > li[data-rfd-draggable-id]').length >= 18, null, { timeout: 30000 });
        const research = page.getByRole("region", { name: "Research" });
        await research.getByRole("button", { name: "Research log" }).click();
        await scrollTo(page, research, 24);
      },
    },
    {
      id: "pool",
      title: "The finished pool of 50 and the bench: confidence, energy/danceability, Camelot, 🔥 👍 👎 🧊, lock, + Pool (before: the Phase 1 gig page)",
      viewport: "desktop",
      keepScroll: true,
      async steps(page) {
        await openGig(page, "Blue Light Friday");
        await scrollTo(page, page.getByRole("region", { name: "Research" }), 24);
      },
    },
    {
      id: "phone-reaction",
      title: "Phone, one thumb: 🧊 on a track → Krate's toast, the replacement from the bench highlighted, the pool still 50; reactions in a bottom bar, Bench pill (before: the Phase 1 gig page)",
      viewport: "mobile",
      keepScroll: true,
      live: true,
      async steps(page) {
        await openGig(page, "Blue Light Friday");
        await poolRows(page).first().waitFor(QUICK);
        await scrollTo(page, poolRows(page).nth(1), 150);
        await poolRows(page).nth(1).getByRole("button", { name: /^Ice:/ }).click(QUICK);
        await page.getByRole("dialog").filter({ hasText: "Iced. Replaced and steering away from that lane." }).first().waitFor(QUICK);
        await page.waitForTimeout(300);
      },
    },
    {
      id: "transitions",
      title: "Sorted around the Camelot wheel with Transitions on: multi-factor mix badges between tracks, and the shared 30-second preview player (before: the Phase 1 gig page)",
      viewport: "desktop",
      keepScroll: true,
      async steps(page) {
        await openGig(page, "Blue Light Friday");
        await page.getByRole("button", { name: /^Sort/ }).click(QUICK);
        await page.getByRole("menuitemradio", { name: "Around the Camelot wheel" }).click(QUICK);
        await page.getByRole("button", { name: /Sort · Around the Camelot wheel/ }).waitFor(QUICK);
        await poolRows(page).nth(0).getByRole("button", { name: "Play 30-second preview" }).click(QUICK);
        await page.getByRole("region", { name: "Preview player" }).getByText(/^30s preview/).waitFor(QUICK);
        await scrollTo(page, page.getByRole("list", { name: "Track pool" }), 120);
      },
    },
    {
      id: "taste-quiz",
      title: "New taste quiz at /taste: Krate's ten questions, one per step, This / Or that (before: the 404 on Phase 1)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/taste");
        await page.getByRole("button", { name: /Groovy tech house/ }).click(QUICK);
        await page.getByRole("button", { name: /90s \/ 2000s house/ }).click(QUICK);
        await page.getByText("Taste profile · 3 / 10").waitFor(QUICK);
        await page.mouse.move(1430, 890);
      },
    },
    {
      id: "taste-profile",
      title: "What MixInKey knows about you (phone): signals learned from 🔥/🧊 with Reset, under the quiz answers with Retake (before: the 404 on Phase 1)",
      viewport: "mobile",
      keepScroll: true,
      async steps(page) {
        await seedTaste(page);
        await page.goto("/taste");
        await page.getByRole("heading", { level: 1, name: "What MixInKey knows about you" }).waitFor(QUICK);
        await scrollTo(page, page.getByRole("region", { name: "Learned from reactions" }), 230);
      },
    },
    {
      id: "gig-list",
      title: "Gig list: 'Dig a new gig' with both ways in replaces the name + date form; each gig shows its pool size",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/gigs");
        await page.getByRole("link", { name: /Blue Light Friday/ }).waitFor(QUICK);
      },
    },
    {
      id: "search-popularity",
      title: "Track search results get the popularity slider (underground ←→ mainstream)",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/");
        await h.settle(page);
        const input = page.getByLabel("Search for Track 1");
        await input.click();
        await input.fill("house");
        await page.getByRole("listbox").getByRole("option").first().waitFor(QUICK);
        const slider = page.getByRole("slider", { name: /Popularity/ });
        await slider.focus(QUICK);
        for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
        await page.getByText(/hidden by popularity/).waitFor(QUICK);
      },
    },
    {
      id: "recs-popularity",
      title: "Recommendations get the popularity slider: every group filtered to the chosen lean",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/recommendations");
        await page.getByText("Based on your favorites").waitFor({ timeout: 20000 });
        const slider = page.getByRole("slider", { name: /Popularity/ });
        await slider.focus(QUICK);
        for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(300);
      },
    },
  ],
};

/**
 * Phase 3a: both sides in mock mode; base = Phase 2's head. Planner sets are
 * the named mock-catalog sets from `qa/planner-sets.mjs`, loaded through each
 * side's own search + features APIs. The arc scenes clip to the Energy Arc
 * card so the change under test fills the frame; the axis and the clipping
 * fixes stack the 4 / 6 / 8 / 20-track rows that differ. The Set Planner
 * column is wider after (lg:max-w-5xl), so after-clips are wider.
 */
const arcSection = (page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Energy Arc", exact: true }) }).first();
const arcScroller = (page) => page.locator(".energy-arc-scroll").first();

async function plannerWith(page, set, h) {
  await seedPlannerSet(page, set);
  await arcScroller(page).waitFor(QUICK);
  await h.settle(page);
  await scrollTo(page, arcSection(page), 12);
}

async function boxOf(locator, { pad = 0, width, height, dx = 0 } = {}) {
  const b = await locator.boundingBox();
  return { x: Math.max(0, b.x - pad + dx), y: Math.max(0, b.y - pad), width: width ?? b.width + 2 * pad, height: height ?? b.height + 2 * pad };
}

/** The arc card's left part: the BPM axis and the first covers. */
const axisClip = (page) => boxOf(arcSection(page), { width: 520 });
/** The arc card's right edge, where the last cover used to fall off. */
async function edgeClip(page) {
  const b = await arcSection(page).boundingBox();
  return { x: b.x + b.width - 520, y: b.y, width: 520, height: b.height };
}

/** Phase 3b: the demo gig's pool, a working set linked to it, and an auto-built set per arc shape. */
async function demoGig(page) {
  const clientId = await page.evaluate(() => localStorage.getItem("dj-companion-client-id"));
  const headers = { "x-client-id": clientId };
  const { gigs = [] } = await (await page.request.get("/api/gigs", { headers })).json();
  const gig = gigs.find((g) => g.name === "Blue Light Friday");
  const { dig } = await (await page.request.get(`/api/gigs/${gig.id}`, { headers })).json();
  return { gig, pool: dig?.pool ?? [] };
}

const setRow = (t, i) => ({ spotify_id: t.spotify_id, position: i + 1, name: t.title, artist: t.artist, album: t.album ?? "", image: t.artwork_url, bpm: t.bpm, original_bpm: t.bpm, musical_key: t.musical_key, camelot_label: t.camelot, duration_ms: t.duration_ms ?? 0 });

/** The planner with `pick(pool)` as the working set, linked to Blue Light Friday (both sides; the base ignores the link). */
async function linkedPlanner(page, h, pick) {
  await page.goto("/gigs");
  const { gig, pool } = await demoGig(page);
  const rows = pick(pool).map(setRow);
  await page.evaluate(({ rows, gig }) => {
    localStorage.setItem("dj-companion-setlist", JSON.stringify(rows));
    localStorage.setItem("dj-companion-setlist-gig", JSON.stringify({ id: gig.id, name: gig.name }));
  }, { rows, gig });
  await page.goto("/setlist");
  await page.locator("[data-rfd-draggable-id]").first().waitFor(QUICK);
  await h.settle(page);
}

async function scrollPastStage(page) {
  const bottom = await page.getByRole("region", { name: "Stage" }).evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
  await page.evaluate((y) => window.scrollTo(0, y), bottom - 24);
}

/** The bottom of the Track List card at the top of the screen (what comes after the list). */
async function scrollBelowTrackList(page) {
  const list = page.locator("section").filter({ has: page.getByRole("heading", { name: "Track List", exact: true }) }).first();
  const bottom = await list.evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
  await page.evaluate((y) => window.scrollTo(0, y), bottom - 180);
  await page.waitForTimeout(400);
}

const ARC_SHAPE_ROWS = [
  ["🌅 Slow burn", /Slow burn/],
  ["🔥 Bangers from minute one", /Bangers from minute one/],
  ["⛰️ Peak in the middle", /Peak in the middle/],
  ["🎡 Around the Camelot wheel (keys under the track numbers walk clockwise)", /Around the Camelot wheel/],
  ["✏️ Custom: a V drawn high-low-high", /Custom/, true],
];

/**
 * Head: build 8 tracks with `shape` on the gig page, open them in the planner
 * and maximize the arc in the colour language. Base (no Plan step): the
 * planner linked to the gig, as it opens.
 */
async function builtSetArc(page, h, shape, vee) {
  await page.addInitScript(() => localStorage.setItem("mixinkey:arc-line", "phases"));
  await openGig(page, "Blue Light Friday");
  const card = page.getByRole("region", { name: /Build a set/ });
  if (!(await card.count())) {
    const { gig } = await demoGig(page);
    await page.goto(`/setlist?gig=${gig.id}`);
    await h.settle(page);
    await scrollTo(page, arcSection(page), 12);
    return;
  }
  await card.getByRole("radio", { name: "tracks" }).click(QUICK);
  await card.getByRole("spinbutton").fill("8");
  await card.getByRole("radio", { name: shape }).click(QUICK);
  if (vee) {
    const points = card.getByRole("slider", { name: /Energy at point/ });
    for (const [i, key, n] of [[0, "PageUp", 4], [2, "PageDown", 5], [4, "PageUp", 3]]) {
      await points.nth(i).focus();
      for (let k = 0; k < n; k++) await page.keyboard.press(key);
    }
  }
  await card.getByRole("button", { name: "Build the set" }).click(QUICK);
  await card.getByRole("button", { name: "Open in the Set Planner" }).click(QUICK);
  await page.waitForURL(/\/setlist$/, QUICK);
  await arcScroller(page).waitFor(QUICK);
  await h.settle(page);
  await page.getByRole("button", { name: "Maximize the Energy Arc" }).click(QUICK);
  await page.getByRole("dialog", { name: "Energy Arc, full screen" }).locator("[data-arc-node]").first().waitFor(QUICK);
  await page.mouse.move(5, 895);
}

/** A small rekordbox.xml: catalog tracks in two playlists, one inside a folder. */
const REKORDBOX_FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0"><PRODUCT Name="rekordbox" Version="6.8.5" Company="AlphaTheta"/>
<COLLECTION Entries="6">
<TRACK TrackID="1" Name="Umoya" Artist="Amani Sol" AverageBpm="122.00" Tonality="Am" TotalTime="421"/>
<TRACK TrackID="2" Name="Low Tide Signals" Artist="Marlowe Vance" AverageBpm="121.00" Tonality="Am" TotalTime="372"/>
<TRACK TrackID="3" Name="Paper Lanterns" Artist="The Lantern Society" AverageBpm="118.00" Tonality="Bm" TotalTime="438"/>
<TRACK TrackID="4" Name="Pager" Artist="Dex Carrow" AverageBpm="132.00" Tonality="Dm" TotalTime="312"/>
<TRACK TrackID="5" Name="Two Step Romance" Artist="Dex Carrow" AverageBpm="131.00" Tonality="Am" TotalTime="288"/>
<TRACK TrackID="6" Name="Unreleased Dubplate" Artist="Nobody Knows" AverageBpm="127.00" Tonality="Gm" TotalTime="360"/>
</COLLECTION>
<PLAYLISTS><NODE Type="0" Name="ROOT" Count="3">
<NODE Type="1" Name="Warm-up ideas" KeyType="0" Entries="2"><TRACK Key="3"/><TRACK Key="1"/></NODE>
<NODE Type="0" Name="Gigs" Count="2">
<NODE Type="1" Name="Friday at The Blue Light" KeyType="0" Entries="6"><TRACK Key="3"/><TRACK Key="1"/><TRACK Key="2"/><TRACK Key="5"/><TRACK Key="4"/><TRACK Key="6"/></NODE>
<NODE Type="1" Name="Closing tracks" KeyType="0" Entries="1"><TRACK Key="2"/></NODE>
</NODE></NODE></PLAYLISTS></DJ_PLAYLISTS>`;

const PHASE_3 = {
  labels: {
    before: "Before — Phase 2 (mock mode)",
    after: "After — Phase 3 (mock mode)",
  },
  scenes: [
    {
      id: "arc-y-axis",
      title: "Energy Arc Y axis: 4 BPM of padding and at least 18 BPM tall (122–127 → 118–136), instead of a 5 BPM axis for tight sets and ±10 for the rest",
      viewport: "desktop",
      keepScroll: true,
      clip: axisClip,
      rows: [
        { label: "4 tracks, 122–127 BPM", steps: (page, h) => plannerWith(page, "four", h) },
        { label: "8 tracks, 121–128 BPM", steps: (page, h) => plannerWith(page, "eight", h) },
        { label: "20 tracks, 115–132 BPM", steps: (page, h) => plannerWith(page, "twenty", h) },
      ],
    },
    {
      id: "arc-scroll",
      title: "Energy Arc right edge: 160 px per track with a fixed BPM axis, edge fade and scroll buttons, instead of a last cover silently cut off (6 tracks: 6 of 48 px showed)",
      viewport: "desktop",
      keepScroll: true,
      clip: edgeClip,
      rows: [
        { label: "6 tracks, at rest", steps: (page, h) => plannerWith(page, "six", h) },
        {
          label: "20 tracks, scrolled to the end (whole card: the BPM axis stays)",
          clip: (page) => boxOf(arcSection(page)),
          async steps(page, h) {
            await plannerWith(page, "twenty", h);
            await arcScroller(page).evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: "instant" }));
            await page.waitForTimeout(300);
          },
        },
      ],
    },
    {
      id: "arc-rings-line",
      title: "Energy Arc: covers ringed in the colour of the next mix's badge, the line cool → warm as the tempo climbs, and a ↕ drag handle on every cover (before: the line coloured by key match, no rings)",
      viewport: "desktop",
      keepScroll: true,
      clip: (page) => boxOf(arcSection(page)),
      rows: [{ label: "20 tracks, at rest (the start of the night)", steps: (page, h) => plannerWith(page, "twenty", h) }],
    },
    {
      id: "arc-colour-language",
      title: "Colour-language line (Line menu, remembered): blue while the set builds, red at the peak, purple on the comedown — the colours Perform mode will use",
      viewport: "desktop",
      keepScroll: true,
      clip: (page) => boxOf(arcSection(page)),
      rows: [
        {
          label: "5 tracks: build 121 → 124, peak 128 / 127, comedown 115",
          async steps(page, h) {
            await plannerWith(page, "five", h);
            await page.getByRole("button", { name: /^Line colours/ }).click(QUICK);
            await page.getByRole("menuitemradio", { name: /Build · peak · comedown/ }).click(QUICK);
            await page.getByRole("menu").waitFor({ state: "hidden", ...QUICK });
          },
        },
      ],
    },
    {
      id: "arc-maximize",
      title: "Maximize: the Energy Arc full screen (Esc or × closes) — before: no such button",
      viewport: "desktop",
      keepScroll: true,
      async steps(page, h) {
        await plannerWith(page, "twenty", h);
        await page.getByRole("button", { name: "Maximize the Energy Arc" }).click(QUICK);
        await page.getByRole("dialog", { name: "Energy Arc, full screen" }).locator("[data-arc-node]").first().waitFor(QUICK);
      },
    },
    {
      id: "arc-node-card",
      title: "Hovering a cover: the track, its next mix badge and a glowing mini Camelot wheel (also on keyboard focus and tap) — before: name, BPM and key",
      viewport: "desktop",
      keepScroll: true,
      live: true,
      clip: (page) => boxOf(arcSection(page), { width: 760 }),
      rows: [
        {
          label: "8 tracks, hovering track 3",
          async steps(page, h) {
            await plannerWith(page, "eight", h);
            const marker = page.locator("[data-arc-node]").nth(2).or(page.locator(".energy-arc-scroll div.absolute.z-10 > div").nth(2));
            await marker.first().hover();
            await page.waitForTimeout(500);
          },
        },
      ],
    },
    {
      id: "glowing-wheel",
      title: "The glowing Camelot wheel, close up on a phone (tap Okada Ride, 8A → 9A): a purple→blue halo and both keys lit solid — built for the Compatibility card too; before: a name/BPM/key tip",
      viewport: "mobile",
      keepScroll: true,
      live: true,
      clip: (page) => boxOf(arcSection(page)),
      rows: [
        {
          label: "8 tracks, tapping track 4",
          async steps(page, h) {
            await plannerWith(page, "eight", h);
            const marker = page.locator("[data-arc-node]").nth(3).or(page.locator(".energy-arc-scroll div.absolute.z-10 > div").nth(3));
            await marker.first().tap(QUICK);
            await page.locator("[data-arc-card]").waitFor(QUICK);
            await page.waitForTimeout(400);
          },
        },
      ],
    },
    {
      id: "arc-auto-scroll",
      title: "Adding a track scrolls the arc to it (20 tracks + Umoya from Add Track) — before: the arc stays at the start",
      viewport: "desktop",
      keepScroll: true,
      async clip(page) {
        const search = await page.getByLabel("Search for Add Track").locator("xpath=ancestor::section[1]").boundingBox();
        const arc = await arcSection(page).boundingBox();
        return { x: arc.x, y: search.y, width: arc.width, height: arc.y + arc.height - search.y };
      },
      rows: [
        {
          label: "After adding track 21",
          async steps(page, h) {
            await plannerWith(page, "twenty", h);
            const input = page.getByLabel("Search for Add Track");
            await input.fill("Umoya");
            await page.getByRole("listbox").getByRole("option").filter({ hasText: "Umoya" }).first().click(QUICK);
            await page.getByText('Added "Umoya" to set').waitFor(QUICK);
            await page.waitForTimeout(900);
            await scrollTo(page, page.getByLabel("Search for Add Track").locator("xpath=ancestor::section[1]"), 12);
          },
        },
      ],
    },
    {
      id: "arc-live-reorder",
      title: "Dragging a track-list row: the arc follows the new order before the drop (Low Tide Signals held one row down) — before: it waited for the drop",
      viewport: "desktop",
      keepScroll: true,
      live: true,
      async steps(page, h) {
        await seedPlannerSet(page, "eight");
        await arcScroller(page).waitFor(QUICK);
        await h.settle(page);
        await scrollTo(page, arcSection(page), -260);
        const grip = page.getByRole("button", { name: "Reorder Low Tide Signals" });
        const box = await grip.boundingBox();
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        await page.mouse.move(x, y);
        await page.mouse.down();
        for (let i = 1; i <= 12; i++) {
          await page.mouse.move(x, y + i * 9);
          await page.waitForTimeout(30);
        }
        await page.waitForTimeout(500);
      },
    },
    {
      id: "badges",
      title: "Multi-factor mix badges (tempo + key) replace the key-only labels: Pager → Two Step Romance (+1 BPM, 9A → 8A) was \"Energy Drop\" from the key alone, now Smooth Mix; clashes read Hard Transition; Two Step Romance → Overtime is a Subtle Shift; Mirage → Lanterns in Kyoto drops 7 BPM on a matching key (Energy Drop)",
      viewport: "desktop",
      keepScroll: true,
      rows: [
        {
          label: "20 tracks, rows 12–20 (track, BPM, key and mix columns)",
          async steps(page, h) {
            await seedPlannerSet(page, "twenty");
            await h.settle(page);
            await scrollTo(page, page.locator("[data-rfd-draggable-id]").nth(11), 20);
          },
          async clip(page) {
            const rows = page.locator("[data-rfd-draggable-id]");
            const [first, last] = [await rows.nth(11).boundingBox(), await rows.nth(19).boundingBox()];
            // Up to the row's first toggle: 🔥 after, the favourite heart before.
            const toggle = await rows.nth(11).locator("button[aria-pressed]").first().boundingBox();
            return { x: first.x, y: first.y, width: toggle.x - 6 - first.x, height: last.y + last.height - first.y };
          },
        },
      ],
    },
    {
      id: "planner-rows",
      title: "Set Planner rows: the cover across the row at 18% with a dark scrim behind the text (AA kept: qa/contrast.mjs), and a Vibe column with 🔥/🧊",
      viewport: "desktop",
      keepScroll: true,
      async steps(page, h) {
        await seedPlannerSet(page, "eight");
        await h.settle(page);
        await scrollTo(page, page.getByRole("heading", { name: "Track List" }), 40);
      },
    },
    {
      id: "planner-feedback",
      title: "Phone, a set linked to its gig (/setlist?gig=): 🔥 on a pool track → the gig's bench refills (Krate's toast); actions on their own line so titles fit",
      viewport: "mobile",
      keepScroll: true,
      live: true,
      async steps(page, h) {
        await seedPlannerSet(page, "eight");
        const clientId = await page.evaluate(() => localStorage.getItem("dj-companion-client-id"));
        const { gigs = [] } = await (await page.request.get("/api/gigs", { headers: { "x-client-id": clientId } })).json();
        const gig = gigs.find((g) => g.name === "Blue Light Friday");
        await page.goto(`/setlist?gig=${gig.id}`);
        await page.locator("[data-rfd-draggable-id]").first().waitFor(QUICK);
        await h.settle(page);
        await scrollTo(page, page.locator("[data-rfd-draggable-id]").nth(0), 120);
        // Head only: the base has no gig link or 🔥 in the planner, so it is shot at the same scroll.
        const fire = page.getByRole("button", { name: /^Fire: Keep it in Blue Light Friday/ }).first();
        if (await fire.isVisible()) {
          await fire.click(QUICK);
          await page.getByText("Fire. Finding more like this for the bench.").waitFor(QUICK);
        }
        await page.waitForTimeout(300);
      },
    },
    {
      id: "card-artwork",
      title: "Album artwork as a blurred card background: the gig card shows its pool's first cover (also Dig pool rows and suggestion rows)",
      viewport: "desktop",
      clip: (page) => boxOf(page.getByRole("link", { name: /Blue Light Friday/ }), { pad: 24 }),
      rows: [
        {
          label: "/gigs, Blue Light Friday",
          async steps(page) {
            await page.goto("/gigs");
            await page.getByRole("link", { name: /Blue Light Friday/ }).waitFor(QUICK);
          },
        },
      ],
    },
    {
      id: "dark-texture",
      title: "A rich dark ground instead of flat black: a violet-to-ink gradient and sheens under the mosaic, a static grain and vignette over it (most visible where the mosaic fades out)",
      viewport: "desktop",
      clip: async () => ({ x: 64, y: 560, width: 1376, height: 340 }),
      rows: [
        {
          label: "/gigs/new, bottom of the screen",
          async steps(page, h) {
            await page.goto("/gigs/new");
            await h.settle(page);
          },
        },
      ],
    },
    // ── 3b ──────────────────────────────────────────────────────────────
    {
      id: "plan-arc-shapes",
      title: "Build a set from the gig's pool: one auto-built set per arc shape (8 tracks, Energy Arc maximized, colour-language line, each track's key under its number) — before, the planner had no way to start from a pool",
      viewport: "desktop",
      keepScroll: true,
      beforeOnce: "Set Planner linked to Blue Light Friday: no auto-build, the set starts empty",
      clip: (page) => boxOf(page.getByRole("dialog", { name: "Energy Arc, full screen" })).catch(() => boxOf(arcSection(page))),
      rows: ARC_SHAPE_ROWS.map(([label, shape, curve]) => ({ label, steps: (page, h) => builtSetArc(page, h, shape, curve) })),
    },
    {
      id: "plan-build-card",
      title: "The gig page's Plan step: length in minutes or tracks, five arc shapes with a drawable custom curve, and the result against the arc before it opens in the Set Planner",
      viewport: "desktop",
      keepScroll: true,
      async steps(page, h) {
        await openGig(page, "Blue Light Friday");
        await h.settle(page);
        await scrollPastStage(page);
        const card = page.getByRole("region", { name: /Build a set/ });
        await card.getByRole("radio", { name: /Custom/ }).click(QUICK);
        const points = card.getByRole("slider", { name: /Energy at point/ });
        await points.nth(1).focus();
        await page.keyboard.press("PageDown");
        await points.nth(3).focus();
        await page.keyboard.press("PageUp");
        await card.getByRole("button", { name: "Build the set" }).click(QUICK);
        await card.getByText(/ tracks · /).first().waitFor(QUICK);
        await page.mouse.move(700, 5);
      },
    },
    {
      id: "plan-pacing",
      title: "Pacing alerts under the Energy Arc: quiet chips in the colour language (16 min at peak; the peak 113 min before the gig's 00:30 peak hour), each with Show me and a suggested fix; thresholds in a popover",
      viewport: "desktop",
      keepScroll: true,
      clip: (page) => boxOf(arcSection(page)),
      rows: [
        {
          label: "Blue Light Friday (22:00–02:00, peak 00:30), a set that peaks early and stays there",
          async steps(page, h) {
            await linkedPlanner(page, h, (pool) => [...pool.filter((t) => t.bpm <= 123).slice(0, 3), ...pool.filter((t) => t.bpm >= 133).slice(0, 5)]);
            await scrollTo(page, arcSection(page), 12);
            await page.locator('[data-pacing="set"]').first().click(QUICK);
          },
        },
      ],
    },
    {
      id: "plan-gap-fill",
      title: "Fill the gaps: a Hard Transition (121 BPM 8A into 130 BPM 10A) with bridges from the gig's pool first — where each slots and the two badges it makes — one click inserts it",
      viewport: "desktop",
      keepScroll: true,
      async steps(page, h) {
        await linkedPlanner(page, h, (pool) => [pool.find((t) => t.camelot === "8A" && t.bpm === 121), pool.find((t) => t.camelot === "10A" && t.bpm === 130), pool.find((t) => t.camelot === "10A" && t.bpm === 118)]);
        await scrollBelowTrackList(page);
      },
    },
    {
      id: "plan-fits",
      title: "Tracks that would fit your set: after the last track, from the gig's bench and pool and the recs engine — mix badge, Perfect Match first, BPM direction, popularity slider, one-click add",
      viewport: "desktop",
      keepScroll: true,
      async steps(page, h) {
        // A smooth set (no gaps), so only the new card shows below What's Next.
        await linkedPlanner(page, h, (pool) => [pool.find((t) => t.camelot === "8A" && t.bpm === 121), pool.find((t) => t.camelot === "9A" && t.bpm === 122), pool.find((t) => t.camelot === "9A" && t.bpm === 126)]);
        await scrollTo(page, page.getByRole("heading", { name: /Recommended Next/ }), 24);
        await page.getByRole("list", { name: "Tracks that would fit your set" }).getByRole("listitem").first().waitFor(QUICK);
      },
    },
    {
      id: "plan-rekordbox",
      title: "Import from Rekordbox: a rekordbox.xml read in the browser, its playlists (with folders), and where the playlist goes — the working set or a gig's pool",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await page.getByRole("button", { name: "Import from Rekordbox" }).click(QUICK);
        const dialog = page.getByRole("dialog", { name: "Import from Rekordbox" });
        await dialog.getByLabel("Rekordbox XML file").setInputFiles({ name: "rekordbox.xml", mimeType: "text/xml", buffer: Buffer.from(REKORDBOX_FIXTURE) });
        await dialog.getByRole("radio", { name: /Friday at The Blue Light/ }).click(QUICK);
      },
    },
  ],
};


/**
 * Phase 4: both sides in mock mode; base = Phase 3's head. The gig-page
 * scenes link the six-track Prep set (`qa/prep-fixture.mjs`: two hard
 * transitions, two low-confidence readings) to Blue Light Friday on both
 * sides (Phase 3 links sets too) and shoot the card after the Build card:
 * Prep on this branch, the start of the Dig section on the base. Library
 * scans go through the folder input (the File System Access picker can't be
 * driven headless) with synthetic tagged files; Essentia reads a synthesized
 * mock clip in the browser.
 */
const prepSection = (page) => page.locator("#prep");
/** Prep, or on the base the card where it would be (the one after the Build card). */
const prepOrNext = async (page) =>
  (await prepSection(page).count()) ? prepSection(page) : page.locator("section[aria-labelledby=gig-plan-title]").locator("xpath=following-sibling::*[1]");

async function prepGig(page, h, scan) {
  await page.goto("/gigs");
  const { gig } = await linkPrepSet(page);
  await page.goto(`/gigs/${gig.id}`);
  await page.getByRole("heading", { level: 1, name: "Blue Light Friday" }).waitFor(QUICK);
  await page.mouse.move(700, 5);
  const prep = prepSection(page);
  if (await prep.count()) {
    await prep.locator('[aria-label="Prep checklist"][aria-busy=false]').waitFor(QUICK);
    if (scan) {
      const music = musicFolder();
      try {
        await scan(music.dir);
        await prep.locator("input[type=file][webkitdirectory]").setInputFiles(music.dir);
        await prep.locator("[data-library-summary]").waitFor(QUICK);
      } finally {
        music.remove();
      }
    }
  }
  await h.settle(page, { timeout: 4000 });
  await scrollTo(page, await prepOrNext(page), 12);
  return prep;
}

/** Opens a checklist item unless it's open. */
async function expandPrep(prep, id) {
  const button = prep.locator(`[data-prep-item=${id}] button`).first();
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click(QUICK);
}

const prepClip = async (page) => boxOf(await prepOrNext(page), { height: (await prepSection(page).count()) ? undefined : 560 });

const PHASE_4 = {
  labels: {
    before: "Before — Phase 3 (mock mode)",
    after: "After — Phase 4 (mock mode)",
  },
  scenes: [
    {
      id: "prep-page",
      title: "New Prep stage (/prep, now in the sidebar): every upcoming gig with its four-item checklist at a glance, each opening the gig's Prep (before: 404 on Phase 3)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/prep");
        await page.getByText(/of 4 ready/).first().waitFor(QUICK);
      },
    },
    {
      id: "phone-nav",
      title: "Phone bar: Prep joins Dig · Plan · Perform (hidden until built); Mix (Compatibility) moves into the Tools sheet, first in its list",
      viewport: "mobile",
      clip: async () => ({ x: 0, y: 844 - 96, width: 390, height: 96 }),
      async steps(page, h) {
        await page.goto("/gigs");
        await h.settle(page, { timeout: 4000 });
      },
    },
    {
      id: "gig-prep",
      title: "The gig page's Prep step (Blue Light Friday with a six-track set): the checklist — every track owned, no missing BPM/key, no red transitions left, an export — each with its fix, until the gig moves to prepped",
      viewport: "desktop",
      keepScroll: true,
      beforeOnce: "Blue Light Friday with the same set linked: no Prep step; the Dig section follows the Build card",
      clip: prepClip,
      rows: [
        {
          label: "At rest: 0 of 4, the first item to do open — pick your music folder; only tags are read, in the browser",
          steps: (page, h) => prepGig(page, h),
        },
        {
          label: "Library scanned (two files by their tags, two by filename): You own 4 of 6 in the set; 2 to buy, each a Beatport search",
          steps: (page, h) => prepGig(page, h, async () => undefined),
        },
        {
          label: "Your own file: Essentia reads it in a worker (123.9 BPM · 11A from a 124 BPM F♯ minor clip) and replaces the listed 122 · 8A only if you say so",
          async steps(page, h) {
            const prep = await prepGig(page, h);
            await expandPrep(prep, "analysed");
            const wav = await page.request.get("/api/mock/audio/afro-house-124-fsm.wav").then((res) => res.body());
            await prep.getByLabel("Audio file for Salt on the Window").setInputFiles({ name: "Salt on the Window.wav", mimeType: "audio/wav", buffer: wav });
            await prep.getByRole("group", { name: /Your file's reading/ }).waitFor({ timeout: 60_000 });
            await scrollTo(page, prep, 12);
          },
        },
        {
          label: "Red transitions: acknowledge each (“I'll handle it live”) or fix it in the planner; RMX's key-shift fix shows where it has one",
          async steps(page, h) {
            const prep = await prepGig(page, h);
            await expandPrep(prep, "transitions");
            await prep.getByRole("button", { name: "I'll handle it live" }).first().click(QUICK);
            await prep.getByRole("button", { name: "Undo" }).waitFor(QUICK);
            await page.mouse.move(700, 5);
          },
        },
        {
          label: "Every box ticked (all six owned, both transitions acknowledged, Rekordbox XML downloaded): the gig moves to prepped",
          async steps(page, h) {
            const prep = await prepGig(page, h, async (dir) => {
              writeFileSync(join(dir, "Marlowe Vance - Late Checkout.mp3"), Buffer.alloc(4096));
              writeFileSync(join(dir, "Beatport", "03 track.mp3"), taggedMp3({ TIT2: "Copper Skies", TPE1: "Saffron Hill" }));
            });
            await expandPrep(prep, "transitions");
            // The rows share a visitor: the row before acknowledged the first one.
            const acknowledge = prep.getByRole("button", { name: "I'll handle it live" });
            while (await acknowledge.count()) {
              await acknowledge.first().click(QUICK);
              await page.waitForTimeout(300);
            }
            await prep.locator("[data-prep-item=transitions][data-done=true]").waitFor(QUICK);
            await prep.getByRole("button", { name: "Export", exact: true }).click(QUICK);
            await Promise.all([page.waitForEvent("download"), page.getByRole("dialog").getByRole("button", { name: /^Rekordbox XML/ }).click(QUICK)]);
            await page.keyboard.press("Escape");
            await prep.getByText("Prepped. Every track owned, analysed and exported.").waitFor(QUICK);
            await page.mouse.move(700, 5);
            await page.waitForTimeout(6000); // the "Prepped" toast goes
            await scrollTo(page, prep, 12);
          },
        },
      ],
    },
    {
      id: "planner-export",
      title: "Export from the Set Planner (and the gig's Prep): Rekordbox XML with library folder, filename pattern and DJ name, M3U8, CSV with every field, a Beatport buy list as a page or CSV — and how it gets onto the XDJ-XZ",
      viewport: "desktop",
      async steps(page, h) {
        await linkedPlanner(page, h, (pool) => PREP_SET.map((s) => pool.find((t) => t.spotify_id === s.id)));
        await page.mouse.move(700, 5);
        await page.getByRole("button", { name: "Export", exact: true }).click(QUICK);
        await page.getByRole("dialog").getByText("Rekordbox settings").waitFor(QUICK);
      },
    },
    {
      id: "tap-tempo",
      title: "Tap tempo on every BPM (pool and bench rows, set rows, track cards, Prep): tap or press T along to the track — 119 against the listed 121 reads as a match, with half and double time",
      viewport: "desktop",
      keepScroll: true,
      clip: async (page) => boxOf(page.locator("[data-track-id]").filter({ hasText: "Low Tide Signals" }).first(), { pad: 8, height: 360 }),
      async steps(page, h) {
        await openGig(page, "Blue Light Friday");
        await h.settle(page, { timeout: 4000 });
        const row = page.locator("[data-track-id]").filter({ hasText: "Low Tide Signals" }).first();
        await scrollTo(page, row, 160);
        await row.getByRole("button", { name: /^Tap tempo/ }).first().click({ timeout: 3000 });
        for (let i = 0; i < 6; i++) {
          await page.keyboard.press("t");
          await page.waitForTimeout(500);
        }
      },
    },
    {
      id: "waveform-hover",
      title: "Waveform preview on hover (set rows here; pool rows and track cards too): the 30-second preview decoded in the browser, cached in memory and IndexedDB, drawn behind the row",
      viewport: "desktop",
      keepScroll: true,
      clip: async (page) => boxOf(page.locator("[data-rfd-draggable-id]").nth(1), { pad: 12 }),
      async steps(page, h) {
        await linkedPlanner(page, h, (pool) => PREP_SET.map((s) => pool.find((t) => t.spotify_id === s.id)));
        const row = page.locator("[data-rfd-draggable-id]").nth(1);
        await scrollTo(page, row, 300);
        await row.hover();
        await row.locator("[data-waveform=ready]").waitFor({ timeout: 15_000 }).catch(() => undefined);
        await page.waitForTimeout(400);
      },
    },
  ],
};


/**
 * Phase 5a (Perform mode). Both sides in mock mode, base = Phase 4
 * (`run-capture.sh --base-ref=origin/murmur/phase-4-prep --base-mock`). Every
 * Perform mode state is new, so they share one "before" (`beforeOnce`): the
 * Phase 4 launcher on the same gig — which is also what `mode=perform` showed
 * there. Perform mode rows unfreeze the tab (the stills freeze it as hidden,
 * which would release the wake lock; Perform mode covers the mosaic anyway)
 * and use a fake `navigator.wakeLock` (headless Chromium refuses the real
 * one). Set time moves with `page.clock.setFixedTime` from the QA clock.
 */
const PERFORM_T0 = new Date(CLOCK).getTime();
const performAt = (page, minutes) => page.clock.setFixedTime(new Date(PERFORM_T0 + minutes * 60_000));

async function performPage(page, { midi = false } = {}) {
  await page.context().addInitScript(() => {
    Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => false });
    Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => "visible" });
  });
  await installFakeWakeLock(page.context());
  if (midi) await installFakeMidi(page.context());
}

async function launcherOnGig(page) {
  await page.goto("/perform");
  await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
  await page.getByRole("region", { name: "UKG Peak Hour" }).waitFor(QUICK);
}

/** Perform mode on the demo gig, with Next pressed at each of `plays` (minutes into the set). */
async function performSet(page, plays, options) {
  await performPage(page, options);
  await launcherOnGig(page);
  await page.getByRole("button", { name: "Start Perform mode" }).click(QUICK);
  const mode = page.getByRole("dialog", { name: /^Perform mode/ });
  await mode.getByText("Ready when you are").waitFor(QUICK);
  for (const minute of plays) {
    await performAt(page, minute);
    await page.keyboard.press("Space");
  }
  return mode;
}

/** Waits for Perform mode's once-a-second clock to show `minutes` into the set. */
async function performClock(page, mode, minutes) {
  await performAt(page, minutes);
  const elapsed = `${Math.floor(minutes)}:${String(Math.round((minutes % 1) * 60)).padStart(2, "0")}`;
  await mode.getByRole("region", { name: "Set progress" }).getByText(elapsed, { exact: true }).waitFor(QUICK);
}

/** The planned length of the playing track in minutes, read off its mix cue. */
async function playingMinutes(mode) {
  const [m, s] = (await mode.getByTestId("mix-cue").locator(":scope > div").nth(1).locator("span").last().innerText()).split(":").map(Number);
  return m + s / 60;
}

/** A fake DDJ-400 plays the set from the top: deck 1 live with track 1, track 2 cued on deck 2. */
async function controllerStart(page) {
  await playMidi(page, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0), ...ddj400.load(1), ...ddj400.play(1)]);
  await playMidi(page, ddj400.load(2));
}

/** Blends from track `k` into `k + 1` on the other deck, then cues `k + 2` on the deck it left. */
async function controllerBlend(page, k) {
  const [from, to] = k % 2 === 0 ? [1, 2] : [2, 1];
  await playMidi(page, [...ddj400.play(to), ...ddj400.fader(to, 127)]);
  await playMidi(page, [...ddj400.fader(from, 0), ...ddj400.play(from)]);
  await playMidi(page, ddj400.load(from));
}

const PHASE_5 = {
  labels: {
    before: "Before — Phase 4 (mock mode)",
    after: "After — Phase 5a (mock mode)",
  },
  scenes: [
    {
      id: "perform-mode",
      title: "Full-screen Perform mode, opened from the /perform launcher on Blue Light Friday (its set UKG Peak Hour): now playing with the mix cue, up next with its mix badge and key-shift advice, elapsed / remaining across the colour-language arc with “you are here”, live chips, big Back / Swap / Next / Off-plan with their keys, the controller’s deck strip",
      viewport: "desktop",
      beforeOnce: "Phase 4: /perform on Blue Light Friday is the launcher (Live sync + running order); there is no Perform mode, and ?mode=perform is ignored",
      rows: [
        {
          label: "Launcher: Start Perform mode (full screen, wake lock) on the picked set; the gig’s times; the running order marks played / playing / next",
          steps: (page) => launcherOnGig(page),
        },
        {
          label: "Warm-up, 2½ minutes into the set: start the mix in 2:22 (a 32-bar blend into a Smooth Mix), peak hour in 2 h 28 min on the rehearsal clock (the gig is Friday), your own peak in 17 min — 2 h 11 min early for it",
          async steps(page) {
            const mode = await performSet(page, [0]);
            await performClock(page, mode, 2.5);
          },
        },
        {
          label: "Peak, driven by a DDJ-400 (fake MIDI): the controller moved now playing through five blends; deck strip live; inside the blend window the cue says Mix now; an off-plan pick from the gig’s pool is up next",
          async steps(page) {
            await performPage(page, { midi: true });
            await launcherOnGig(page);
            await page.getByRole("button", { name: "Connect controller" }).click(QUICK);
            await page.getByText("DDJ-400 mapping").waitFor(QUICK);
            await page.getByRole("button", { name: "Start Perform mode" }).click(QUICK);
            const mode = page.getByRole("dialog", { name: /^Perform mode/ });
            await controllerStart(page);
            for (let k = 0; k < 5; k++) {
              await performAt(page, (k + 1) * 5.5);
              await controllerBlend(page, k);
            }
            await mode.getByTestId("now-playing-title").getByText("Lights on Lower Marsh").waitFor(QUICK);
            await page.keyboard.press("o");
            const offPlan = page.getByRole("dialog", { name: /^Off-plan/ });
            await offPlan.getByRole("button", { name: "Play next" }).first().click(QUICK);
            await offPlan.waitFor({ state: "hidden", ...QUICK });
            // The confirmation toast would sit over the Off-plan button in the still.
            await page.getByRole("button", { name: "Dismiss" }).click(QUICK).catch(() => undefined);
            const length = await playingMinutes(mode);
            await performClock(page, mode, 27.5 + length - 0.6);
            await mode.locator("[data-cue=mix]").waitFor(QUICK);
          },
        },
        {
          label: "A long warm-up (each track left to run 8 minutes): past the planned end, and a live BPM-fatigue chip from what actually played (32 min at 128–132 BPM), opened: find a tempo change off-plan",
          async steps(page) {
            const mode = await performSet(page, [0, 8, 16, 24]);
            await performClock(page, mode, 32.25);
            await mode.locator("[data-chip=fatigue-bpm]").click(QUICK);
            await page.getByRole("button", { name: /Find a tempo change off-plan/ }).waitFor(QUICK);
          },
        },
        {
          label: "Off-plan from that chip: tracks that break the tempo run and mix from Overtime, Perfect Match first, each with its way back into the plan; Play next puts one in as up next",
          async steps(page) {
            const mode = await performSet(page, [0, 8, 16, 24]);
            await performClock(page, mode, 32.25);
            await mode.locator("[data-chip=fatigue-bpm]").click(QUICK);
            await page.getByRole("button", { name: /Find a tempo change off-plan/ }).click(QUICK);
            await page.getByRole("dialog", { name: /^Off-plan: a tempo change/ }).getByText(/Play next|Stay on the plan/).first().waitFor({ timeout: 20_000 });
          },
        },
        {
          label: "The side panel: the running order (played, playing, up next, Play next for the rest; skipped below) and the Controller tab with the phases 10–18 Live sync panel",
          async steps(page) {
            const mode = await performSet(page, [0, 5.5, 11]);
            await mode.getByRole("button", { name: "Skip it" }).click(QUICK);
            await mode.getByRole("button", { name: "Running order" }).click(QUICK);
            await page.getByRole("dialog", { name: "The set" }).getByRole("list", { name: "Running order" }).waitFor(QUICK);
          },
        },
      ],
    },
    {
      id: "perform-mode-phone",
      title: "Perform mode on a phone: the same dashboard stacked — short status chips, the arc under the timers, now playing with the cue — and Back / Swap / Off-plan / Next pinned within thumb reach",
      viewport: "mobile",
      async steps(page) {
        await launcherOnGig(page);
        // Phase 4 has no Perform mode: its launcher is the before.
        if (!(await page.getByRole("button", { name: "Start Perform mode" }).isVisible())) return;
        const mode = await performSet(page, [0, 5.5, 11, 16.5]);
        await performClock(page, mode, 19.25);
      },
    },
  ],
};

/**
 * Phase 5b (the live visualizer, crowd screen and dual view). Both sides in
 * mock mode, base = Phase 5a (`run-capture.sh --phase=phase-5b --base-mock
 * --base-dir=/home/murmur/wt-phase5a --base-ref=6ac74d1`), so the pairs show
 * what 5b changed in screens 5a built. Steps that need 5b's controls skip
 * quietly on 5a. The crowd screen itself is new: its presets are in the
 * videos (`qa/visualizer-videos.mjs`); the phone pair shows the crowd link.
 */
async function openCrowdPopup(page) {
  const open = page.getByRole("button", { name: "Open crowd screen" }).first();
  if (!(await open.isVisible().catch(() => false))) return null;
  const [popup] = await Promise.all([page.context().waitForEvent("page"), open.click(QUICK)]);
  await popup.locator("[data-testid=crowd-status][data-status=connected]").waitFor({ timeout: 15_000 });
  await page.bringToFront();
  return popup;
}

/** Perform mode on the demo gig with a crowd screen open (on 5b), Next pressed at each of `plays`. */
async function performWithCrowd(page, plays) {
  await performPage(page);
  await launcherOnGig(page);
  await openCrowdPopup(page);
  await page.getByRole("button", { name: "Start Perform mode" }).click(QUICK);
  const mode = page.getByRole("dialog", { name: /^Perform mode/ });
  await mode.getByText("Ready when you are").waitFor(QUICK);
  for (const minute of plays) {
    await performAt(page, minute);
    await page.keyboard.press("Space");
  }
  return mode;
}

const PHASE_5B = {
  labels: {
    before: "Before — Phase 5a (mock mode)",
    after: "After — Phase 5b (mock mode)",
  },
  scenes: [
    {
      id: "launcher-crowd",
      title: "The /perform launcher gains Open crowd screen, with the pairing status: a second window for the projector or TV, here open and connected",
      viewport: "desktop",
      async steps(page) {
        await performPage(page);
        await launcherOnGig(page);
        const popup = await openCrowdPopup(page);
        if (popup) await page.locator("[data-testid=crowd-link-status][data-screens='1']").first().waitFor(QUICK);
      },
    },
    {
      id: "perform-visuals",
      title: "Perform mode with the live visualizer and a crowd screen: the visualizer panel under up next, the crowd chip in the status row, and the Visuals tab",
      viewport: "desktop",
      beforeOnce: "Phase 5a: Perform mode at the same moment — no visualizer, no crowd screen, no Visuals tab",
      rows: [
        {
          label: "Warm-up, 2½ minutes in, a crowd screen connected: the Camelot ring (on the BPM clock, glowing on 4A) fills what up next leaves of the right column; the status row says Crowd screen connected",
          async steps(page) {
            const mode = await performWithCrowd(page, [0]);
            await performClock(page, mode, 2.5);
            if (!(await page.getByRole("button", { name: "Visuals and crowd screen" }).isVisible())) return;
            await mode.locator("[data-testid=visualizer-panel] [data-visualizer][data-fps]").waitFor(QUICK);
            // The clock jump above makes the crowd screen's last heartbeat look minutes old: the next tick drops it and its
            // next heartbeat (2 s) pairs it again. Real time never jumps; wait that out so the still shows the steady state.
            await page.waitForTimeout(2500);
            await mode.locator("[data-testid=crowd-chip][data-screens='1']").waitFor(QUICK);
          },
        },
        {
          label: "The Visuals tab (header button or V): the crowd screen connected, now playing hidden by default, a read-only crowd link for another device with its QR; where the visualizer shows here; the four presets",
          async steps(page) {
            const mode = await performWithCrowd(page, [0]);
            await performClock(page, mode, 2.5);
            await mode.locator("[data-testid=log-status][data-log=saved]").waitFor(QUICK);
            await page.keyboard.press("v");
            await page.getByRole("button", { name: "Share a crowd link" }).click(QUICK);
            await page.locator("[data-qr]").waitFor(QUICK);
          },
        },
      ],
    },
    {
      id: "crowd-phone",
      title: "A crowd screen on a phone, from the DJ's crowd link (a mobile crowd-facing display): the visuals, now playing (shown by the DJ), the set's colour arc, the connected status",
      viewport: "mobile",
      async steps(page) {
        let url = "/crowd/no-crowd-links-on-phase-5a-0000";
        try {
          const dj = await page.context().newPage();
          // The DJ is on a laptop (on a phone the Visuals tab opens from the crowd chip instead of a header button).
          await dj.setViewportSize({ width: 1440, height: 900 });
          await launcherOnGig(dj);
          await dj.getByRole("button", { name: "Start Perform mode" }).click(QUICK);
          await dj.getByRole("button", { name: "Start set" }).click(QUICK);
          await dj.locator("[data-testid=log-status][data-log=saved]").waitFor(QUICK);
          await dj.getByRole("button", { name: "Visuals and crowd screen" }).click(QUICK);
          await dj.getByRole("switch", { name: /Now playing hidden/ }).click(QUICK);
          await dj.getByRole("button", { name: "Share a crowd link" }).click(QUICK);
          url = new URL(await dj.getByTestId("remote-crowd-url").textContent(QUICK)).pathname;
        } catch {
          // Phase 5a has no crowd link: the phone gets the same route's 404.
        }
        await page.bringToFront();
        await page.goto(url);
        await page.locator("[data-testid=crowd-track-title]").waitFor(QUICK).catch(() => undefined);
      },
    },
  ],
};

/**
 * Phase 5c: guest requests, crowd reactions, the party playlist, Chill mode.
 * Two sets, by base, so no "before" repeats one already posted:
 * - `phase-5c` against the PR's base, Phase 4 (`--base-dir=/home/murmur/wt-phase5-before`):
 *   the brand-new guest pages (before: Phase 4's 404 at the same route) and
 *   the gig page's party playlist (before: the same spot on Phase 4's gig page).
 * - `phase-5c-dj` against Phase 5b (55d867d, `--base-dir=/home/murmur/wt-phase5b`):
 *   screens 5a/5b built that 5c changed — Perform mode's Requests tab and
 *   reaction meter (before: 5b's Perform mode at the same moment), and Chill
 *   mode on a phone (before: 5b's launcher there, which has no Chill mode).
 *   Against Phase 4 both befores would be the launcher 5a's pairs already show.
 * Guests other than the one on screen act through the public guest routes,
 * exactly as their phones would (`x-guest-device` = one phone each).
 */
async function guestTrack(page, title) {
  const { tracks = [] } = await (await page.request.get(`/api/spotify/search?q=${encodeURIComponent(title)}`)).json();
  const t = tracks.find((x) => x.name === title) ?? tracks[0];
  return { id: t.id, name: t.name, artist: t.artist, album: t.album ?? "", image: t.image ?? null, preview_url: t.preview_url ?? null, duration_ms: t.duration_ms ?? 0 };
}

/** One guest's request (or party suggestion) through the public route, from phone `device`. */
async function guestSends(page, token, title, { name, message, device }) {
  const res = await page.request.post(`/api/guest/${token}`, { headers: { "x-guest-device": device }, data: { track: await guestTrack(page, title), guest_name: name, ...(message && { message }) } });
  if (!res.ok()) throw new Error(`guest request ${title}: ${res.status()} ${await res.text()}`);
}

/** A batch of 🔥/❄️/🙌 taps from phone `device` (at most 5 of each per batch, like the page sends). */
async function guestTaps(page, token, counts, device) {
  const res = await page.request.post(`/api/guest/${token}/react`, { headers: { "x-guest-device": device }, data: { counts } });
  if (!res.ok()) throw new Error(`guest taps: ${res.status()} ${await res.text()}`);
}

/** Perform mode's request link (Requests tab, R): its token; null on a build without requests. */
async function openRequests(page) {
  await page.locator("[data-testid=log-status][data-log=saved]").waitFor(QUICK);
  await page.keyboard.press("r");
  const open = page.getByRole("button", { name: "Open requests" });
  if (!(await open.isVisible().catch(() => false))) return null;
  await open.click(QUICK);
  return new URL(await page.getByTestId("request-url").textContent(QUICK)).pathname.split("/").pop();
}

/** The demo set's party playlist on the gig page: its token (the DJ turned the link on). */
async function openParty(page) {
  await openGig(page, "Blue Light Friday");
  await page.getByRole("button", { name: "Share a party link" }).click(QUICK);
  return new URL(await page.getByTestId("party-url").textContent(QUICK)).pathname.split("/").pop();
}

/** The guest on screen picks `title` from the search and sends it with their name. */
async function guestPicks(page, title, name, send) {
  await page.getByTestId("guest-search").fill(title);
  await page.getByTestId("guest-results").getByRole("button", { name: new RegExp(title) }).first().click(QUICK);
  await page.getByTestId("guest-name").fill(name);
  await page.getByRole("button", { name: send }).click(QUICK);
  await page.getByTestId("guest-sent").waitFor(QUICK);
}

const PHASE_5C = {
  labels: {
    before: "Before — Phase 4 (mock mode)",
    after: "After — Phase 5c (mock mode)",
  },
  scenes: [
    {
      id: "guest-pages-phone",
      title: "New guest pages on a phone, no login: the request page from the QR during a set (now playing, 🔥 ❄️ 🙌 with the room’s totals, search and request, your requests and what the DJ did) and the party playlist page from a gig’s link (suggest tracks for the pool ahead of time)",
      viewport: "mobile",
      beforeOnce: "Phase 4: /request/<token> and /party/<token> don’t exist (the app’s 404)",
      rows: [
        {
          label: "/request/<token> 19 min into the set: the DJ shows now playing (Overtime), the room tapped 🔥 18 · ❄️ 1 · 🙌 7 on it, Ana’s request was accepted (In the set), the search is ready for the next one",
          async steps(page) {
            await performPage(page);
            let path = "/request/no-request-links-on-phase-4-0000";
            const dj = await page.context().newPage();
            try {
              await dj.setViewportSize({ width: 1440, height: 900 });
              const mode = await performSet(dj, [0, 5.5, 11, 16.5]);
              await performClock(dj, mode, 19.25);
              await dj.getByRole("button", { name: "Visuals and crowd screen" }).click(QUICK);
              await dj.getByRole("switch", { name: /Now playing hidden/ }).click(QUICK);
              await dj.getByRole("button", { name: "Close the panel" }).click(QUICK);
              const token = await openRequests(dj);
              if (token) path = `/request/${token}`;
            } catch {
              // Phase 4 has no Perform mode, so no request link: the phone gets the route's 404.
            }
            await page.bringToFront();
            await page.goto(path);
            if (path.includes("no-request-links")) return;
            const token = path.split("/").pop();
            await page.getByTestId("guest-now").getByText("Overtime").waitFor({ timeout: 15_000 });
            await guestPicks(page, "Quay Lights", "Ana", "Send request");
            await dj.getByRole("button", { name: "Accept Quay Lights" }).click({ timeout: 15_000 });
            for (const [i, counts] of [{ fire: 5, ice: 0, hands: 3 }, { fire: 5, ice: 1, hands: 2 }, { fire: 4, ice: 0, hands: 2 }].entries()) await guestTaps(page, token, counts, `scene-guest-${i}`);
            for (const _ of [1, 2, 3, 4]) await page.getByRole("button", { name: "Fire", exact: true }).click(QUICK);
            await page.getByTestId("room-fire").getByText("18").waitFor({ timeout: 10_000 });
            await page.getByTestId("guest-mine").locator("[data-status=accepted]").waitFor({ timeout: 10_000 });
            await page.getByRole("button", { name: "Request another" }).click(QUICK);
            await dj.close();
          },
        },
        {
          label: "/party/<token> before the gig (Blue Light Friday, Fri Dec 11): search to suggest, and Sam’s suggestions — one added by the DJ, one turned down, one waiting",
          async steps(page) {
            await performPage(page);
            const dj = await page.context().newPage();
            await dj.setViewportSize({ width: 1440, height: 900 });
            const token = await openParty(dj);
            await page.bringToFront();
            await page.goto(`/party/${token}`);
            const suggestions = ["Midnight Savanna", "Satellite Kiss", "Okada Ride"];
            for (const [i, title] of suggestions.entries()) {
              if (i > 0) {
                await page.waitForTimeout(5200); // one suggestion every 5 s per guest
                await page.getByRole("button", { name: "Suggest another" }).click(QUICK);
              }
              await guestPicks(page, title, "Sam", "Suggest it");
            }
            await page.getByRole("button", { name: "Suggest another" }).click(QUICK);
            await dj.reload();
            // The gig's bench has Midnight Savanna too (its own "Add … to the pool"): moderate inside the party section.
            const party = dj.getByTestId("party-section");
            await party.getByRole("button", { name: "Add suggestion Midnight Savanna to the pool" }).click(QUICK);
            await party.getByRole("button", { name: "Reject suggestion Satellite Kiss" }).click(QUICK);
            await dj.getByTestId("party-decided").waitFor(QUICK);
            await page.getByTestId("guest-mine").locator("[data-status=dismissed]").waitFor({ timeout: 10_000 });
            await page.getByTestId("guest-mine").locator("[data-status=accepted]").waitFor({ timeout: 10_000 });
            await dj.close();
          },
        },
      ],
    },
    {
      id: "party-section",
      title: "The gig page gains a Party playlist, between Prep and the pool: a link and QR friends use to suggest tracks before the gig, and the suggestions to review — Add puts one in the pool through the pool’s own import (the pool stays at 50), ✕ turns it down",
      viewport: "desktop",
      keepScroll: true,
      async steps(page) {
        await openGig(page, "Blue Light Friday");
        const share = page.getByRole("button", { name: "Share a party link" });
        if (await share.waitFor(QUICK).then(() => true, () => false)) {
          await share.click(QUICK);
          const token = new URL(await page.getByTestId("party-url").textContent(QUICK)).pathname.split("/").pop();
          await guestSends(page, token, "Midnight Savanna", { name: "Sam", message: "Our song from Durban", device: "scene-friend-1" });
          await guestSends(page, token, "Okada Ride", { name: "Priya", device: "scene-friend-2" });
          await guestSends(page, token, "Low End Theory Club", { name: "Jules", message: "Peak-time weapon", device: "scene-friend-3" });
          await page.reload();
          await page.getByTestId("party-suggestion").nth(2).waitFor(QUICK);
        }
        // Both sides: the end of the Prep section near the top, so the slot right after it fills the frame.
        const prep = page.locator("#prep");
        await prep.getByRole("list", { name: "Prep checklist" }).locator(":scope > li").last().waitFor(QUICK);
        const y = await prep.evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY - 150);
        await page.evaluate((top) => window.scrollTo(0, top), y);
      },
    },
  ],
};

const PHASE_5C_DJ = {
  labels: {
    before: "Before — Phase 5b (mock mode)",
    after: "After — Phase 5c (mock mode)",
  },
  scenes: [
    {
      id: "perform-requests",
      title: "Perform mode takes guest requests: the Requests tab (header button with the waiting count, or R) with the request link and its QR, each request scored against now playing and the rest of the set with its best slot; Accept slots it in there; the crowd’s 🔥 ❄️ 🙌 on a live meter under up next",
      viewport: "desktop",
      beforeOnce: "Phase 5b: Perform mode at the same moment (19 min in, Overtime playing) — no requests, no reaction meter; R does nothing",
      rows: [
        {
          label: "The Requests tab, three guests waiting: scored best first (fits now / fits later / tricky), each with its mix badge out of Overtime and its best slot",
          async steps(page) {
            const mode = await performSet(page, [0, 5.5, 11, 16.5]);
            await performClock(page, mode, 19.25);
            const token = await openRequests(page);
            if (!token) return;
            await guestSends(page, token, "Quay Lights", { name: "Ana", message: "It’s my birthday!", device: "scene-guest-1" });
            await guestSends(page, token, "Garage Gospel", { name: "Marcus", device: "scene-guest-2" });
            await guestSends(page, token, "Ngiyabonga", { name: "Thandi", message: "For the Durban crew", device: "scene-guest-3" });
            await page.getByTestId("guest-request").nth(2).waitFor({ timeout: 10_000 });
          },
        },
        {
          label: "After Accept on the best fit: it’s up next with its Request pill (Ana), the header’s count went down, and the room’s taps on Overtime fill the meter",
          async steps(page) {
            const mode = await performSet(page, [0, 5.5, 11, 16.5]);
            await performClock(page, mode, 19.25);
            const token = await openRequests(page);
            if (!token) return;
            await guestSends(page, token, "Quay Lights", { name: "Ana", message: "It’s my birthday!", device: "scene-guest-1" });
            await guestSends(page, token, "Garage Gospel", { name: "Marcus", device: "scene-guest-2" });
            await page.getByTestId("guest-request").nth(1).waitFor({ timeout: 10_000 });
            await page.getByTestId("guest-request").first().getByRole("button", { name: /^Accept/ }).click(QUICK);
            await page.getByRole("button", { name: "Close the panel" }).click(QUICK);
            await page.getByRole("button", { name: "Dismiss", exact: true }).click(QUICK).catch(() => undefined);
            for (const [i, counts] of [{ fire: 5, ice: 0, hands: 3 }, { fire: 5, ice: 1, hands: 2 }, { fire: 4, ice: 0, hands: 2 }, { fire: 3, ice: 0, hands: 1 }].entries()) await guestTaps(page, token, counts, `scene-guest-${i}`);
            await mode.locator("[data-testid=reaction-meter][data-total='26']").waitFor({ timeout: 10_000 });
            await mode.getByTestId("request-pill").waitFor(QUICK);
          },
        },
      ],
    },
    {
      id: "chill-phone",
      title: "Chill mode, new on the /perform launcher (Start Chill mode): on a phone, the visualizer on the playing preview with now playing, Play/Pause and Skip; below, the request QR for guests, the queue with each blend (an accepted request labelled with the guest), the fits for what’s playing, rolling recommendations, and the crowd meter",
      viewport: "mobile",
      keepScroll: true,
      beforeOnce: "Phase 5b: the /perform launcher on Blue Light Friday on a phone — Start Perform mode and Open crowd screen, no Chill mode (?mode=chill is ignored)",
      rows: [
        {
          label: "The first screen: the Camelot ring on the playing preview (Tension Wire, 4A), now playing with its progress, Play/Pause and Skip",
          async steps(page) {
            await performPage(page);
            await launcherOnGig(page);
            const start = page.getByRole("button", { name: "Start Chill mode" });
            if (!(await start.isVisible().catch(() => false))) return scrollTo(page, page.getByRole("button", { name: "Start Perform mode" }), 300);
            await start.click(QUICK);
            const mode = page.getByRole("dialog", { name: /^Chill mode/ });
            await mode.locator("[data-testid=chill-now-playing][data-status=playing]").waitFor({ timeout: 20_000 });
            await mode.locator("[data-testid=log-status][data-log=saved]").waitFor(QUICK);
            await page.waitForTimeout(3000);
          },
        },
        {
          label: "Scrolled down, requests open: the QR, Ana’s accepted request queued at its best slot (Request · Ana), the fits for what’s playing with rolling on",
          async steps(page) {
            await performPage(page);
            await launcherOnGig(page);
            const start = page.getByRole("button", { name: "Start Chill mode" });
            if (!(await start.isVisible().catch(() => false))) return;
            await start.click(QUICK);
            const mode = page.getByRole("dialog", { name: /^Chill mode/ });
            await mode.locator("[data-testid=chill-now-playing][data-status=playing]").waitFor({ timeout: 20_000 });
            await mode.locator("[data-testid=log-status][data-log=saved]").waitFor(QUICK);
            await mode.getByRole("button", { name: "Open requests" }).click(QUICK);
            const token = new URL(await mode.getByTestId("request-url").textContent(QUICK)).pathname.split("/").pop();
            await guestSends(page, token, "Low End Theory Club", { name: "Ana", device: "scene-guest-1" });
            await mode.getByRole("button", { name: "Accept Low End Theory Club" }).click({ timeout: 10_000 });
            await mode.getByTestId("chill-fits").locator(":scope > li").first().waitFor({ timeout: 20_000 });
            await mode.getByTestId("request-qr").evaluate((el) => el.scrollIntoView({ block: "start" }));
            await page.waitForTimeout(500);
          },
        },
      ],
    },
  ],
};

/**
 * Phase 6a: the post-set review, `/review`, the status flow and the taste
 * feed, against the PR's base, Phase 5 (`--base-dir=/home/murmur/wt-phase6-before`
 * at `origin/murmur/phase-5-perform`). The review page and `/review` are new
 * routes, so they share one composite with one before (Phase 5's 404 there)
 * — separate pairs would repeat the same 404 (no look-alikes). The set is
 * played the same way on both sides: Blue Light Friday's UKG Peak Hour, a
 * guest's request accepted, the room's taps, an off-plan pick, a skip, ended
 * at 32 minutes (`playedSet`).
 */
async function playedSet(page) {
  const mode = await performSet(page, [0]);
  const token = await openRequests(page);
  if (token) {
    await guestSends(page, token, "Say It Twice", { name: "Ana", device: "scene6-guest-0" });
    await page.getByRole("button", { name: "Accept Say It Twice" }).click({ timeout: 15_000 });
    for (const [i, counts] of [{ fire: 3, ice: 1, hands: 1 }].entries()) await guestTaps(page, token, counts, `scene6-tap-${i}`);
    await page.getByRole("button", { name: "Close the panel" }).click(QUICK);
  }
  await performAt(page, 6);
  await mode.getByRole("button", { name: "Next", exact: true }).click(QUICK);
  if (token) for (const [i, counts] of [{ fire: 5, ice: 0, hands: 4 }, { fire: 4, ice: 0, hands: 2 }].entries()) await guestTaps(page, token, counts, `scene6-tap-a${i}`);
  await performAt(page, 10);
  await page.keyboard.press("o");
  const offPlan = page.getByRole("dialog", { name: "Off-plan: best for right now" });
  await offPlan.getByRole("list", { name: "Off-plan picks" }).getByRole("listitem").first().getByRole("button", { name: "Play next" }).click(QUICK);
  await offPlan.waitFor({ state: "hidden" });
  for (const minute of [12, 18, 24]) {
    await performAt(page, minute);
    await mode.getByRole("button", { name: "Next", exact: true }).click(QUICK);
    if (token && minute === 18) await guestTaps(page, token, { fire: 1, ice: 4, hands: 0 }, "scene6-tap-cold");
  }
  await mode.getByRole("button", { name: "Skip it" }).click(QUICK);
  await performAt(page, 26);
  await mode.getByRole("button", { name: "Next", exact: true }).click(QUICK);
  await performAt(page, 32);
  await mode.getByRole("button", { name: "End set" }).click(QUICK);
  await mode.getByRole("button", { name: "Tap again to end" }).click(QUICK);
  await mode.getByRole("region", { name: "Set done" }).waitFor(QUICK);
  await page.locator("[data-testid=log-status][data-log=saved]").waitFor(QUICK);
  return mode;
}

/** The played set's review page (on Phase 5: the same route, its 404). */
async function reviewOfPlayedSet(page) {
  const mode = await playedSet(page).catch(() => null);
  const clientId = await page.evaluate(() => localStorage.getItem("dj-companion-client-id"));
  const { gigs = [] } = await (await page.request.get("/api/gigs", { headers: { "x-client-id": clientId } })).json();
  const gig = gigs.find((g) => g.name === "Blue Light Friday");
  void mode;
  await page.goto(`/gigs/${gig?.id ?? "00000000-0000-4000-8000-000000000000"}/review`);
  await page.getByRole("heading", { name: "Planned vs played" }).waitFor(QUICK).catch(() => undefined);
}

const sectionClip = (selector, pad = 16) => async (page) => {
  const box = await page.locator(selector).boundingBox();
  if (!box) return undefined;
  return { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: box.width + pad * 2, height: box.height + pad * 2 };
};

async function showSection(page, selector) {
  const section = page.locator(selector);
  if (!(await section.isVisible().catch(() => false))) return;
  await scrollTo(page, section, 24);
}

const PHASE_6A = {
  labels: {
    before: "Before — Phase 5 (mock mode)",
    after: "After — Phase 6a (mock mode)",
  },
  scenes: [
    {
      id: "review-pages",
      title: "New post-set review, built from the perform log: /gigs/<id>/review (the set in numbers, planned vs played timelines, transitions with their badges, the key journey on the glowing wheel, BPM and energy planned vs actual, the crowd, requests taken, rate 1–5 + notes) and /review (insight cards from every set played + the played gigs)",
      viewport: "desktop",
      beforeOnce: "Phase 5: /gigs/<id>/review and /review don’t exist (the app’s 404); a set ended in Perform mode had nowhere to be looked back on",
      keepScroll: true,
      rows: [
        {
          label: "/gigs/<id>/review, top: 32:00 played vs the plan’s 40:55, 6 tracks of 8 planned, 1 off-plan, Ana’s request, 25 crowd taps; planned vs played on one clock (lines join each planned track to where it played, hatched = skipped or not reached, amber = off-plan, green = request)",
          steps: (page) => reviewOfPlayedSet(page),
        },
        {
          label: "Key journey on the glowing Camelot wheel, stepped to the end: the path through every played key, the last move lit (purple → blue) with its relation, and the moves summed up (animated on arrival; still with reduced motion)",
          async steps(page) {
            await reviewOfPlayedSet(page);
            const slider = page.getByRole("slider", { name: "Step through the key journey" });
            if (await slider.isVisible().catch(() => false)) await slider.press("End");
            await showSection(page, "#keys");
          },
          clip: sectionClip("#keys"),
        },
        {
          label: "BPM and energy, planned (dashed) vs actual: the colour language on the played line (blue building, red peak, purple comedown), nodes cool → warm by energy, and when each peak landed",
          async steps(page) {
            await reviewOfPlayedSet(page);
            await showSection(page, "#curves");
          },
          clip: sectionClip("#curves"),
        },
        {
          label: "Every transition with its multi-factor badge and how it came about — as planned, swapped in, off-plan (with the planned mix it replaced), a guest request — and the crowd’s taps on the track it went into",
          async steps(page) {
            await reviewOfPlayedSet(page);
            await showSection(page, "#transitions");
          },
          clip: sectionClip("#transitions"),
        },
        {
          label: "The crowd’s 🔥 ❄️ 🙌 per track and the transitions that got the biggest response; the requests taken (Ana’s, with its fit score and whether it was played)",
          async steps(page) {
            await reviewOfPlayedSet(page);
            await showSection(page, "#crowd");
          },
          clip: async (page) => {
            const [a, b] = [await page.locator("#crowd").boundingBox(), await page.locator("#requests").boundingBox()];
            if (!a || !b) return undefined;
            return { x: a.x - 16, y: a.y - 16, width: b.x + b.width - a.x + 32, height: Math.max(a.height, b.height) + 32 };
          },
        },
        {
          label: "Rate the set: 4 stars and a note, saved — the gig moves to Review (Update review from then on)",
          async steps(page) {
            await reviewOfPlayedSet(page);
            const rate = page.getByRole("radio", { name: "4 stars" });
            if (await rate.isVisible().catch(() => false)) {
              await rate.click(QUICK);
              await page.getByLabel("Notes").fill("UKG run landed. Pull the peak a track earlier next time; the off-plan pick saved the middle.");
              await page.getByRole("button", { name: "Save review" }).click(QUICK);
              await page.getByRole("button", { name: "Update review" }).waitFor(QUICK);
              // The "Review saved" toast would sit over the frame's edge (the frozen clock keeps it up).
              await page.getByRole("button", { name: "Dismiss" }).click(QUICK).catch(() => undefined);
              await page.getByText("Review saved").waitFor({ state: "hidden", timeout: 3000 }).catch(() => undefined);
            }
            await showSection(page, "#rate");
          },
          clip: sectionClip("#rate"),
        },
        {
          label: "/review: insight cards from every set played (the demo’s past gigs + this one) — clear vs early reads, each with its sample — and the played gigs, rated or waiting for a review",
          async steps(page) {
            await reviewOfPlayedSet(page);
            await page.goto("/review");
            await page.getByRole("list", { name: "Insights" }).waitFor(QUICK).catch(() => undefined);
          },
          clip: sectionClip("section[aria-labelledby=insights-title]"),
        },
      ],
    },
    {
      id: "set-done-gig-stage",
      title: "The status flow: ending a set in Perform mode moves its gig to played and Set done offers “Review the set”; the gig page’s Stage card gains “Mark as played” (no Perform-mode log) and, once played, “Review the set”",
      viewport: "desktop",
      rows: [
        {
          label: "Perform mode, Set done after the same 32-minute set",
          steps: (page) => playedSet(page).then(() => undefined),
        },
        {
          label: "Blue Light Friday’s Stage card after that set (Phase 5: still Plan; Phase 6a: Perform, with Review the set)",
          async steps(page) {
            await playedSet(page).catch(() => undefined);
            await openGig(page, "Blue Light Friday");
          },
          clip: sectionClip("section[aria-labelledby=gig-stage-title]", 12),
        },
        {
          label: "Rooftop Day Party (still digging): its Stage card",
          async steps(page) {
            await openGig(page, "Rooftop Day Party");
          },
          clip: sectionClip("section[aria-labelledby=gig-stage-title]", 12),
        },
      ],
    },
    {
      id: "nav-review-phone",
      title: "Review joins the nav: the phone’s bottom bar holds all five stages (Dig, Plan, Prep, Perform, Review) and the tools move to Tools; the desktop sidebar gains Review under Perform",
      viewport: "mobile",
      async steps(page) {
        await page.goto("/gigs");
        await page.getByRole("heading", { level: 1, name: "Gigs" }).waitFor(QUICK).catch(() => undefined);
      },
      // Just the bar: /gigs above it differs (the demo seed's past nights), which isn't this change.
      clip: async (page) => (await page.locator("nav").filter({ has: page.getByRole("link", { name: "Perform" }) }).last().boundingBox()) ?? undefined,
    },
    {
      id: "taste-from-sets",
      keepScroll: true,
      title: "The loop closes: saving a review feeds what your sets show into the taste profile — “From your sets” on the Taste page (home keys, tempo ramp, when you leave the plan, go-to artists as ranking weights), used by research prompts and bench ranking, cleared by Reset",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/taste");
        const clientId = await page.evaluate(() => localStorage.getItem("dj-companion-client-id"));
        const headers = { "x-client-id": clientId };
        const { gigs = [] } = await (await page.request.get("/api/gigs", { headers })).json();
        const answers = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, i % 2 ? "b" : "a"]));
        await page.request.put("/api/taste", { headers, data: { answers } });
        const played = gigs.find((g) => g.status === "played");
        if (played) await page.request.put(`/api/gigs/${played.id}/review`, { headers, data: { rating: 4, notes: "" } });
        await page.reload();
        const learned = page.locator("section[aria-labelledby=learned-title]");
        await learned.waitFor(QUICK).catch(() => undefined);
        await showSection(page, "section[aria-labelledby=learned-title]");
      },
      clip: sectionClip("section[aria-labelledby=learned-title]"),
    },
  ],
};

/**
 * Phase 6b against the same base as 6a (Phase 5). 6a already spent the 404
 * "before" on new routes, so each new page here is paired with the screen
 * that stood in for it on Phase 5, and says so: the graveyard with the Taste
 * page's learned line (the only trace an iced track left), the share pages
 * with the pool toolbar (no Share), Settings with the sidebar's Tools
 * (no Settings). The list menus are true same-scene pairs.
 */
const visitorHeaders = async (page) => ({ "x-client-id": await page.evaluate(() => localStorage.getItem("dj-companion-client-id")) });

async function gigId(page, name) {
  const { gigs = [] } = await (await page.request.get("/api/gigs", { headers: await visitorHeaders(page) })).json();
  return gigs.find((g) => g.name === name)?.id ?? null;
}

/** Ices the sixth track of Blue Light Friday's pool through the API (both sides), so the night has something buried. */
async function iceOnePoolTrack(page) {
  await page.goto("/gigs");
  const headers = await visitorHeaders(page);
  const id = await gigId(page, "Blue Light Friday");
  const { dig } = await (await page.request.get(`/api/gigs/${id}`, { headers })).json();
  const track = dig?.pool?.[5];
  if (track) await page.request.post(`/api/gigs/${id}/pool/${track.id}/react`, { headers, data: { reaction: "ice" } });
}

/** A clip kept inside the 1440 × 900 viewport. */
const fitClip = ({ x, y, width, height }) => {
  const [left, top] = [Math.max(0, x), Math.max(0, y)];
  const clip = { x: left, y: top, width: Math.min(width - (left - x), 1440 - left), height: Math.min(height - (top - y), 900 - top) };
  return clip.width > 0 && clip.height > 0 ? clip : undefined;
};

/** /review/graveyard, or on Phase 5 (a 404 there) the Taste page's learned signals — after the quiz, so the page shows them. */
async function graveyardOrTrace(page) {
  await iceOnePoolTrack(page);
  const answers = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, i % 2 ? "b" : "a"]));
  await page.request.put("/api/taste", { headers: await visitorHeaders(page), data: { answers } });
  const res = await page.goto("/review/graveyard");
  if (res?.status() === 404) {
    await page.goto("/taste");
    await page.locator("section[aria-labelledby=learned-title]").waitFor(QUICK).catch(() => undefined);
    return false;
  }
  await page.locator("[data-plot]").first().waitFor(QUICK).catch(() => undefined);
  return true;
}

async function poolToolbar(page) {
  await openGig(page, "Blue Light Friday");
  const pool = page.getByRole("heading", { name: /Track pool/ });
  await pool.waitFor(QUICK).catch(() => undefined);
  await scrollTo(page, pool, 120);
}

async function sharedPage(page, name, scope, mixUrl) {
  await page.goto("/gigs");
  const headers = await visitorHeaders(page);
  const id = await gigId(page, name);
  if (mixUrl) await page.request.patch(`/api/gigs/${id}`, { headers, data: { mix_url: mixUrl } });
  const res = await page.request.post(`/api/gigs/${id}/share?scope=${scope}`, { headers, data: {} });
  const { path } = res.ok() ? await res.json() : {};
  await page.goto(path ?? "/");
  await page.getByRole("heading", { level: 1, name }).waitFor(QUICK).catch(() => undefined);
}

/** Connects Spotify through the mock consent page; false on a base without the Settings card (Phase 6). */
async function connectSpotify(page) {
  await page.goto("/settings");
  const connect = page.getByTestId("spotify-connection").getByRole("link", { name: "Connect Spotify" });
  if (!(await connect.waitFor({ timeout: 5000 }).then(() => true, () => false))) return false;
  await connect.click(QUICK);
  await page.getByRole("link", { name: "Agree" }).click(QUICK);
  await page.waitForURL((url) => url.pathname === "/settings" && !url.search.includes("spotify="), QUICK);
  await page.getByTestId("spotify-connected").waitFor(QUICK);
  return true;
}

/** Syncs Last.fm "djkyn" (12 months) into the taste profile through the API (a 404 on Phase 6). */
async function lastfmSync(page) {
  const clientId = await page.evaluate(() => localStorage.getItem("dj-companion-client-id"));
  await page.request.post("/api/taste/listening", { headers: { "x-client-id": clientId }, data: { source: "lastfm", username: "djkyn", period: "12month" } });
}

const PHASE_7A = {
  labels: {
    before: "Before — Phase 6 (mock mode)",
    after: "After — Phase 7a (mock mode)",
  },
  scenes: [
    {
      id: "settings-connections",
      title: "Settings gets listening connections: Spotify (authorization code + PKCE behind SPOTIFY_OAUTH; connected as the mock DJ, Update top artists, Disconnect, the Personal-tier allow-list note) and Last.fm (a username’s top artists for a period), above Backup & restore",
      viewport: "desktop",
      async steps(page) {
        await connectSpotify(page);
        const card = page.getByTestId("lastfm-connection");
        if (await card.waitFor({ timeout: 3000 }).then(() => true, () => false)) {
          await card.getByLabel("Last.fm username").fill("djkyn");
          await card.getByRole("button", { name: "Save" }).click(QUICK);
          await card.getByTestId("lastfm-synced").waitFor(QUICK);
        }
        await page.goto("/settings");
        await page.getByTestId("spotify-connected").waitFor({ timeout: 5000 }).catch(() => undefined);
      },
    },
    {
      id: "search-recently-played",
      keepScroll: true,
      title: "Recently played fills the empty search box once Spotify is connected (before: the box asked /api/spotify/recently-played on every focus and got a 401 — nothing opened, one console error each time)",
      viewport: "desktop",
      async steps(page, h) {
        await connectSpotify(page);
        await page.goto("/");
        await h.settle(page);
        await page.getByRole("textbox", { name: /^Search for / }).first().click(QUICK);
        await page.getByRole("listbox", { name: "Recently played tracks" }).waitFor({ timeout: 5000 }).catch(() => undefined);
      },
      clip: async (page) => {
        const box = await page.getByRole("textbox", { name: /^Search for / }).first().boundingBox();
        return box ? fitClip({ x: box.x - 72, y: box.y - 72, width: box.width + 144, height: 560 }) : undefined;
      },
    },
    {
      id: "export-spotify",
      keepScroll: true,
      title: "The export dialog gets a Spotify target: “Send to Spotify” makes the set a public playlist on the DJ’s account (step one of Spotify → Soundiiz → Beatport), 100 tracks per request, with an Open in Spotify link (any track without a Spotify id is listed under it; this set has none)",
      viewport: "desktop",
      async steps(page) {
        await connectSpotify(page);
        await seedPlannerSet(page, "eight");
        await page.mouse.move(700, 5);
        await page.getByRole("button", { name: "Export", exact: true }).click(QUICK);
        const dialog = page.getByRole("dialog", { name: /^Export / });
        await dialog.getByRole("heading", { name: /^Export / }).waitFor(QUICK);
        const target = dialog.getByTestId("spotify-export");
        if (await target.waitFor({ timeout: 4000 }).then(() => true, () => false)) {
          await target.getByRole("button", { name: /^Spotify playlist/ }).click(QUICK);
          await target.getByTestId("spotify-export-result").waitFor(QUICK);
          await page.getByRole("button", { name: "Dismiss" }).first().click(QUICK).catch(() => undefined);
        }
        await dialog.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      },
      clip: async (page) => {
        const box = await page.getByRole("dialog", { name: /^Export / }).boundingBox();
        return box ? fitClip({ x: box.x - 16, y: box.y - 16, width: box.width + 32, height: box.height + 32 }) : undefined;
      },
    },
    {
      id: "taste-listening",
      keepScroll: true,
      title: "The Taste page’s learned signals get “From your listening”: Spotify top artists (synced on connect; genres from /me/top/artists, Last.fm tags where Spotify has none) and a Last.fm user’s top artists, each labelled with its source and period, removable; they lean research and the bench toward those artists and genres",
      viewport: "desktop",
      async steps(page) {
        await seedTaste(page);
        await connectSpotify(page);
        await lastfmSync(page);
        await page.goto("/taste");
        const sets = page.getByRole("group", { name: "From your sets" });
        await sets.waitFor(QUICK);
        await page.getByTestId("listening-lastfm").waitFor({ timeout: 4000 }).catch(() => undefined);
        await scrollTo(page, sets, 120);
      },
      clip: async (page) => {
        const box = await page.locator("section[aria-labelledby=learned-title]").boundingBox();
        return box ? fitClip({ x: box.x - 16, y: box.y - 16, width: box.width + 32, height: box.height + 32 }) : undefined;
      },
    },
  ],
};

/**
 * Phase 7b (base: Phase 6 in mock mode, /home/murmur/wt-phase7-before).
 * Distinct from 7a's pairs: the account scene is the phone layout of the
 * Account card's claim preview (7a's Settings pair was the desktop page top),
 * the buy-list note is a tight crop of the export dialog's buy list (7a's was
 * the Spotify target at the dialog's foot). On Phase 6 the account and
 * festival steps find nothing and the shot shows the same route as it was.
 */
const PHASE_7B = {
  labels: {
    before: "Before — Phase 6 (mock mode)",
    after: "After — Phase 7b (mock mode)",
  },
  scenes: [
    {
      id: "account-claim-preview",
      keepScroll: true,
      title: "Settings gets an optional Account (Supabase Auth behind ACCOUNTS; mock Auth here): after the emailed sign-in link, a preview of what this browser holds and an explicit confirm before the one-time claim — a later device merges or switches instead; guest mode is explained and keeps working",
      viewport: "mobile",
      async steps(page) {
        await page.goto("/settings");
        const card = page.getByTestId("account-card");
        if (!(await card.waitFor({ timeout: 5000 }).then(() => true, () => false))) return;
        await card.getByLabel("Email").fill("dj.kyn@example.com");
        await card.getByRole("button", { name: "Email me a sign-in link" }).click(QUICK);
        await card.getByTestId("account-mock-link").click(QUICK);
        const step = card.getByTestId("account-step-claim");
        await step.waitFor(QUICK);
        await step.getByRole("button", { name: "Claim this browser’s data" }).click(QUICK);
        await step.getByTestId("account-confirm").waitFor(QUICK);
        await page.getByRole("button", { name: "Dismiss" }).first().click(QUICK).catch(() => undefined);
        await scrollTo(page, page.getByTestId("account-signed-in"), 12);
      },
    },
    {
      id: "pool-link-outs",
      keepScroll: true,
      title: "Pool rows get SoundCloud and Hypeddit link-outs where research found the track’s page (checked hosts only, opens in a new tab — link out, never download); the same pills show on Set Planner rows of a gig’s set, the review’s transitions and the shared pool page",
      viewport: "desktop",
      async steps(page) {
        await openGig(page, "Blue Light Friday");
        const rows = poolRows(page);
        await rows.nth(29).waitFor(QUICK);
        await page.mouse.move(700, 5);
        await scrollTo(page, rows.nth(26), 220);
      },
      // Rows 27–30 of the seeded pool: three of them cite a SoundCloud or Hypeddit page in mock research.
      clip: async (page) => {
        const rows = poolRows(page);
        const [first, last] = [await rows.nth(26).boundingBox(), await rows.nth(29).boundingBox()];
        return first && last ? fitClip({ x: first.x - 16, y: first.y - 16, width: first.width + 32, height: last.y + last.height - first.y + 32 }) : undefined;
      },
    },
    {
      id: "buy-list-limit",
      keepScroll: true,
      title: "The buy list says why it’s search links: Beatport has no public API that lets other apps add to a cart or wishlist, so each track links to a Beatport search (same note in Prep’s library panel and the buy-list page; the Beatport cart/wishlist is the phases 10–18 track’s Phase 15)",
      viewport: "desktop",
      async steps(page) {
        await seedPlannerSet(page, "eight");
        await page.mouse.move(700, 5);
        await page.getByRole("button", { name: "Export", exact: true }).click(QUICK);
        const dialog = page.getByRole("dialog", { name: /^Export / });
        await dialog.getByRole("heading", { name: /^Export / }).waitFor(QUICK);
        await dialog.getByText(/No library scan yet/).waitFor(QUICK);
      },
      clip: async (page) => {
        const dialog = page.getByRole("dialog", { name: /^Export / });
        const box = await dialog.boundingBox();
        const list = await dialog.getByRole("button", { name: /^Buy list/ }).first().locator("xpath=ancestor::ul[1]").boundingBox();
        const note = await dialog.getByText(/No library scan yet/).boundingBox();
        return box && list && note ? fitClip({ x: box.x, y: list.y - 6, width: box.width, height: note.y + note.height - list.y + 22 }) : undefined;
      },
    },
    {
      id: "festival-match",
      keepScroll: true,
      title: "New: Festival Match (/festival, in Tools) — paste a lineup (or look up a festival page through Perplexity research) and every act lands in must-see / maybe / skip with plain-English reasons and a confidence, from your taste profile, listening, played sets, crowd reactions, never/always lists and Last.fm similar artists. Before: /festival was a 404",
      viewport: "desktop",
      async steps(page) {
        await seedTaste(page);
        await lastfmSync(page);
        await page.goto("/festival");
        const example = page.getByRole("button", { name: "Try an example" });
        if (!(await example.waitFor({ timeout: 5000 }).then(() => true, () => false))) return;
        await example.click(QUICK);
        await page.getByRole("button", { name: "Match the lineup" }).click(QUICK);
        const results = page.getByTestId("festival-results");
        await results.waitFor({ timeout: 20000 });
        await page.mouse.move(700, 5);
        await scrollTo(page, results, 24);
      },
    },
  ],
};

const PHASE_6B = {
  labels: {
    before: "Before — Phase 5 (mock mode)",
    after: "After — Phase 6b (mock mode)",
  },
  scenes: [
    {
      id: "graveyard",
      title: "New track graveyard (/review/graveyard): the never-play and always-play lists, then every track iced in Dig, skipped at the decks or left unplayed in a pool, as headstones in three plots — covers faded until hovered, a ground fog that holds still with reduced motion — each a “Bring back” away (clear the ice, always play, add to an upcoming gig’s pool) or laid to rest",
      viewport: "desktop",
      beforeOnce: "Phase 5 has no graveyard: an iced track left only a “🧊 Less like …” line among the Taste page’s learned signals; skipped and never-played tracks left nothing, and nothing could be brought back",
      rows: [
        {
          label: "/review/graveyard: the two lists (empty until you mark a track) and the plots — the Blue Light Friday track iced for this shot plus the demo’s past nights",
          async steps(page) {
            if (!(await graveyardOrTrace(page))) await showSection(page, "section[aria-labelledby=learned-title]");
          },
          clip: async (page) => ((await page.locator("[data-plot]").count()) > 0 ? undefined : sectionClip("section[aria-labelledby=learned-title]")(page)),
        },
        {
          label: "“Bring back” on the track iced for this shot: clear the ice, always play, into an upcoming gig’s pool, or lay it to rest on the never-play list",
          async steps(page) {
            // Same visitor as the first row: the track is already iced.
            await page.goto("/review/graveyard");
            const plot = page.locator("[data-plot=iced]");
            await plot.getByRole("button", { name: /^Bring back/ }).first().click(QUICK);
            await page.getByRole("menu").waitFor(QUICK);
          },
        },
      ],
    },
    {
      id: "list-menus",
      keepScroll: true,
      title: "Never-play / always-play on the track cards: a list menu (⋮, or the list’s ∞ / ⊘ once marked) on pool and bench rows, set rows, Perform mode’s now playing and up next, and the review’s transitions — one shared list, so a mark anywhere shows everywhere; research, the bench and recommendations steer by it",
      viewport: "desktop",
      rows: [
        {
          label: "Blue Light Friday’s pool rows (after: a list menu on every row — open on Glasshouse; Low Tide Signals marked never-play ⊘)",
          async steps(page) {
            await poolToolbar(page);
            const rows = page.locator("[data-track-id]");
            await rows.first().waitFor(QUICK);
            const menu = (i) => rows.nth(i).getByRole("button", { name: /^Track lists for/ }).filter({ visible: true });
            const marking = (await menu(0).count()) > 0;
            if (marking) {
              await menu(0).click(QUICK);
              await page.getByRole("menuitemradio", { name: /Never play again/ }).click(QUICK);
              await rows.first().locator("[data-mark=never]").filter({ visible: true }).waitFor(QUICK);
              await page.getByRole("button", { name: "Dismiss" }).first().click(QUICK).catch(() => undefined);
            }
            await scrollTo(page, rows.first(), 140);
            if (marking) {
              await menu(1).click(QUICK);
              await page.getByRole("menu").waitFor(QUICK);
            }
          },
          clip: async (page) => {
            const rows = page.locator("[data-track-id]");
            const [first, fourth] = [await rows.nth(0).boundingBox(), await rows.nth(3).boundingBox()];
            if (!first || !fourth) return undefined;
            return fitClip({ x: first.x - 260, y: first.y - 16, width: first.width + 276, height: fourth.y + fourth.height - first.y + 32 });
          },
        },
        {
          label: "Perform mode’s now playing and up next (after: now playing marked always-play ∞; the list menu ⋮ next to “Skip it”)",
          async steps(page) {
            const mode = await performSet(page, [0]);
            const marker = mode.getByRole("region", { name: "Now playing" }).getByRole("button", { name: /^Track lists for/ });
            if ((await marker.count()) > 0) {
              await marker.click(QUICK);
              await page.getByRole("menuitemradio", { name: /Always play/ }).click(QUICK);
              await page.getByRole("button", { name: "Dismiss" }).first().click(QUICK).catch(() => undefined);
            }
          },
          clip: async (page) => {
            const [now, next] = [await page.getByRole("region", { name: "Now playing" }).boundingBox(), await page.getByRole("region", { name: "Up next" }).boundingBox()];
            if (!now || !next) return undefined;
            const x = Math.min(now.x, next.x) - 12;
            const y = Math.min(now.y, next.y) - 12;
            return fitClip({ x, y, width: Math.max(now.x + now.width, next.x + next.width) - x + 12, height: Math.max(now.y + now.height, next.y + next.height) - y + 12 });
          },
        },
      ],
    },
    {
      id: "share-pages",
      keepScroll: true,
      title: "Sharing with other DJs: a Share button on the pool toolbar (the read-only pool link) and the review’s “Share the tracklist” card — new public pages /s/<token> (the pool, no brief) and /t/<token> (the played set 1001Tracklists-style: timestamps, covers, BPM, Camelot + key, the mix badge into each track, the SoundCloud/Mixcloud player loaded only on press), one column on a phone",
      viewport: "desktop",
      beforeOnce: "Phase 5: the pool toolbar has Sort and Transitions but no Share, and a played set has no page of its own — nothing to send another DJ",
      rows: [
        {
          label: "The pool toolbar’s Share: the read-only link with copy, open, new link and turn off",
          async steps(page) {
            await poolToolbar(page);
            const share = page.getByRole("button", { name: "Share", exact: true });
            if (await share.isVisible().catch(() => false)) {
              await share.click(QUICK);
              const popover = page.getByRole("dialog", { name: "Read-only pool link" });
              await popover.getByRole("button", { name: "Share the pool" }).click(QUICK);
              await popover.getByTestId("share-pool-url").waitFor(QUICK);
            }
          },
          clip: async (page) => {
            const head = await page.getByRole("heading", { name: /Track pool/ }).boundingBox();
            if (!head) return undefined;
            return fitClip({ x: head.x - 24, y: head.y - 24, width: 900, height: 360 });
          },
        },
        {
          label: "/s/<token>: the pool as a stranger sees it (no brief, no edit)",
          steps: (page) => sharedPage(page, "Blue Light Friday", "pool"),
        },
        {
          label: "/t/<token>: Sunset Terrace’s played set with its SoundCloud mix (player behind a play button)",
          steps: (page) => sharedPage(page, "Sunset Terrace", "tracklist", "https://soundcloud.com/djkyn/sunset-terrace-live"),
        },
        {
          label: "/t/<token> on a phone (390 × 844): one column",
          async steps(page) {
            await page.setViewportSize({ width: 390, height: 844 });
            await sharedPage(page, "Sunset Terrace", "tracklist");
          },
        },
      ],
    },
    {
      id: "settings-backup",
      title: "Backup & restore: Settings joins the Tools (the phone’s Tools sheet and the sidebar) with a Backup & restore card — download everything as one file, restore a file or a backup link (merge, or replace after a confirmation), and a rotatable backup link for another browser",
      viewport: "desktop",
      beforeOnce: "Phase 5: the phone’s Tools sheet ends at Taste — no Settings, no backup; a visitor’s gigs, sets, logs and taste lived in one browser’s id",
      rows: [
        {
          label: "The phone’s Tools sheet (390 × 844) gains Settings",
          async steps(page) {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.goto("/gigs");
            await page.getByRole("heading", { level: 1, name: "Gigs" }).waitFor(QUICK).catch(() => undefined);
            await page.getByRole("button", { name: "Tools" }).click(QUICK);
            await page.getByRole("dialog", { name: "Tools" }).waitFor(QUICK);
          },
          clip: async (page) => {
            const sheet = await page.getByRole("dialog", { name: "Tools" }).boundingBox();
            return sheet ? { x: sheet.x - 12, y: sheet.y - 12, width: sheet.width + 24, height: sheet.height + 24 } : undefined;
          },
        },
        {
          label: "/settings: Backup & restore with a backup link made",
          async steps(page) {
            await page.goto("/settings");
            const make = page.getByRole("button", { name: "Make a backup link" });
            await make.waitFor(QUICK).catch(() => undefined);
            if (await make.isVisible().catch(() => false)) {
              await make.click(QUICK);
              await page.getByTestId("backup-url").waitFor(QUICK).catch(() => undefined);
            }
          },
        },
      ],
    },
  ],
};

/** Phase 8a: pipeline reliability (slow lookups, rate-limited search). The base is Phase 7 in mock mode. */
const PHASE_8A = {
  labels: {
    before: "Before — Phase 7 (mock mode)",
    after: "After — Phase 8a (mock mode)",
  },
  scenes: [
    {
      id: "still-analyzing",
      live: true,
      title: "A slow first lookup no longer looks stuck: 4 s in, Compatibility’s loading card says “Still analyzing…” and that first lookups can take up to 12 seconds (the server now waits 11 s instead of 6 before answering with what it has; the browser gives up at 12 s). Both halves: the same two tracks, 5 s after the second pick, with every features lookup held for 9 s",
      viewport: "desktop",
      async steps(page, h) {
        await page.route("**/api/spotify/features", async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 9000));
          await route.continue().catch(() => undefined);
        });
        await page.goto("/");
        await h.settle(page);
        await h.pickTrack(page, "Track 1", "low tide", "Low Tide Signals");
        await h.pickTrack(page, "Track 2", "rubber floor", "Rubber Floor");
        await page.getByText("Analyzing tracks…").waitFor(QUICK);
        await page.mouse.move(5, 5);
        await page.waitForTimeout(5000);
      },
      clip: async (page) => {
        const picks = await page.getByRole("region", { name: "Track selection" }).boundingBox();
        const card = await page.getByText(/Analyzing tracks…|Still analyzing…/).locator("xpath=ancestor::div[contains(@class, 'p-12')][1]").boundingBox();
        return picks && card ? fitClip({ x: Math.min(picks.x, card.x) - 16, y: picks.y - 16, width: Math.max(picks.width, card.width) + 32, height: card.y + card.height - picks.y + 32 }) : undefined;
      },
    },
    {
      id: "search-rate-limited",
      live: true,
      title: "A rate-limited search says so instead of “No tracks found”: Spotify search answers 429 (`Retry-After: 9`, injected) — the box says when to try again and keeps what it showed. Typeahead now waits 800 ms after the last key and remembers answers, so far fewer searches reach Spotify",
      viewport: "desktop",
      async steps(page) {
        await page.route("**/api/spotify/search**", (route) =>
          route.fulfill({
            status: 429,
            headers: { "Retry-After": "9" },
            contentType: "application/json",
            body: JSON.stringify({ error: "Too many searches. Try again in a moment.", code: "rate_limited", retry_after_ms: 9000 }),
          })
        );
        await page.goto("/");
        const input = page.getByLabel("Search for Track 1");
        await input.click();
        await input.fill("umoya");
        await page.getByText(/Search is busy|No tracks found/).waitFor(QUICK);
        await page.waitForTimeout(300);
      },
      clip: async (page) => {
        const picks = await page.getByRole("region", { name: "Track selection" }).boundingBox();
        const notice = await page.getByText(/Search is busy|No tracks found/).first().boundingBox();
        return picks && notice ? fitClip({ x: picks.x - 16, y: picks.y - 16, width: picks.width + 32, height: Math.max(notice.y + notice.height + 40, picks.y + picks.height) - picks.y + 32 }) : undefined;
      },
    },
  ],
};

export const PHASES = {
  "phase-0": PHASE_0,
  "phase-1": PHASE_1,
  "phase-2": PHASE_2,
  "phase-3": PHASE_3,
  "phase-4": PHASE_4,
  "phase-5": PHASE_5,
  "phase-5b": PHASE_5B,
  "phase-5c": PHASE_5C,
  "phase-5c-dj": PHASE_5C_DJ,
  "phase-6a": PHASE_6A,
  "phase-6b": PHASE_6B,
  "phase-7a": PHASE_7A,
  "phase-7b": PHASE_7B,
  "phase-8a": PHASE_8A,
};
