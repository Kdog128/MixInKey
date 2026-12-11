/**
 * Prep (Phase 4) end to end in mock mode. On the demo gig "Blue Light
 * Friday" with a linked six-track set (two hard transitions, two
 * low-confidence readings): the checklist; a library scan through the folder
 * input (synthetic ID3-tagged and filename-only MP3s; read in the browser) →
 * "You own 4 of 6; 2 to buy", the buy list; Essentia reading a dropped-in
 * file and replacing a reading only on confirm; acknowledging the red
 * transitions (one more after the new reading); the Rekordbox XML, M3U8,
 * CSV and buy-list exports parsed back; buying the rest and rescanning; the
 * gig moving to prepped. Also: tap tempo on a pool row's BPM, the
 * waveform on hover, the Set Planner's export, and `/prep`.
 * `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { parseCsv } from "../../lib/export/csv.ts";
import { parseM3u8 } from "../../lib/export/m3u8.ts";
import { clientIdFor, openPage } from "../harness.mjs";
import { PREP_SET, linkPrepSet, musicFolder, taggedMp3 } from "../prep-fixture.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
/** Fresh visitors per run, so a rerun against a long-lived server starts from the seed again. */
const RUN = Date.now().toString(36);
const visitor = (key) => clientIdFor(`e2e-prep:${key}:${RUN}`);

let browser;
let music;
before(async () => {
  browser = await chromium.launch();
  music = musicFolder();
});
after(async () => {
  await browser?.close();
  music?.remove();
});

// ── Helpers ──

const api = (page, path, init) =>
  page.evaluate(
    async ({ path, init }) => {
      const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", "x-client-id": localStorage.getItem("dj-companion-client-id") } });
      return res.json();
    },
    { path, init }
  );

/** A fresh visitor whose "Blue Light Friday" has the six-track set linked. */
async function withSet(key, viewport = "desktop") {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport, clientId: visitor(key) });
  await page.goto("/gigs");
  const { gig } = await linkPrepSet(page);
  return { context, page, gig };
}

async function openPrep(page, gig) {
  await page.goto(`/gigs/${gig.id}#prep`);
  await page.mouse.move(700, 5);
  const prep = page.locator("#prep");
  await prep.getByRole("list", { name: "Prep checklist" }).and(page.locator("[aria-busy=false]")).waitFor();
  return prep;
}

const item = (prep, id) => prep.locator(`[data-prep-item=${id}]`);
const done = (prep, id) => item(prep, id).getAttribute("data-done");
/** Opens a checklist item (they toggle; the first one still to do starts open). */
async function expand(prep, id) {
  const button = item(prep, id).getByRole("button").first();
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
}

async function download(page, dialog, name) {
  const [file] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name }).click()]);
  return { name: file.suggestedFilename(), text: readFileSync(await file.path(), "utf8") };
}

// ── Tests ──

