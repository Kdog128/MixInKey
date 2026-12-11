/**
 * Festival Match (Phase 7b), end to end in mock mode: from the Tools nav to
 * `/festival`; a pasted lineup (the example) scored into must-see / maybe /
 * skip with reasons from the demo visitor's played sets, a quiz and a
 * never-play mark; then a festival page looked up through mock Perplexity
 * (and the same page again, answered from the cache), and a login-walled
 * address refused; the phone layout stacks the tiers. `pnpm test:e2e`
 * starts the app in mock mode (or uses BASE_URL).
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
  // Compile the page and its routes before the first click (next dev compiles on demand).
  for (const path of ["/festival", "/api/festival"]) await fetch(`${BASE_URL}${path}`).catch(() => undefined);
});
after(() => browser?.close());

const api = async (path, clientId, init = {}) => {
  const res = await fetch(`${BASE_URL}${path}`, { ...init, headers: { "Content-Type": "application/json", "x-client-id": clientId, ...init.headers } });
  return { status: res.status, body: await res.json() };
};

/** The act names listed under a tier, in order. */
const tierActs = (page, label) => page.getByRole("list", { name: label, exact: true }).locator(":scope > li").evaluateAll((items) => items.map((li) => li.dataset.act));

const actCard = (page, name) => page.locator(`[data-act="${name}"]`);

test("paste a lineup → must-see / maybe / skip with reasons from the DJ's sets, quiz and lists", async () => {
  const clientId = clientIdFor(`e2e-festival-paste:${RUN}`);
  // A quiz (UK garage + Afro house yes, disco no) and a never-play mark, so every tier has a reason to exist.
  assert.equal((await api("/api/taste", clientId, { method: "PUT", body: JSON.stringify({ answers: { q2: "b", q5: "b", q7: "b", q8: "a" } }) })).status, 200);
  const marked = await api("/api/graveyard", clientId, {
    method: "PUT",
    body: JSON.stringify({ track: { title: "Rue de la Nuit", artist: "Felix Ambrose" }, list: "never", context: "review" }),
  });
  assert.equal(marked.status, 200);

  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "desktop", clientId });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  try {
    await page.goto("/taste");
    await page.getByRole("navigation").getByRole("link", { name: "Festival Match" }).first().click();
    await page.waitForURL("**/festival");
    await page.getByRole("heading", { level: 1, name: "Festival Match" }).waitFor();

    const box = page.getByLabel("The lineup");
    await page.getByRole("button", { name: "Try an example" }).click();
    assert.match(await box.inputValue(), /^SUNBURST WEEKENDER 2026/);
    await box.fill(`${await box.inputValue()}\nFelix Ambrose`);
    await page.getByText("16 acts found").waitFor();
    await page.getByRole("button", { name: "Match the lineup" }).click();

    const results = page.getByTestId("festival-results");
    await results.waitFor({ timeout: 60_000 });
    await page.getByRole("heading", { name: "Your lineup" }).waitFor();
    assert.match(await results.innerText(), /16 acts · \d+ must-see · \d+ maybe · \d+ skip/);
    assert.match(await results.innerText(), /Matched against\s*your quiz \(4 of 10\) · 6 played sets · 1 track on your lists/i);

    const mustSee = await tierActs(page, "Must-see");
    const maybe = await tierActs(page, "Maybe");
    const skip = await tierActs(page, "Skip");
    for (const name of ["Kayla Strand", "Dex Carrow", "Amani Sol b2b Zuri Nkosana"]) assert.ok(mustSee.includes(name), `${name} is a must-see (${mustSee})`);
    for (const name of ["Nova Reyes", "Kaleo Drift"]) assert.ok(maybe.includes(name), `${name} is a maybe (${maybe})`);
    assert.ok(skip.includes("Roller Union"), `Roller Union is a skip (${skip})`);
    assert.equal(mustSee.length + maybe.length + skip.length, 16);

    const kayla = actCard(page, "Kayla Strand");
    assert.match(await kayla.innerText(), /Friday · Main Stage/);
    assert.match(await kayla.innerText(), /High confidence/);
    assert.match(await kayla.innerText(), /You've played 4 of their tracks in all 6 of your sets/);
    assert.match(await actCard(page, "Roller Union").innerText(), /Their sound is outside your lanes: disco, funk/);
    assert.match(await actCard(page, "Felix Ambrose").innerText(), /“Rue de la Nuit” is on your never-play list/);
    assert.match(await actCard(page, "Nova Reyes").innerText(), /Low confidence[\s\S]*No data on them yet/);
    await page.getByTestId("festival-thin-taste").getByRole("link", { name: "take the 10-question taste quiz" }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test("a festival page through mock Perplexity, the same page again from the cache, a login-walled page refused; phone layout", async () => {
  const clientId = clientIdFor(`e2e-festival-url:${RUN}`);
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport: "mobile", clientId });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  try {
    await page.goto("/festival");
    const url = page.getByLabel("Or a festival page");
    const lookUp = page.getByRole("button", { name: "Look it up" });

    await url.fill("https://www.facebook.com/events/123");
    await lookUp.click();
    await page.getByText(/only shows its pages after you log in/).waitFor();

    const address = `https://goldenhour-${RUN}.example.org/lineup`;
    await url.fill(address);
    await lookUp.click();
    await page.getByRole("heading", { name: "Golden Hour Weekender 2026" }).waitFor({ timeout: 60_000 });
    const results = page.getByTestId("festival-results");
    assert.match(await results.innerText(), /10–12 July 2026 · Oakland, California/);
    assert.match(await results.innerText(), /Researched just now with Perplexity/);
    assert.match(await results.innerText(), /16 acts/);
    assert.match(await actCard(page, "Dex Carrow b2b Shy Margate").innerText(), /Friday · Main Stage/);

    // Phone: the tiers stack, must-see first.
    const tops = await page.locator("[data-tier]").evaluateAll((sections) => sections.map((s) => [s.dataset.tier, Math.round(s.getBoundingClientRect().top), Math.round(s.getBoundingClientRect().left)]));
    assert.deepEqual(tops.map(([tier]) => tier), ["must_see", "maybe", "skip"]);
    assert.ok(tops[0][1] < tops[1][1] && tops[1][1] < tops[2][1], `stacked: ${JSON.stringify(tops)}`);
    assert.equal(new Set(tops.map(([, , left]) => left)).size, 1);

    await lookUp.click();
    await page.getByText(/From an earlier lookup of this page/).waitFor({ timeout: 60_000 });
    const { body } = await api("/api/festival", clientId);
    assert.deepEqual(body.research, { paused: false, code: null, reason: null });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
