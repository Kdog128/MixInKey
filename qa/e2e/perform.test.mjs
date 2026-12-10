/**
 * The `/perform` launcher (Phase 1): the Set Planner's "Perform this set →"
 * opens it with the working set preselected; a gig or a saved set can be
 * picked; the Live sync panel (phases 10–18 track) follows the chosen set.
 * `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, loadLargestSavedSet, openPage } from "../harness.mjs";
import { ddj400 } from "../../lib/midi/ddj-400.fixture.ts";
import { installFakeMidi, playMidi } from "./fake-midi.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const open = (viewport, key) => openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-perform:${key}`) });

test("Set Planner: Live sync has moved out; 'Perform this set →' opens /perform with the working set", async () => {
  const { context, page } = await open("desktop", "planner");
  try {
    await page.goto("/setlist");
    const perform = () => page.getByRole("link", { name: "Perform this set" });
    assert.equal(await page.getByRole("button", { name: "Live sync" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: "Perform this set" }).isDisabled(), true);

    await loadLargestSavedSet(page);
    assert.equal(await perform().getAttribute("href"), "/perform?set=local&name=UKG+Peak+Hour");
    await perform().click();
    await page.waitForURL("**/perform?set=local&name=UKG+Peak+Hour");

    assert.equal(await page.getByRole("radio", { name: /UKG Peak Hour.*what's in the Set Planner now/ }).isChecked(), true);
    const set = page.getByRole("region", { name: "UKG Peak Hour" });
    await set.getByText("Set Planner · working set").waitFor();
    await set.getByText("8 tracks · about 48 min").waitFor();
    await set.getByRole("button", { name: "Connect controller" }).waitFor();
    const order = page.getByRole("region", { name: "Running order" }).getByRole("listitem");
    assert.equal(await order.count(), 8);
    assert.match(await order.first().innerText(), /Tension Wire/);
  } finally {
    await context.close();
  }
});

test("picks a gig's set or a saved set; gigs without a set can't be picked", async () => {
  const { context, page } = await open("mobile", "picker");
  try {
    await page.goto("/perform?set=local");
    const picker = page.getByRole("radiogroup", { name: "Set to perform" });
    assert.equal(await picker.getByRole("radio", { name: /Working set/ }).isDisabled(), true);
    assert.equal(await picker.getByRole("radio", { name: /Rooftop Day Party/ }).isDisabled(), true);

    await picker.getByRole("radio", { name: /Blue Light Friday/ }).check();
    const gigSet = page.getByRole("region", { name: "UKG Peak Hour" });
    await gigSet.getByText("Gig · Blue Light Friday").waitFor();
    assert.match(page.url(), /\/perform\?gig=[0-9a-f-]{36}$/);

    await picker.getByRole("radio", { name: /Friday Warm-up/ }).check();
    const saved = page.getByRole("region", { name: "Friday Warm-up — Deep & Afro" });
    await saved.getByText("Saved set", { exact: true }).waitFor();
    await saved.getByText("6 tracks · about 36 min").waitFor();
    assert.match(page.url(), /\/perform\?set=[0-9a-f-]{36}$/);

    await page.reload();
    await page.getByRole("region", { name: "Friday Warm-up — Deep & Afro" }).waitFor();
    assert.equal(await picker.getByRole("radio", { name: /Friday Warm-up/ }).isChecked(), true);
  } finally {
    await context.close();
  }
});

test("Live sync follows the picked set and marks it in the running order", async () => {
  const { context, page } = await open("desktop", "live");
  try {
    await installFakeMidi(context);
    await page.goto("/perform?set=local");
    await page.getByRole("radio", { name: /Blue Light Friday/ }).check();
    await page.getByRole("button", { name: "Connect controller" }).click();
    await page.getByText("DDJ-400 mapping").waitFor();

    await playMidi(page, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]);
    await playMidi(page, [...ddj400.load(1), ...ddj400.load(2), ...ddj400.play(1)]);
    const order = page.getByRole("region", { name: "Running order" });
    await order.locator('[aria-current="true"]').getByText("Tension Wire").waitFor();

    await page.getByRole("button", { name: "Next", exact: true }).click();
    await order.locator('[aria-current="true"]').getByText("Pirate Radio Sunday").waitFor();
  } finally {
    await context.close();
  }
});
