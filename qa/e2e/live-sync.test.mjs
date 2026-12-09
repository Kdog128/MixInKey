/**
 * Live sync end to end, with a simulated DDJ-400 (Phase 10).
 *
 * Needs the app running in mock mode: `pnpm dev:mock`, then
 * `pnpm test:e2e` (BASE_URL defaults to http://localhost:3000).
 * Plays the DDJ-400's real MIDI bytes into a fake Web MIDI port and checks
 * that the Set Planner's Live sync panel follows a two-deck blend, takes a
 * manual override, learns a control and asks the DDJ-400 for its positions.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { ddj400 } from "../../lib/midi/ddj-400.fixture.ts";
import { DDJ_400_POSITION_QUERY } from "../../lib/midi/mapping.ts";
import { playMidi } from "./fake-midi.mjs";
import { mockSetlist, openLiveSync } from "./live-sync.mjs";

const slot = (page, label) => page.getByText(label, { exact: true }).locator("xpath=..");

let browser;
let setlist;
before(async () => {
  browser = await chromium.launch();
  setlist = await mockSetlist();
});
after(() => browser?.close());

test("follows a blend from deck 1 to deck 2 and takes a manual override", async () => {
  const { context, page } = await openLiveSync(browser, { setlist });
  try {
    await playMidi(page, [...ddj400.crossfader(64), ...ddj400.fader(1, 127), ...ddj400.fader(2, 0)]);
    await playMidi(page, [...ddj400.load(1), ...ddj400.load(2), ...ddj400.play(1)]);
    await assert.doesNotReject(slot(page, "Now playing").getByText("#1 Midnight Telephone").waitFor());
    assert.match(await slot(page, "Up next").innerText(), /#2 Bongo Fever/);

    await playMidi(page, [...ddj400.play(2), ...ddj400.fader(2, 127)]);
    await page.getByText("Blending").waitFor();
    await playMidi(page, ddj400.fader(1, 0));
    await slot(page, "Now playing").getByText("#2 Bongo Fever").waitFor();
    assert.match(await slot(page, "Up next").innerText(), /#3 Lagos Heat/);

    await page.getByText(/Session log/).click();
    for (const line of [
      "#1 Midnight Telephone started on Deck 1",
      "Blend from #1 Midnight Telephone into #2 Bongo Fever",
      "Now playing #2 Bongo Fever",
      "#1 Midnight Telephone out on Deck 1",
    ]) {
      await page.getByText(line, { exact: true }).waitFor();
    }

    await page.getByRole("button", { name: "Next", exact: true }).click();
    await slot(page, "Now playing").getByText("#3 Lagos Heat").waitFor();
    await page.getByText("Now playing #3 Lagos Heat (set by hand)").waitFor();
  } finally {
    await context.close();
  }
});

test("learns a control and reads DDJ-400 positions over SysEx", async () => {
  const { context, page } = await openLiveSync(browser, { setlist });
  try {
    await page.getByRole("button", { name: "Read positions" }).click();
    await page.getByText("Positions read.").waitFor();
    const fake = await page.evaluate(() => window.__fakeMidi);
    assert.deepEqual(fake.requests, [false, true], "plain access on connect, SysEx only on request");
    assert.deepEqual(fake.sent, [DDJ_400_POSITION_QUERY]);

    await page.getByRole("button", { name: "Learn controls" }).click();
    const row = page.getByRole("listitem").filter({ hasText: "Deck 1 Play" });
    await row.getByRole("button", { name: "Learn" }).click();
    // Straight after the click: the listener must already be learning.
    await playMidi(page, [[0x92, 0x10, 0x7f]]);
    await row.getByText("Note 16 · ch 3").waitFor();
    await page.getByRole("listitem").filter({ hasText: "Deck 1 Cue" }).getByText("Press or move it…").waitFor();
  } finally {
    await context.close();
  }
});