test("prep a gig: library scan and buy list, a file's reading, acknowledged transitions, every export parsed back, then prepped", async () => {
  const { context, page, gig } = await withSet("full");
  try {
    const prep = await openPrep(page, gig);
    await prep.getByText("Checking the set “Prep test set”, 6 tracks.").waitFor();
    assert.equal(await done(prep, "owned"), "false");
    assert.equal(await done(prep, "analysed"), "true", "every track has a BPM and key");
    assert.match(await item(prep, "analysed").innerText(), /2 low-confidence readings worth a check/);
    assert.equal(await done(prep, "transitions"), "false");
    assert.match(await item(prep, "transitions").innerText(), /2 hard transitions to fix or acknowledge/);

    // Library: the folder input (the File System Access picker can't be driven headless); tags are read in the page.
    const uploads = [];
    page.on("request", (req) => req.method() !== "GET" && (req.postDataBuffer()?.length ?? 0) > 1500 && uploads.push(req.url()));
    await prep.locator("input[type=file][webkitdirectory]").setInputFiles(music.dir);
    await prep.getByText("You own 4 of 6 in the set; 2 to buy.").waitFor();
    await item(prep, "owned").getByText("You own 4 of 6; 2 to buy.").waitFor();
    const files = prep.getByRole("list", { name: "Tracks and your files" });
    assert.deepEqual(await files.locator("li[data-owned=false] p:first-child").allInnerTexts(), ["Marlowe Vance — Late Checkout", "Saffron Hill — Copper Skies"]);
    const beatport = await files.locator("li[data-owned=false]").first().getByRole("link", { name: "Beatport" }).getAttribute("href");
    assert.equal(beatport, "https://www.beatport.com/search/tracks?q=Marlowe%20Vance%20Late%20Checkout");
    await prep.getByRole("tab", { name: "Owned · 4" }).click();
    for (const path of ["Beatport/01 track.mp3", "Beatport/02 track.mp3", "Dex Carrow - Southside Rewind.mp3"]) await files.getByText(path, { exact: true }).waitFor();
    await prep.getByRole("radio", { name: "Set + pool" }).click();
    await prep.getByText("You own 4 of 50 in the set and pool; 46 to buy.").waitFor();

    // A file's reading: Essentia in a worker, progress, then replace only on confirm.
    await expand(prep, "analysed");
    const salt = prep.locator('[data-reading-track="5A0BVsaJN8TDsIB1wi3Bna"]');
    const wav = await page.request.get("/api/mock/audio/afro-house-124-fsm.wav").then((res) => res.body());
    await salt.getByLabel("Audio file for Salt on the Window").setInputFiles({ name: "salt.wav", mimeType: "audio/wav", buffer: wav });
    await salt.getByRole("status", { name: "Analysing salt.wav" }).waitFor();
    const reading = salt.getByRole("group", { name: "Your file's reading for Salt on the Window" });
    await reading.waitFor({ timeout: 60_000 });
    assert.match(await reading.innerText(), /Replace the listed 122 BPM · 8A with your file’s reading\?/);
    const use = reading.getByRole("button", { name: /^Use / });
    const [bpm, camelot] = /^Use ([\d.]+) · (\d+[AB])$/.exec((await use.innerText()).trim()).slice(1);
    assert.ok(Math.abs(Number(bpm) - 124) <= 1, `Essentia read ${bpm} BPM from a 124 BPM clip`);
    await use.click();
    await salt.getByText(`Saved ${bpm} BPM · ${camelot} from your file.`).waitFor();
    const { dig } = await api(page, `/api/gigs/${gig.id}`);
    const row = dig.pool.find((t) => t.spotify_id === PREP_SET[1].id);
    assert.equal(row.bpm, Number(bpm));
    assert.equal(row.camelot, camelot);
    assert.equal(row.confidence, "high", "the DJ's own file is the reading to trust");
    await item(prep, "analysed").getByText("Every track has both; 1 low-confidence reading worth a check.").waitFor();
    assert.match(await salt.innerText(), /fixed/);

    // Transitions: the new reading made #1 → #2 clash too (8A → 11A), so three to acknowledge.
    await expand(prep, "transitions");
    await item(prep, "transitions").getByText("3 hard transitions to fix or acknowledge.").waitFor();
    assert.match(await prep.locator(`[data-transition="${PREP_SET[0].id}>${PREP_SET[1].id}"]`).innerText(), /Low Tide Signals into Salt on the Window/);
    for (let i = 0; i < 3; i++) await prep.getByRole("button", { name: "I'll handle it live" }).first().click();
    await prep.locator("[data-prep-item=transitions][data-done=true]").waitFor();
    assert.equal(await item(prep, "transitions").getByRole("button", { name: "Undo" }).count(), 3);

    // Export: every format downloads and parses back.
    assert.equal(await done(prep, "exported"), "false");
    await prep.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("4 of 6 tracks use the real file from your library scan").waitFor();
    await dialog.getByLabel("Library folder").fill("/Users/kyn/Music");
    await dialog.getByLabel("DJ name").fill("DJ KYN");

    const xml = await download(page, dialog, /^Rekordbox XML/);
    assert.equal(xml.name, "blue-light-friday.rekordbox.xml");
    assert.match(xml.text, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<DJ_PLAYLISTS Version="1.0.0">/);
    assert.match(xml.text, /<COLLECTION Entries="6">/);
    assert.match(xml.text, /<NODE Type="0" Name="DJ KYN" Count="1">\s*<NODE Type="1" Name="Blue Light Friday" KeyType="0" Entries="6">/);
    assert.equal(xml.text.match(/<TRACK Key="\d+"\/>/g).length, 6);
    assert.ok(xml.text.includes('Location="file://localhost/Users/kyn/Music/Beatport/01%20track.mp3"'), "an owned track keeps its real file");
    assert.ok(xml.text.includes('Location="file://localhost/Users/kyn/Music/Saffron%20Hill%20-%20Copper%20Skies.mp3"'), "a missing one follows the pattern");
    assert.ok(xml.text.includes(`AverageBpm="${Number(bpm).toFixed(2)}"`), "the confirmed reading is exported");

    const m3u = parseM3u8((await download(page, dialog, /^M3U8 playlist/)).text);
    assert.equal(m3u.entries.length, 6);
    assert.equal(m3u.entries[0].path, "/Users/kyn/Music/Beatport/01 track.mp3");

    const csv = parseCsv((await download(page, dialog, /^CSV, all fields/)).text);
    const [header, ...rows] = csv;
    assert.equal(rows.length, 6);
    for (const column of ["Position", "Artist", "Title", "BPM", "Camelot", "Library", "Beatport search", "File path"]) assert.ok(header.includes(column), `CSV has ${column}`);
    assert.deepEqual(rows.map((r) => r[header.indexOf("Library")]), ["owned", "owned", "owned", "owned", "missing", "missing"]);

    const buyHtml = await download(page, dialog, /^Buy list\b(?! CSV)/);
    assert.equal(buyHtml.name, "blue-light-friday-buy-list.html");
    assert.equal(buyHtml.text.match(/href="https:\/\/www\.beatport\.com\/search\/tracks/g).length, 2, "only the two missing tracks");
    const buyCsv = parseCsv((await download(page, dialog, /^Buy list CSV/)).text);
    assert.equal(buyCsv.length, 3);
    await page.keyboard.press("Escape");

    // Buy the last two, rescan: all four done → prepped.
    await prep.locator("[data-prep-item=exported][data-done=true]").waitFor();
    assert.equal(await done(prep, "owned"), "false", "two tracks still to buy");
    writeFileSync(join(music.dir, "Marlowe Vance - Late Checkout (Original Mix).mp3"), Buffer.alloc(4096, 0));
    writeFileSync(join(music.dir, "Beatport", "03 track.mp3"), taggedMp3({ TIT2: "Copper Skies", TPE1: "Saffron Hill" }));
    await expand(prep, "owned");
    await prep.locator("input[type=file][webkitdirectory]").setInputFiles(music.dir);
    await prep.getByText("You own all 6 in the set.").waitFor();
    await prep.getByRole("status").filter({ hasText: "Prepped. Every track owned, analysed and exported." }).waitFor();
    assert.equal((await api(page, `/api/gigs/${gig.id}`)).gig.status, "prepped");
    assert.deepEqual(uploads, [], "no request carried file bytes: the library scan and Essentia stay in the browser");
  } finally {
    await context.close();
  }
});

test("tap tempo on a pool row's BPM, and the row's waveform on hover", async () => {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, clientId: visitor("tap") });
  try {
    await page.goto("/gigs");
    const { gigs } = await api(page, "/api/gigs");
    await page.goto(`/gigs/${gigs.find((g) => g.name === "Blue Light Friday").id}`);
    await page.mouse.move(700, 5);
    const bpm = page.getByRole("button", { name: "Tap tempo for Low Tide Signals: listed 121 BPM" }).first();
    await bpm.click();
    const popup = page.getByRole("dialog", { name: "Tap tempo" });
    const pad = popup.getByRole("button").first();
    assert.match(await pad.innerText(), /^TAP/);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("t");
      await page.waitForTimeout(500);
    }
    await popup.getByText("Matches the listed 121.").waitFor();
    const [tapped, detail] = (await pad.innerText()).split("\n");
    assert.ok(Math.abs(Number(tapped) - 120) <= 2, `six taps 500 ms apart read ${tapped} BPM`);
    assert.equal(detail, "BPM · 6 taps · steady");
    await page.keyboard.press("Escape");

    // Another row (the tapped one keeps focus, which shows its waveform too).
    const row = page.locator("[data-track-id]").filter({ has: page.getByRole("button", { name: "Tap tempo for Glasshouse: listed 122 BPM" }) }).first();
    assert.equal(await row.locator("[data-waveform=ready]").count(), 0, "nothing loads before a hover");
    await row.hover();
    await row.locator("[data-waveform=ready]").waitFor({ timeout: 30_000 });
    const bars = await row.locator("[data-waveform=ready] path").first().getAttribute("d");
    assert.equal(bars.match(/M/g).length, 96, "96 bars from the decoded preview");
    const cached = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open("mixinkey-waveforms");
          open.onsuccess = () => {
            const db = open.result;
            const names = [...db.objectStoreNames];
            if (names.length === 0) return resolve(0);
            const count = db.transaction(names[0]).objectStore(names[0]).count();
            count.onsuccess = () => resolve(count.result);
          };
          open.onerror = () => resolve(-1);
        })
    );
    assert.ok(cached >= 1, `the peaks are cached in IndexedDB (${cached})`);
  } finally {
    await context.close();
  }
});

