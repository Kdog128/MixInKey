/**
 * Plan (Phase 3b) end to end in mock mode: build a set from the demo gig's
 * pool for each arc shape and open it in the Set Planner (still draggable);
 * gap filling inserts a bridge; a fatigue alert's fix moves a track (and
 * Undo puts it back, a higher threshold hides it); "Tracks that would fit
 * your set" adds with one click; a Rekordbox XML imports into a set and into
 * a gig's pool. `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage, settle } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const api = (page, path, init) =>
  page.evaluate(
    async ({ path, init }) => {
      const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", "x-client-id": localStorage.getItem("dj-companion-client-id") } });
      return res.json();
    },
    { path, init }
  );

const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("dj-companion-setlist") ?? "[]"));
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const wheel = (label) => Number.parseInt(label, 10);

/** A set row (`SetlistTrack`) from a pool track. */
const row = (t, i) => ({
  spotify_id: t.spotify_id,
  position: i + 1,
  name: t.title,
  artist: t.artist,
  album: t.album ?? "",
  image: t.artwork_url,
  bpm: t.bpm,
  original_bpm: t.bpm,
  musical_key: t.musical_key,
  camelot_label: t.camelot,
  duration_ms: t.duration_ms ?? 0,
});

async function open(key, viewport = "desktop") {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-plan:${key}`) });
  await page.goto("/gigs");
  const { gigs } = await api(page, "/api/gigs");
  const friday = gigs.find((g) => g.name === "Blue Light Friday");
  const rooftop = gigs.find((g) => g.name === "Rooftop Day Party");
  const { dig } = await api(page, `/api/gigs/${friday.id}`);
  return { context, page, friday, rooftop, pool: dig.pool, bench: dig.bench };
}

/** Opens the planner with `rows` as the working set, linked to `gig`. */
async function plannerWith(page, rows, gig) {
  await page.evaluate(
    ({ rows, gig }) => {
      localStorage.setItem("dj-companion-setlist", JSON.stringify(rows));
      localStorage.setItem("dj-companion-setlist-gig", JSON.stringify({ id: gig.id, name: gig.name }));
    },
    { rows, gig }
  );
  await page.goto("/setlist");
  // Headless Chromium parks the mouse over the sidebar, which expands on hover; move it off.
  await page.mouse.move(700, 5);
  await page.getByRole("link", { name: gig.name }).waitFor();
  await settle(page);
}

async function buildFromGig(page, gig, shape, configure) {
  await page.goto(`/gigs/${gig.id}`);
  await page.mouse.move(700, 5);
  const card = page.getByRole("region", { name: /Build a (starting )?set/ });
  await card.waitFor();
  await card.getByRole("radio", { name: "tracks" }).click();
  await card.getByRole("button", { name: "10 tracks" }).click();
  await card.getByRole("radio", { name: shape }).click();
  if (configure) await configure(card);
  await card.getByRole("button", { name: /^Build the (starting )?set$/ }).click();
  await card.getByText(/^10 tracks · /).waitFor();
  await card.getByRole("button", { name: "Open in the Set Planner" }).click();
  await page.waitForURL(/\/setlist$/);
  await page.getByRole("link", { name: gig.name }).waitFor();
  return stored(page);
}

test("build a set from the pool for each arc shape: it opens in the Set Planner, linked to the gig, with that shape", async () => {
  const { context, page, friday } = await open("shapes");
  try {
    const shapes = {};
    shapes.slow = await buildFromGig(page, friday, /Slow burn/);
    assert.equal(shapes.slow.length, 10);
    assert.ok(mean(shapes.slow.slice(-3).map((t) => t.bpm)) - mean(shapes.slow.slice(0, 3).map((t) => t.bpm)) >= 4, "slow burn: calm start, intense end");
    assert.equal((await page.evaluate(() => JSON.parse(localStorage.getItem("dj-companion-setlist-gig")))).id, friday.id);
    await page.getByRole("button", { name: `Reorder ${shapes.slow[0].name}` }).waitFor();

    shapes.bangers = await buildFromGig(page, friday, /Bangers from minute one/);
    assert.ok(mean(shapes.bangers.slice(0, 3).map((t) => t.bpm)) >= 129, "bangers: the first three are already at peak tempo");

    shapes.peak = await buildFromGig(page, friday, /Peak in the middle/);
    const bpms = shapes.peak.map((t) => t.bpm);
    assert.ok(mean(bpms.slice(3, 7)) > mean(bpms.slice(0, 3)) + 3 && mean(bpms.slice(3, 7)) > mean(bpms.slice(7)) + 3, "peak in the middle");

    shapes.wheel = await buildFromGig(page, friday, /Around the Camelot wheel/);
    const steps = shapes.wheel.slice(1).filter((t, i) => (wheel(t.camelot_label) - wheel(shapes.wheel[i].camelot_label) + 12) % 12 === 1).length;
    assert.ok(steps >= 5, `around the wheel: ${steps} of 9 steps go one key clockwise`);

    shapes.custom = await buildFromGig(page, friday, /Custom/, async (card) => {
      // Draw a V: both ends up, the middle down.
      const points = card.getByRole("slider", { name: /Energy at point/ });
      await points.nth(0).focus();
      for (let i = 0; i < 4; i++) await page.keyboard.press("PageUp");
      await points.nth(2).focus();
      for (let i = 0; i < 5; i++) await page.keyboard.press("PageDown");
      await points.nth(4).focus();
      for (let i = 0; i < 3; i++) await page.keyboard.press("PageUp");
      assert.equal(await points.nth(2).getAttribute("aria-valuenow"), "0");
    });
    const v = shapes.custom.map((t) => t.bpm);
    assert.ok(mean(v.slice(3, 7)) < mean(v.slice(0, 3)) && mean(v.slice(3, 7)) < mean(v.slice(7)), "custom V: the middle sits lowest");

    // Still draggable in the planner: move row 1 down one place.
    const grip = page.getByRole("button", { name: `Reorder ${shapes.custom[0].name}` });
    await grip.scrollIntoViewIfNeeded();
    const box = await grip.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(x, y + i * 10);
      await page.waitForTimeout(30);
    }
    await page.mouse.up();
    await page.waitForFunction((name) => JSON.parse(localStorage.getItem("dj-companion-setlist"))[1].name === name, shapes.custom[0].name);
  } finally {
    await context.close();
  }
});

test("gap filling: a rough transition gets bridges from the pool, and one click inserts one between them", async () => {
  const { context, page, friday, pool } = await open("gap");
  try {
    const from = pool.find((t) => t.camelot === "8A" && t.bpm === 121);
    const to = pool.find((t) => t.camelot === "10A" && t.bpm === 130);
    const tail = pool.find((t) => t.camelot === "10A" && t.bpm !== 130) ?? pool.find((t) => t.camelot === "11A");
    await plannerWith(page, [from, to, tail].map(row), friday);

    const panel = page.getByRole("region", { name: /Fill the gaps/ });
    await panel.getByRole("button", { name: /#1 → #2/ }).waitFor();
    assert.equal(await panel.getByRole("button", { name: /#1 → #2/ }).getAttribute("aria-expanded"), "true");
    const bridges = panel.getByRole("list", { name: "Bridges for #1 → #2" }).getByRole("listitem");
    await bridges.first().waitFor();
    const first = await bridges.first().innerText();
    assert.match(first, /Pool|Bench/, "pool and bench candidates come first");
    await bridges.first().getByRole("button", { name: /^Insert:/ }).click();

    await page.waitForFunction(() => JSON.parse(localStorage.getItem("dj-companion-setlist")).length === 4);
    const set = await stored(page);
    assert.equal(set[0].spotify_id, from.spotify_id);
    assert.equal(set[2].spotify_id, to.spotify_id);
    assert.ok(first.includes(set[1].name), "the bridge went in between");
    await panel.waitFor({ state: "detached" });
  } finally {
    await context.close();
  }
});

test("a fatigue alert appears as a chip, its fix moves a calmer track into the run, Undo and the threshold work", async () => {
  const { context, page, friday, pool } = await open("pacing");
  try {
    const warm = pool.filter((t) => t.bpm <= 123).slice(0, 3);
    const peak = pool.filter((t) => t.bpm >= 133).slice(0, 5);
    await plannerWith(page, [...warm, ...peak].map(row), friday);

    const chip = page.locator('[data-pacing="set"]').first();
    await chip.waitFor();
    const title = await chip.innerText();
    assert.match(title, /^\d+ min at peak$/);
    await chip.click();
    await page.locator("#pacing-detail").getByText(/stay at peak energy/).waitFor();
    const before = (await stored(page)).map((t) => t.name);
    await page.locator("#pacing-detail").getByRole("button", { name: /in as a breather$/ }).click();
    await page.waitForFunction((names) => JSON.parse(localStorage.getItem("dj-companion-setlist")).map((t) => t.name).join() !== names.join(), before);
    const after = await stored(page);
    const moved = after.findIndex((t) => t.bpm <= 123 && after[after.indexOf(t) - 1]?.bpm >= 133);
    assert.ok(moved > 3, "a calmer track now sits inside the peak run");
    if (await chip.count()) assert.notEqual(await chip.innerText(), title, "the run got shorter");

    await page.getByRole("button", { name: "Undo the last pacing fix" }).click();
    await page.waitForFunction((names) => JSON.parse(localStorage.getItem("dj-companion-setlist")).map((t) => t.name).join() === names.join(), before);

    await page.getByRole("button", { name: "Pacing thresholds" }).click();
    for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "More: Set fatigue: at peak for more than" }).click();
    await chip.waitFor({ state: "detached" });
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem("mixinkey:pacing-thresholds"))).peakMinutes, 45);
  } finally {
    await context.close();
  }
});

test("time awareness: the gig's peak hour shows where the set's peak lands, and the reorder fix moves it", async () => {
  const { context, page, friday, pool } = await open("time");
  try {
    // Peak first: with the gig at 22:00–02:00 and the peak planned at 00:30 that is far too early.
    const peak = pool.filter((t) => t.bpm >= 132).slice(0, 4);
    const warm = pool.filter((t) => t.bpm <= 122).slice(0, 6);
    await plannerWith(page, [...peak, ...warm].map(row), friday);
    const chip = page.locator('[data-pacing="time"]').first();
    await chip.waitFor();
    assert.match(await chip.innerText(), /^Peak \d+ min early$/);
    await chip.click();
    await page.locator("#pacing-detail").getByRole("button", { name: /^Reorder to peak/ }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("dj-companion-setlist"))[0].bpm <= 122);
    const set = await stored(page);
    assert.ok(set.slice(-3).some((t) => t.bpm >= 132), "the peak moved to the end");
  } finally {
    await context.close();
  }
});

test("Tracks that would fit your set: Perfect Match first, BPM direction shown, one click adds after the last track", async () => {
  const { context, page, friday, pool } = await open("fits");
  try {
    await plannerWith(page, pool.slice(0, 4).map(row), friday);
    const panel = page.getByRole("region", { name: /Tracks that would fit your set/ });
    const items = panel.getByRole("list", { name: "Tracks that would fit your set" }).getByRole("listitem");
    await items.first().waitFor();
    assert.match(await items.first().innerText(), /Building|Winding down|Holding/);
    const name = (await items.first().getByRole("button", { name: /^Add to Set:/ }).getAttribute("aria-label")).replace(/^Add to Set: /, "");
    await items.first().getByRole("button", { name: /^Add to Set:/ }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("dj-companion-setlist")).length === 5);
    assert.equal((await stored(page))[4].name, name);
  } finally {
    await context.close();
  }
});

/** A rekordbox.xml with `tracks` (+ one nobody can find) in a playlist inside a folder. */
function rekordboxXml(tracks) {
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const all = [...tracks, { name: "Unreleased Dubplate", artist: "Nobody Knows", bpm: 127, key: "Gm" }];
  const collection = all
    .map((t, i) => `<TRACK TrackID="${i + 1}" Name="${esc(t.name)}" Artist="${esc(t.artist)}" AverageBpm="${(t.bpm ?? 0).toFixed(2)}" Tonality="${t.key ?? ""}" TotalTime="360" Location="file://localhost/Music/${i + 1}.mp3"><TEMPO Inizio="0" Bpm="${t.bpm}" Metro="4/4" Battito="1"/></TRACK>`)
    .join("\n");
  const keys = all.map((_, i) => `<TRACK Key="${i + 1}"/>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<DJ_PLAYLISTS Version="1.0.0"><PRODUCT Name="rekordbox" Version="6.8.5" Company="AlphaTheta"/>
<COLLECTION Entries="${all.length}">${collection}</COLLECTION>
<PLAYLISTS><NODE Type="0" Name="ROOT" Count="2"><NODE Type="1" Name="Warm-up" KeyType="0" Entries="1"><TRACK Key="1"/></NODE>
<NODE Type="0" Name="Gigs" Count="1"><NODE Type="1" Name="Friday Main Room" KeyType="0" Entries="${all.length}">${keys}</NODE></NODE></NODE></PLAYLISTS></DJ_PLAYLISTS>`;
}

async function importXml(page, xml, target) {
  await page.getByRole("button", { name: "Import from Rekordbox" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Import from Rekordbox" });
  await dialog.getByLabel("Rekordbox XML file").setInputFiles({ name: "rekordbox.xml", mimeType: "text/xml", buffer: Buffer.from(xml) });
  await dialog.getByRole("radio", { name: /Friday Main Room/ }).click();
  await dialog.getByRole("radio", { name: target }).click();
  await dialog.getByRole("button", { name: /^Import \d+ tracks$/ }).click();
  await dialog.getByText(/^Imported “Friday Main Room”$/).waitFor({ timeout: 30_000 });
  return dialog;
}

test("Rekordbox import: a playlist from an XML file into the working set and into a gig's pool, each track matched", async () => {
  const { context, page, rooftop } = await open("rekordbox");
  try {
    const { tracks } = await api(page, "/api/spotify/search?q=Amani%20Sol");
    const picks = tracks.slice(0, 3).map((t) => ({ name: t.name, artist: t.artist, bpm: 122, key: "Am" }));
    const xml = rekordboxXml(picks);

    await page.goto("/setlist");
    await page.mouse.move(700, 5);
    let dialog = await importXml(page, xml, /Replace the set/);
    assert.match(await dialog.innerText(), /4 tracks in the new working set[\s\S]*3 matched with BPM, key and artwork; 1 kept with Rekordbox's own BPM and key/);
    await dialog.getByRole("button", { name: "Close" }).first().click();
    const set = await stored(page);
    assert.deepEqual(set.map((t) => t.name), [...picks.map((p) => p.name), "Unreleased Dubplate"]);
    assert.ok(set.slice(0, 3).every((t) => t.image && t.camelot_label === "8A" && t.bpm === 122), "matched: artwork from search, Rekordbox's BPM and key");
    // Unmatched ids come from the file, not the collection's TrackID (which restarts at 1 in every collection; #113).
    assert.match(set[3].spotify_id, /^rekordbox:[0-9a-z]+$/);
    assert.notEqual(set[3].spotify_id, "rekordbox:4");
    assert.equal(set[3].camelot_label, "6A");
    await page.getByRole("button", { name: `Reorder ${picks[0].name}` }).waitFor();

    await page.goto(`/gigs/${rooftop.id}`);
    await page.mouse.move(700, 5);
    dialog = await importXml(page, xml, /A gig's pool/);
    assert.match(await dialog.innerText(), /3 added to Rooftop Day Party's pool[\s\S]*1 skipped/);
    await dialog.getByRole("button", { name: "Close" }).first().click();
    const { dig } = await api(page, `/api/gigs/${rooftop.id}`);
    assert.deepEqual(dig.pool.map((t) => t.title), picks.map((p) => p.name));
    assert.ok(dig.pool.every((t) => t.reason === "From your Rekordbox playlist “Friday Main Room”"));
    await page.getByRole("list", { name: "Track pool" }).getByText(picks[0].name).waitFor();
  } finally {
    await context.close();
  }
});

test("Rekordbox import into a pool: a playlist over the 500-track limit imports its first 500 instead of failing", async () => {
  const { context, page, rooftop } = await open("rekordbox-long");
  try {
    const { tracks } = await api(page, "/api/spotify/search?q=Amani%20Sol");
    const picks = tracks.slice(0, 2).map((t) => ({ name: t.name, artist: t.artist, bpm: 122, key: "Am" }));
    const filler = Array.from({ length: 500 }, (_, i) => ({ name: `Unknown Edit ${i + 1}`, artist: "Nobody Knows", bpm: 124, key: "Am" }));
    await page.goto(`/gigs/${rooftop.id}`);
    await page.mouse.move(700, 5);
    await page.getByRole("button", { name: "Import from Rekordbox" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Import from Rekordbox" });
    await dialog.getByLabel("Rekordbox XML file").setInputFiles({ name: "rekordbox.xml", mimeType: "text/xml", buffer: Buffer.from(rekordboxXml([...picks, ...filler])) });
    await dialog.getByRole("radio", { name: /Friday Main Room/ }).click();
    await dialog.getByRole("radio", { name: /A gig's pool/ }).click();
    // Only what one pool import can take is looked up (the old import looked up all 503, then could be refused).
    let searches = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/spotify/search") searches++;
    });
    await dialog.getByRole("button", { name: "Import the first 500 tracks" }).click(); // says so before any lookup
    await dialog.getByText(/^Imported “Friday Main Room”$/).waitFor({ timeout: 120_000 });
    const text = await dialog.innerText();
    assert.match(text, /2 added to Rooftop Day Party's pool/);
    assert.match(text, /Only the first 500 were looked up; 3 more left out/);
    assert.ok(searches <= 500, `${searches} searches for a 500-track import`);
    const { dig } = await api(page, `/api/gigs/${rooftop.id}`);
    assert.deepEqual(dig.pool.map((t) => t.title), picks.map((p) => p.name));
  } finally {
    await context.close();
  }
});

test("a broken file says what's wrong instead of importing", async () => {
  const { context, page } = await open("rekordbox-bad");
  try {
    await page.goto("/setlist");
    await page.mouse.move(700, 5);
    await page.getByRole("button", { name: "Import from Rekordbox" }).click();
    const dialog = page.getByRole("dialog", { name: "Import from Rekordbox" });
    await dialog.getByLabel("Rekordbox XML file").setInputFiles({ name: "library.xml", mimeType: "text/xml", buffer: Buffer.from(`<plist version="1.0"><dict/></plist>`) });
    await dialog.getByRole("alert").getByText(/isn't a Rekordbox library export/).waitFor();
  } finally {
    await context.close();
  }
});

test("seed-one-track gigs get “Build a starting set”, with the arc preset from the vibe answers", async () => {
  const { context, page, pool } = await open("seed");
  try {
    const { gig } = await api(page, "/api/gigs", {
      method: "POST",
      body: JSON.stringify({ name: "Seeded peak slot", brief: "Peak-time club set around one track.", brief_settings: { vibe: { room: "club", slot: "peak", energy: "peak" } } }),
    });
    const tracks = pool.slice(20, 40).map((t) => ({ ...t, sources: [] }));
    const imported = await api(page, `/api/gigs/${gig.id}/pool/import`, { method: "POST", body: JSON.stringify({ tracks, playlist: "Seed pool" }) });
    assert.equal(imported.added, 20);

    await page.goto(`/gigs/${gig.id}`);
    await page.mouse.move(700, 5);
    const card = page.getByRole("region", { name: "Build a starting set" });
    await card.waitFor();
    assert.equal(await card.getByRole("radio", { name: /Bangers from minute one/ }).getAttribute("aria-checked"), "true");
    await card.getByRole("button", { name: "Build the starting set" }).click();
    await card.getByRole("button", { name: "Open in the Set Planner" }).click();
    await page.waitForURL(/\/setlist$/);
    await page.getByRole("link", { name: "Seeded peak slot" }).waitFor();
    assert.ok((await stored(page)).length >= 10);
  } finally {
    await context.close();
  }
});
