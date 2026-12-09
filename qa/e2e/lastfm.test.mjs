/**
 * Last.fm listening history (Phase 7a), end to end in mock mode: from the
 * Taste page's empty "From your listening" → Settings → an unknown Last.fm
 * user ("nobody-here") is turned away inline → "djkyn" for the last 6 months
 * syncs 12 top artists → the Taste page lists them with their genres →
 * Remove clears them (and Settings shows "Not connected" again). The mock
 * `user.gettopartists` fixture answers every username except ones with
 * "nobody". `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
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

const api = (path, clientId, init = {}) => fetch(`${BASE_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", "x-client-id": clientId, ...init.headers } });

test("Last.fm username in Settings → top artists on Taste → Remove", async () => {
  const clientId = clientIdFor(`e2e-lastfm:${RUN}`);
  const answers = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`q${i + 1}`, i % 2 ? "b" : "a"]));
  assert.equal((await api("/api/taste", clientId, { method: "PUT", body: JSON.stringify({ answers }) })).status, 200);

  const { context, page } = await openPage(browser, { baseURL: BASE_URL, clientId });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  try {
    await page.goto("/taste");
    const listening = page.getByRole("group", { name: "From your listening" });
    await listening.getByRole("link", { name: "Connect Spotify or add your Last.fm username in Settings" }).click();
    await page.waitForURL("**/settings");

    const card = page.getByTestId("lastfm-connection");
    await card.getByText("Not connected.").waitFor();
    const username = card.getByLabel("Last.fm username");

    await username.fill("nobody-here");
    await card.getByRole("button", { name: "Save" }).click();
    await card.getByRole("alert").filter({ hasText: "There’s no Last.fm user called “nobody-here”." }).waitFor();
    assert.equal(await username.getAttribute("aria-invalid"), "true");

    await username.fill("djkyn");
    await card.getByLabel("Top artists from").selectOption("6month");
    await card.getByRole("button", { name: "Save" }).click();
    const synced = card.getByTestId("lastfm-synced");
    await synced.waitFor();
    assert.match(await synced.innerText(), /12 top artists from Last\.fm · djkyn · last 6 months/);
    assert.equal(await card.getByRole("alert").count(), 0);
    await page.getByText("Listening synced: 12 top artists").first().waitFor();

    const { learned } = await (await api("/api/taste", clientId)).json();
    assert.equal(learned.listening.lastfm.username, "djkyn");
    assert.equal(learned.listening.lastfm.period, "6month");
    assert.equal(learned.listening.lastfm.artists.length, 12);

    await synced.getByRole("link", { name: "See them on Taste" }).click();
    await page.waitForURL("**/taste");
    const lastfm = page.getByTestId("listening-lastfm");
    const artists = lastfm.getByRole("list", { name: "Top artists, Last.fm · djkyn · last 6 months" }).getByRole("listitem");
    await artists.first().waitFor();
    assert.equal(await artists.count(), 12);
    assert.match(await artists.first().innerText(), new RegExp(learned.listening.lastfm.artists[0]));
    assert.ok((await lastfm.getByRole("list", { name: /^Genres, / }).getByRole("listitem").count()) > 0, "genres from the artists' Last.fm tags");

    await lastfm.getByRole("button", { name: "Remove Last.fm · djkyn · last 6 months" }).click();
    await listening.getByRole("link", { name: "Connect Spotify or add your Last.fm username in Settings" }).waitFor();
    assert.deepEqual((await (await api("/api/taste", clientId)).json()).learned.listening, {});

    await page.goto("/settings");
    await page.getByTestId("lastfm-connection").getByText("Not connected.").waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