test("the Set Planner exports the working set, and an export of a gig's set ticks its Export done", async () => {
  const { context, page, gig } = await withSet("planner");
  try {
    const { dig } = await api(page, `/api/gigs/${gig.id}`);
    const rows = PREP_SET.map((s, i) => {
      const t = dig.pool.find((p) => p.spotify_id === s.id);
      return { spotify_id: t.spotify_id, position: i + 1, name: t.title, artist: t.artist, album: t.album ?? "", image: t.artwork_url, bpm: t.bpm, original_bpm: t.bpm, musical_key: t.musical_key, camelot_label: t.camelot, duration_ms: t.duration_ms ?? 0 };
    });
    await page.evaluate(
      ({ rows, gig }) => {
        localStorage.setItem("dj-companion-setlist", JSON.stringify(rows));
        localStorage.setItem("dj-companion-setlist-gig", JSON.stringify({ id: gig.id, name: gig.name }));
      },
      { rows, gig }
    );
    await page.goto("/setlist");
    await page.mouse.move(700, 5);
    await page.getByRole("link", { name: gig.name }).waitFor();
    const settingsRead = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/export-settings" && res.request().method() === "GET");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: /^Export / }).waitFor();
    // This visitor has saved no settings on the server: once that's read back, they're still this browser's.
    assert.equal((await (await settingsRead).json()).saved, false);
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
    assert.equal(await dialog.getByText(/^Saved (for you|in this browser)$/).textContent(), "Saved in this browser");
    const m3u = parseM3u8((await download(page, dialog, /^M3U8 playlist/)).text);
    assert.deepEqual(
      m3u.entries.map((e) => e.label),
      PREP_SET.map((t) => `${t.artist} - ${t.title}`)
    );
    await page.keyboard.press("Escape");
    await page.waitForFunction(async (id) => {
      const res = await fetch(`/api/gigs/${id}`, { headers: { "x-client-id": localStorage.getItem("dj-companion-client-id") } });
      return (await res.json()).gig.prep.exported?.format === "m3u8";
    }, gig.id);
  } finally {
    await context.close();
  }
});

