/**
 * Backup and restore (Phase 6b), end to end in mock mode, with two visitors
 * in separate browser contexts: A makes a gig, a favorite and a set, downloads
 * the backup from Settings → Backup & restore, and B (a new visitor) restores
 * the file → A's gig, favorite and set are B's too; a replace asks first. The
 * backup link: A makes one, B pastes it and pulls → A's data arrives; A asks
 * for a new link → the old one answers 404 and B sees why. `pnpm test:e2e`
 * starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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

/** A gig, a favorite and a set only `clientId` has (the demo seed gives every visitor the same names). */
async function makeData(clientId, tag) {
  const gig = await api("/api/gigs", clientId, { method: "POST", body: JSON.stringify({ name: `${tag} Night` }) });
  assert.equal(gig.status, 201);
  const { tracks } = await (await api("/api/favorites", clientId)).json();
  const favorite = { spotify_id: `sp-${tag}`, name: `${tag} Anthem`, artist: "QA Collective", bpm: 124 };
  assert.equal((await api("/api/favorites", clientId, { method: "PUT", body: JSON.stringify({ tracks: [...tracks, favorite] }) })).status, 200);
  const set = await api("/api/setlists", clientId, { method: "POST", body: JSON.stringify({ name: `${tag} Set`, tracks: [{ spotify_id: `sp-${tag}`, position: 1 }] }) });
  assert.ok(set.ok, `set: ${set.status}`);
}

/** Whether `clientId` has the gig, favorite and set `makeData` made under `tag`. */
async function hasData(clientId, tag) {
  const { gigs } = await (await api("/api/gigs", clientId)).json();
  const { tracks } = await (await api("/api/favorites", clientId)).json();
  const { setlists } = await (await api("/api/setlists", clientId)).json();
  return {
    gig: gigs.some((g) => g.name === `${tag} Night`),
    favorite: tracks.some((t) => t.spotify_id === `sp-${tag}`),
    set: setlists.some((s) => s.name === `${tag} Set`),
  };
}

const settings = (page) => page.getByTestId("backup-restore");

test("download the backup, then a new visitor restores the file (merge; replace asks first)", async () => {
  const tag = `File${RUN}`;
  const A = clientIdFor(`backup-file-a-${RUN}`);
  const B = clientIdFor(`backup-file-b-${RUN}`);
  await makeData(A, tag);

  const a = await openPage(browser, { baseURL: BASE_URL, clientId: A });
  const b = await openPage(browser, { baseURL: BASE_URL, clientId: B });
  try {
    await a.page.goto("/settings");
    await a.page.getByRole("heading", { level: 1, name: "Settings" }).waitFor();
    const [download] = await Promise.all([a.page.waitForEvent("download"), settings(a.page).getByRole("button", { name: "Download backup" }).click()]);
    assert.match(download.suggestedFilename(), /^mixinkey-backup-\d{4}-\d{2}-\d{2}\.json$/);
    const file = await download.path();
    const backup = JSON.parse(await readFile(file, "utf8"));
    assert.equal(backup.app, "mixinkey");
    assert.ok(backup.data.gigs.some((g) => g.name === `${tag} Night`));
    assert.ok(!JSON.stringify(backup).includes(A), "the file carries no visitor id");

    assert.deepEqual(await hasData(B, tag), { gig: false, favorite: false, set: false });
    await b.page.goto("/settings");
    const restore = settings(b.page).getByRole("group", { name: "Restore" });
    assert.equal(await restore.getByRole("radio", { name: "Merge" }).getAttribute("aria-checked"), "true");

    // Replace asks before deleting anything; Cancel leaves everything as it was.
    await restore.getByRole("radio", { name: "Replace" }).click();
    await b.page.getByTestId("backup-file").setInputFiles(file);
    const confirm = b.page.getByRole("alertdialog", { name: "Replace everything here?" });
    await confirm.waitFor();
    assert.equal(await b.page.evaluate(() => document.activeElement?.textContent?.trim()), "Cancel");
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await confirm.waitFor({ state: "detached" });
    assert.deepEqual(await hasData(B, tag), { gig: false, favorite: false, set: false });

    await restore.getByRole("radio", { name: "Merge" }).click();
    await b.page.getByTestId("backup-file").setInputFiles(file);
    const result = b.page.getByTestId("restore-result");
    await result.waitFor();
    assert.match(await result.innerText(), /Restore finished[\s\S]*Added \d+ gigs?/);
    assert.deepEqual(await hasData(B, tag), { gig: true, favorite: true, set: true });

    // Restoring the same file again adds nothing.
    await b.page.getByTestId("backup-file").setInputFiles(file);
    await b.page.getByTestId("restore-result").getByText(/Nothing new to add\./).waitFor();

    // A non-backup file is turned away with a reason.
    await b.page.getByTestId("backup-file").setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from('{"hello":"world"}') });
    await settings(b.page).getByRole("alert").getByText("This file isn't a MixInKey backup.").waitFor();
  } finally {
    await a.context.close();
    await b.context.close();
  }
});

test("backup link: another device pulls it; a new link turns the old one off", async () => {
  const tag = `Link${RUN}`;
  const A = clientIdFor(`backup-link-a-${RUN}`);
  const B = clientIdFor(`backup-link-b-${RUN}`);
  await makeData(A, tag);

  const a = await openPage(browser, { baseURL: BASE_URL, clientId: A });
  const b = await openPage(browser, { baseURL: BASE_URL, clientId: B, viewport: "mobile" });
  try {
    await a.page.goto("/settings");
    const linkBlock = settings(a.page).getByRole("group", { name: "Backup link" });
    await linkBlock.getByRole("button", { name: "Make a backup link" }).click();
    const url = await a.page.getByTestId("backup-url").inputValue();
    assert.match(url, /\/api\/backup\/pull\/[A-Za-z0-9_-]{22,}$/);

    await b.page.goto("/settings");
    await b.page.getByLabel(/pull from another device/i).fill(url);
    await settings(b.page).getByRole("button", { name: "Pull", exact: true }).click();
    await b.page.getByTestId("restore-result").waitFor();
    assert.deepEqual(await hasData(B, tag), { gig: true, favorite: true, set: true });

    await linkBlock.getByRole("button", { name: "New link" }).click();
    await a.page.waitForFunction((old) => document.querySelector('[data-testid="backup-url"]')?.value !== old, url);
    const fresh = await a.page.getByTestId("backup-url").inputValue();
    assert.notEqual(fresh, url);
    const old = await fetch(url);
    assert.equal(old.status, 404);
    assert.match((await old.json()).error, /turned off or replaced/);
    assert.equal((await fetch(fresh)).status, 200);

    await b.page.getByLabel(/pull from another device/i).fill(url);
    await settings(b.page).getByRole("button", { name: "Pull", exact: true }).click();
    await settings(b.page).getByRole("alert").getByText(/turned off or replaced/).waitFor();

    await linkBlock.getByRole("button", { name: "Turn off" }).click();
    await linkBlock.getByRole("button", { name: "Make a backup link" }).waitFor();
    assert.equal((await fetch(fresh)).status, 404);
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
