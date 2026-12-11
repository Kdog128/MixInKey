/**
 * Spotify sign-in (Phase 7a), end to end in mock mode: before connecting,
 * focusing the empty search box asks nothing (it used to 401 on every
 * focus) → Settings → Connect Spotify → the mock consent page → Agree →
 * back on Settings, connected, with the top artists synced → the empty
 * search box shows recently played → Taste shows the Spotify top artists'
 * genres → the Set Planner's Export sends the set to a Spotify playlist (a
 * mock playlist URL, and the track without a Spotify id reported) →
 * Disconnect, and the search box goes quiet again. PKCE is checked for
 * real: the mock token endpoint verifies the verifier against the
 * challenge. `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now();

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

/** Focuses the first empty search box on Compatibility; answers the dropdown (or null if none opened). */
async function focusSearch(page) {
  await page.goto("/");
  const box = page.getByRole("textbox", { name: /^Search for / }).first();
  await box.waitFor();
  await page.waitForLoadState("networkidle");
  await box.click();
  return box;
}

test("connect Spotify → recently played in search → genres on Taste → set to a Spotify playlist → disconnect", async () => {
  const clientId = clientIdFor(`e2e-spotify:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, clientId });
  const errors = [];
  const recentAsks = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  page.on("request", (req) => req.url().includes("/api/spotify/recently-played") && recentAsks.push(req.url()));
  try {
    const answers = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, i % 2 ? "b" : "a"]));
    await page.goto("/settings");
    await api(page, "/api/taste", { method: "PUT", body: JSON.stringify({ answers }) });

    // Not connected: the empty search box asks nothing and logs nothing.
    await focusSearch(page);
    await page.waitForTimeout(500);
    assert.equal(await page.getByRole("listbox", { name: "Recently played tracks" }).count(), 0);
    assert.deepEqual(recentAsks, [], "no recently-played request without a connection");

    // Connect through the mock consent page.
    await page.goto("/settings");
    const card = page.getByTestId("spotify-connection");
    await card.getByText("Only its owner and up to 5 accounts they allow-list can connect", { exact: false }).waitFor();
    await card.getByRole("link", { name: "Connect Spotify" }).click();
    await page.waitForURL(/\/api\/mock\/spotify\/authorize\?/);
    const consent = new URL(page.url());
    assert.equal(consent.searchParams.get("code_challenge_method"), "S256");
    assert.match(consent.searchParams.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
    assert.match(consent.searchParams.get("scope"), /user-read-recently-played user-top-read playlist-modify-public/);
    await page.getByRole("link", { name: "Agree" }).click();
    await page.waitForURL((url) => url.pathname === "/settings" && !url.search.includes("spotify="));
    await card.getByTestId("spotify-connected").filter({ hasText: "Connected as DJ KYN (mock)" }).waitFor();
    await page.getByText(/Listening synced: \d+ top artists, now in your taste profile/).first().waitFor();
    const cookies = await context.cookies();
    const session = cookies.find((c) => c.name === "mik_spotify");
    assert.ok(session?.httpOnly, "the session cookie is httpOnly");
    assert.doesNotMatch(session.value, /mock-user-|mock-refresh-/, "tokens are sealed");
    assert.equal(await page.evaluate(() => document.cookie.includes("mik_spotify")), false);

    // Recently played fills the empty search box.
    await focusSearch(page);
    const recent = page.getByRole("listbox", { name: "Recently played tracks" });
    await recent.waitFor();
    assert.equal(await recent.getByRole("option").count(), 8);
    await recent.getByText("Recently Played").waitFor();

    // Taste: the Spotify top artists and their genres.
    await page.goto("/taste");
    const spotify = page.getByTestId("listening-spotify");
    await spotify.waitFor();
    assert.match(await spotify.innerText(), /Spotify top artists · last 6 months/);
    assert.ok((await spotify.getByRole("list", { name: /^Top artists, / }).getByRole("listitem").count()) > 3);
    assert.ok((await spotify.getByRole("list", { name: /^Genres, / }).getByRole("listitem").count()) > 0);

    // Export the set to a Spotify playlist from the Set Planner.
    const { seeds } = await api(page, "/api/me/spotify/seeds");
    const rows = [...seeds.slice(0, 5), { spotify_id: "local-dub-1", title: "Local Dub", artist: "DJ KYN", album: "", bpm: 124, camelot: "8A", artwork_url: null }].map((s, i) => ({
      spotify_id: s.spotify_id,
      position: i + 1,
      name: s.title,
      artist: s.artist,
      album: s.album ?? "",
      image: s.artwork_url,
      bpm: s.bpm ?? 124,
      original_bpm: s.bpm ?? 124,
      musical_key: null,
      camelot_label: s.camelot ?? "8A",
      duration_ms: 300000,
    }));
    await page.evaluate((rows) => localStorage.setItem("dj-companion-setlist", JSON.stringify(rows)), rows);
    await page.goto("/setlist");
    await page.mouse.move(700, 5);
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = page.getByRole("dialog");
    const target = dialog.getByTestId("spotify-export");
    await target.getByText("Step one of Spotify → Soundiiz → Beatport", { exact: false }).waitFor();
    await target.getByRole("button", { name: /Spotify playlist 5 of 6 tracks, as a public playlist on DJ KYN \(mock\)/ }).click();
    const result = target.getByTestId("spotify-export-result");
    await result.waitFor();
    assert.match(await result.innerText(), /is on Spotify with 5 tracks/);
    assert.match(await result.innerText(), /1 without a Spotify id, so not on the playlist:\s*DJ KYN — Local Dub/);
    assert.match(await result.getByRole("link", { name: "Open in Spotify" }).getAttribute("href"), /^https:\/\/open\.spotify\.com\/playlist\/[0-9A-Za-z]{22}$/);
    await page.keyboard.press("Escape");

    // Disconnect: the search box goes quiet again.
    await page.goto("/settings");
    await card.getByRole("button", { name: "Disconnect" }).click();
    await card.getByRole("link", { name: "Connect Spotify" }).waitFor();
    assert.equal((await api(page, "/api/me/spotify")).connected, false);
    recentAsks.length = 0;
    await focusSearch(page);
    await page.waitForTimeout(500);
    assert.equal(await page.getByRole("listbox", { name: "Recently played tracks" }).count(), 0);
    assert.deepEqual(recentAsks, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