test("a linked set that doesn't load isn't checked as the pool instead", async () => {
  const { context, page, gig } = await withSet("set-error");
  try {
    await page.route("**/api/setlists/*", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "The set store is down." }) }));
    const prep = await openPrep(page, gig);
    await prep.getByText("The set “Prep test set” didn't load, so there's nothing to check yet.").waitFor();
    await prep.getByText("The set store is down.").waitFor();
    assert.equal(await prep.getByText(/Checking the pool/).count(), 0);
    for (const id of ["owned", "analysed", "transitions"]) assert.equal(await done(prep, id), "false");
    const { gig: after } = await api(page, `/api/gigs/${gig.id}`);
    assert.notEqual(after.status, "prepped");
  } finally {
    await context.close();
  }
});

test("a pool-only gig that's prepped has no Perform link: Perform mode needs a linked set", async () => {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId: visitor("pool-only") });
  try {
    await page.goto("/gigs");
    const { gigs } = await api(page, "/api/gigs");
    const gig = gigs.find((g) => g.name === "Blue Light Friday");
    for (const set of gig.sets) await api(page, `/api/gigs/${gig.id}`, { method: "PATCH", body: JSON.stringify({ unlink_set_id: set.id }) });
    // Everything ticked for the pool: owned, exported, every transition looked at.
    const { dig } = await api(page, `/api/gigs/${gig.id}`);
    const keys = dig.pool.map((t) => t.spotify_id);
    const at = new Date().toISOString();
    const prepPatch = {
      owned: keys,
      scanned: { folder: "Music", at, owned: keys.length, total: keys.length },
      exported: { format: "csv", at },
      acknowledged: keys.slice(1).map((key, i) => `${keys[i]}>${key}`),
    };
    await api(page, `/api/gigs/${gig.id}`, { method: "PATCH", body: JSON.stringify({ prep: prepPatch }) });

    const prep = await openPrep(page, gig);
    await prep.getByText("Prepped. Every track owned, analysed and exported.").waitFor();
    assert.equal(await prep.getByRole("link", { name: "Perform this set" }).count(), 0);
  } finally {
    await context.close();
  }
});

test("/prep lists upcoming gigs with their checklist and opens a gig's Prep", async () => {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "mobile", clientId: visitor("overview") });
  try {
    await page.goto("/prep");
    const friday = page.getByRole("link", { name: /Blue Light Friday/ });
    await friday.getByText("2 of 4 ready").waitFor();
    await friday.getByText("the set, 8 tracks").waitFor();
    const rooftop = page.getByRole("link", { name: /Rooftop Day Party/ });
    await rooftop.getByText("0 of 4 ready").waitFor();
    await rooftop.getByText("nothing to check yet").waitFor();
    await friday.click();
    await page.waitForURL(/\/gigs\/[^/]+#prep$/);
    const prep = page.locator("#prep");
    await prep.getByText("Checking the set “UKG Peak Hour”, 8 tracks.").waitFor();
    // Scrolled to Prep once the set loads.
    await page.waitForFunction(() => {
      const top = document.getElementById("prep")?.getBoundingClientRect().top;
      return top != null && top >= 0 && top < 200;
    });
  } finally {
    await context.close();
  }
});
