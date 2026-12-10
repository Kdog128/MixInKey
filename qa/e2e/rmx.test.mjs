/**
 * "RMX this set" end to end (Phase 18). Needs `pnpm dev:mock`.
 * Seeds a Set Planner set from the mock catalog, checks the RMX panel's
 * moments, prep checklist and dismissals, then follows "Open in Studio" and
 * checks the task banner, including the wrong-file warning.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { renderFixture } from "../../lib/studio/fixtures.ts";
import { encodeWav } from "../../lib/studio/wav.ts";
import { BASE_URL, mockSetlist } from "./live-sync.mjs";
import { RMX_SET } from "./rmx.mjs";


let browser;
let setlist;
before(async () => {
  browser = await chromium.launch();
  setlist = await mockSetlist(BASE_URL, RMX_SET);
});
after(() => browser?.close());

async function openPlanner() {
  const context = await browser.newContext({ baseURL: BASE_URL });
  await context.addInitScript((t) => localStorage.setItem("dj-companion-setlist", JSON.stringify(t)), setlist);
  const page = await context.newPage();
  await page.goto("/setlist");
  // Headless Chromium parks the mouse at (0, 0), over the sidebar, which expands on hover and
  // covers the left of the wider (lg:max-w-5xl) Set Planner column at 1280 px. Move it off.
  await page.mouse.move(640, 10);
  const panel = page.getByRole("region", { name: "RMX this set" });
  await panel.getByText("RMX this set").waitFor();
  return { context, page, panel };
}

test("finds the set's RMX moments, best first, with a prep checklist", async () => {
  const { context, page, panel } = await openPlanner();
  try {
    const items = panel.getByRole("listitem");
    assert.equal(await items.count(), 5, "five shown before 'Show all'");
    assert.match(await items.nth(0).innerText(), /Clash rescue[\s\S]*#5 → #6: 9B into 4A clashes[\s\S]*Shift #6 −1 semitone/i);
    assert.match(await items.nth(1).innerText(), /Clash rescue[\s\S]*#6 → #7: 4A into 10A clashes[\s\S]*Shift #7 \+1 semitone/i);
    assert.match(await items.nth(2).innerText(), /Energy lift[\s\S]*#1–#4: 4 tracks at the same tempo and key/i);
    assert.match(await items.nth(3).innerText(), /Extended edit[\s\S]*#5 Somebody Like You Tonight is a radio edit \(3:21\)/i);
    await panel.getByRole("button", { name: /Show all 7/ }).click();
    assert.equal(await items.count(), 7);
    assert.match(await panel.getByText(/to prep · \d+ done/).innerText(), /^4 to prep · 0 done$/);

    await items.nth(3).getByRole("button", { name: "Mark prepped" }).click();
    assert.match(await panel.getByText(/to prep ·/).innerText(), /^3 to prep · 1 done$/);
    await items.nth(0).getByRole("button", { name: /^Dismiss/ }).click();
    await panel.getByRole("button", { name: "Show dismissed (1)" }).waitFor();

    await page.reload();
    await panel.getByText("3 to prep · 1 done").waitFor();
    await panel.getByRole("button", { name: "Show dismissed (1)" }).click();
    await panel.getByRole("button", { name: "Restore" }).click();
    await panel.getByText(/#5 → #6: 9B into 4A clashes/).waitFor();
  } finally {
    await context.close();
  }
});

test("opens the Studio with the task and warns about the wrong file", async () => {
  const { context, page, panel } = await openPlanner();
  try {
    await panel.getByRole("listitem").filter({ hasText: "radio edit" }).getByRole("link", { name: "Open in Studio" }).click();
    await page.waitForURL(/\/studio\?task=/);
    const banner = page.getByRole("region", { name: "RMX task" });
    await banner.getByText("Radio → extended edit of Somebody Like You Tonight.").waitFor();
    assert.match(await banner.innerText(), /Track A \(the track\): Odessa Kline – Somebody Like You Tonight · 125 BPM · 9B/);
    const apply = banner.getByRole("button", { name: "Apply radio → extended to Track A" });
    assert.equal(await apply.isDisabled(), true);
    await banner.getByText("Load Track A first.").waitFor();

    const song = renderFixture("instrumental-124-am");
    await page.locator("input[type=file]").first().setInputFiles({
      name: "Studio Fixture - Night Ferry.wav",
      mimeType: "audio/wav",
      buffer: Buffer.from(encodeWav([song.left, song.right], song.sampleRate, { bitDepth: 16 })),
    });
    await banner.getByText(/Track A reads .* the set has 9B/).waitFor({ timeout: 60_000 });
    await banner.getByText("Split Track A's stems first.").waitFor();

    await banner.getByRole("button", { name: "Close the RMX task" }).click();
    assert.equal(await banner.count(), 0);
    assert.equal(new URL(page.url()).search, "");
  } finally {
    await context.close();
  }
});
