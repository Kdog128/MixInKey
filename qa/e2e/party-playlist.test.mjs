/**
 * The collaborative party playlist (Phase 5c): on a new gig's page the DJ
 * shares a party link; a friend on a phone (its own browser context, no
 * login) opens `/party/<token>`, searches and suggests tracks. Suggestions
 * show up in the gig page's moderation queue: Add puts one in the gig's pool
 * through the pool's own import (read back through the gig API and on the
 * page), Reject turns one down, and the friend's page shows what happened to
 * each. Strong language in what they write is turned away. `pnpm test:e2e`
 * starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const RUN = Date.now();
const GIG = "Garden Party";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const api = (path, clientId, init = {}) => fetch(`${BASE_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", "x-client-id": clientId, ...init.headers } });

async function pick(page, query, name) {
  await page.getByTestId("guest-search").fill(query);
  await page.getByTestId("guest-results").getByRole("button").filter({ hasText: name }).first().click();
  await page.getByTestId("guest-compose").getByText(name, { exact: true }).waitFor();
}

test("a friend suggests tracks from a phone; the DJ adds one to the gig's pool and turns one down; strong language is turned away", async () => {
  const clientId = clientIdFor(`e2e-party-playlist:dj:${RUN}`);
  const created = await api("/api/gigs", clientId, { method: "POST", body: JSON.stringify({ name: GIG, gig_date: "2026-12-19" }) });
  assert.equal(created.status, 201);
  const { gig } = await created.json();

  const dj = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId });
  const friend = await openPage(browser, { baseURL: BASE_URL, viewport: "mobile", clientId: clientIdFor(`e2e-party-playlist:friend:${RUN}`) });
  const errors = [];
  for (const { page } of [dj, friend]) page.on("pageerror", (err) => errors.push(err.message));
  try {
    // The DJ shares the party link from the gig page.
    await dj.page.goto(`/gigs/${gig.id}`);
    const party = dj.page.getByTestId("party-section");
    await party.getByRole("button", { name: "Share a party link" }).click();
    const url = new URL(await party.getByTestId("party-url").textContent());
    assert.match(url.pathname, /^\/party\/[A-Za-z0-9_-]{22,}$/);
    await party.getByRole("img", { name: "QR code for the party playlist" }).waitFor();
    await party.getByText("No suggestions waiting. New ones show up here.").waitFor();

    // A friend opens it on a phone: the gig's name and date, search, suggest.
    await friend.page.goto(url.pathname);
    await friend.page.getByRole("heading", { level: 1, name: GIG }).waitFor();
    await friend.page.getByText("Add tracks for the party").waitFor();
    await pick(friend.page, "garage gospel", "Garage Gospel");
    await friend.page.getByTestId("guest-name").fill("Sam");
    await friend.page.getByTestId("guest-message").fill("This one always gets us going");
    await friend.page.getByRole("button", { name: "Suggest it" }).click();
    await friend.page.getByTestId("guest-sent").getByText("Suggested", { exact: true }).waitFor();
    const mine = friend.page.getByTestId("guest-mine").getByRole("listitem");
    await mine.filter({ hasText: "Garage Gospel" }).getByText("Waiting for the DJ").waitFor();

    // Strong language in the message: turned away, nothing reaches the DJ.
    await friend.page.getByRole("button", { name: "Suggest another" }).click();
    await pick(friend.page, "pager", "Pager");
    await friend.page.getByTestId("guest-message").fill("this is the sh!t");
    await friend.page.getByRole("button", { name: "Suggest it" }).click();
    assert.equal(await friend.page.getByTestId("guest-error").textContent(), "Let's keep it friendly — try that without the strong language.");

    // The DJ's queue (polled) shows the suggestion with who sent it; Add puts it in the pool.
    const suggestion = party.getByTestId("party-suggestion").filter({ hasText: "Garage Gospel" });
    await suggestion.waitFor({ timeout: 30_000 });
    assert.match(await suggestion.innerText(), /Sam · “This one always gets us going”/);
    await party.getByText("1 to review").waitFor();
    await suggestion.getByRole("button", { name: "Add suggestion Garage Gospel to the pool" }).click();
    await dj.page.getByText("In the pool.").waitFor();
    await party.getByTestId("party-decided").getByText("Decided: 1 added · 0 turned down").waitFor();
    await dj.page.getByRole("list", { name: "Track pool" }).getByText("Garage Gospel").first().waitFor();
    const { dig } = await (await api(`/api/gigs/${gig.id}`, clientId)).json();
    const added = dig.pool.find((t) => t.title === "Garage Gospel");
    assert.ok(added, "in the gig's pool");
    assert.match(added.reason ?? "", /Suggested by Sam on the party playlist/);
    await mine.filter({ hasText: "Garage Gospel" }).getByText("Added by the DJ").waitFor();

    // A second suggestion, the same text without the language; the DJ turns it down.
    await friend.page.getByTestId("guest-message").fill("Trust me on this one");
    await friend.page.getByRole("button", { name: "Suggest it" }).click();
    await friend.page.getByTestId("guest-sent").waitFor();
    // The gig page polls every 15 s; a reload shows it at once.
    await dj.page.reload();
    const second = party.getByTestId("party-suggestion").filter({ hasText: "Pager" });
    await second.waitFor();
    // A reject that fails, with the reload after it failing too: the suggestion goes back to waiting and the DJ is told.
    const partyCalls = (url) => new URL(url).pathname.startsWith(`/api/gigs/${gig.id}/party`);
    await dj.page.route(partyCalls, (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Database unavailable." }) }));
    await second.getByRole("button", { name: "Reject suggestion Pager" }).click();
    await dj.page.getByText("Couldn't turn it down").waitFor();
    await second.getByRole("button", { name: "Reject suggestion Pager" }).waitFor();
    await party.getByText("1 to review").waitFor();
    await dj.page.unroute(partyCalls);
    await second.getByRole("button", { name: "Reject suggestion Pager" }).click();
    await party.getByTestId("party-decided").getByText("Decided: 1 added · 1 turned down").waitFor();
    await mine.filter({ hasText: "Pager" }).getByText("Not this time").waitFor();
    const later = await (await api(`/api/gigs/${gig.id}`, clientId)).json();
    assert.equal(later.dig.pool.some((t) => t.title === "Pager"), false);
    assert.equal(later.dig.bench.some((t) => t.title === "Pager"), false);

    // A turn-off that fails says so, and the link stays up (it still works).
    const partyApi = (url) => new URL(url).pathname === `/api/gigs/${gig.id}/party`;
    await dj.page.route(partyApi, (route) =>
      route.request().method() === "DELETE" ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Database unavailable." }) }) : route.continue()
    );
    await party.getByRole("button", { name: "Turn off" }).click();
    await party.getByRole("alert").getByText("Couldn't turn the link off, so it still works. Database unavailable.").waitFor();
    await party.getByTestId("party-link").waitFor();
    await dj.page.unroute(partyApi);

    // Turned off: the friend's link stops working.
    await party.getByRole("button", { name: "Turn off" }).click();
    await party.getByRole("button", { name: "Share a party link" }).waitFor();
    await friend.page.reload();
    await friend.page.getByTestId("guest-gone").getByText(/expired or was turned off/).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await friend.context.close();
    await dj.context.close();
  }
});
