/**
 * Venue memory (Phase 13): the seeded residencies, a venue's learned profile
 * from its reviewed gig, the DJ's read of the room overriding it,
 * recommendations with the venue as context, a gig's brief started from its
 * venue, and archiving. `pnpm test:e2e` starts the app in mock mode (or uses
 * BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const open = (viewport, key) => openPage(browser, { baseURL: BASE_URL, viewport, clientId: clientIdFor(`e2e-venues:${key}`) });

/** A recs engine answer (`/api/recommendations/next-track`): the fields the venue card reads. */
const pick = (name, artist, bpm, camelot) => ({ spotify_id: `stub-${name.replace(/\W+/g, "-")}`, name, artist, image: null, bpm, camelot, source: "cache", reason: "Already analysed in MixInKey" });
const ENGINE_PICKS = [
  pick("Midnight Savanna", "Zuri Nkosana", 122, "5A"),
  pick("Okada Ride", "Lagos Lowlight", 124, "8A"), // iced at Question Mark Tavern
  pick("Low End Theory Club", "Ezra Holm, Kito Reyes", 127, "5A"),
  pick("Lights on Lower Marsh", "Shy Margate", 133, "4A"),
];

test("a residency's profile is learned from its reviewed gig, and the DJ's read of the room wins", async () => {
  const { context, page } = await open("desktop", "profile");
  // The recs engine is the recs track's (lib/recs/). In mock mode its fixtures don't know the demo
  // catalog's UK garage, so nothing clears its style bar and the card shows the engine's reason.
  // Stub its answer so this covers the card's own logic: seeded with the track that landed best,
  // iced tracks left out, the room's peak tempo first.
  const asked = [];
  let answer = { tracks: ENGINE_PICKS, sources_used: ["cache"], empty: null, notes: [] };
  await page.route("**/api/recommendations/next-track", (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({ json: answer });
  });
  try {
    await page.goto("/gigs");
    await page.getByRole("complementary", { name: "Main navigation" }).getByRole("link", { name: "Venues", exact: true }).click();
    const list = page.getByRole("list", { name: "Your venues" });
    await list.getByRole("link", { name: /The Blue Light/ }).waitFor();
    assert.deepEqual((await list.getByRole("link").allInnerTexts()).map((t) => t.split("\n")[0]), ["Question Mark Tavern", "The Blue Light"]);
    // What each room has seen: the reviewed residency its last gig, count, tempo and genres; the other its upcoming gig.
    const tavernRow = await list.getByRole("link", { name: /Question Mark Tavern/ }).innerText();
    assert.match(tavernRow, /Last gig\s+\w{3}, \w{3} \d+/);
    assert.match(tavernRow, /1 gig/);
    assert.match(tavernRow, /Peak\s+\d+–\d+ BPM/);
    assert.match(tavernRow, /Genres\s+\S/);
    assert.match(await list.getByRole("link", { name: /The Blue Light/ }).innerText(), /Next gig[\s\S]*Tempo and genres show once a gig here is reviewed/);

    await list.getByRole("link", { name: /Question Mark Tavern/ }).click();
    const room = page.getByRole("region", { name: "The room" });
    await room.getByText("Learned from 1 reviewed gig").waitFor();
    assert.deepEqual(await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link").allInnerTexts(), ["Venues"]);
    await room.getByText("around 23:30").waitFor();
    assert.match(await room.innerText(), /Landed here\s+Pirate Radio Sunday/i);
    assert.match(await room.innerText(), /Iced here\s+Ashanti Gold/i);
    await page.getByRole("region", { name: "Gigs here" }).getByRole("link", { name: /Question Mark Tavern Thursday/ }).waitFor();

    // Recommendations with the venue as context: Okada Ride (iced) goes, the learned peak (129–132 BPM) first.
    const fit = page.getByRole("region", { name: "Tracks that fit this room" });
    const showsPicks = async (names) => {
      await fit.getByRole("listitem").first().getByText(names[0], { exact: true }).waitFor();
      assert.deepEqual((await fit.getByRole("listitem").allInnerTexts()).map((t) => t.split("\n")[0]), names);
    };
    await showsPicks(["Lights on Lower Marsh", "Midnight Savanna", "Low End Theory Club"]);
    assert.match(await fit.innerText(), /What mixes out of Pirate Radio Sunday/);
    const [{ track2, exclude_spotify_ids }] = asked;
    assert.deepEqual([track2.name, track2.artist, track2.bpm, track2.camelot], ["Pirate Radio Sunday", "Dex Carrow", 130, "5A"]);
    assert.ok(exclude_spotify_ids.includes(track2.spotify_id));

    const read = page.getByRole("form", { name: "Your read of the room" });
    await read.getByLabel("Peak BPM from").fill("126");
    await read.getByLabel("Peak BPM to").fill("130");
    // No space after the comma: once saved it reads back as "UK garage, 2-step" and still counts as saved.
    await read.getByLabel("Genres that work").fill("UK garage,2-step");
    await read.getByRole("button", { name: "Save read" }).click();
    await room.getByText("126–130 BPM").waitFor();
    await room.getByText("UK garage, 2-step").waitFor();
    await read.getByRole("status").filter({ hasText: "Saved" }).waitFor();
    assert.equal(await read.getByRole("button", { name: "Save read" }).isDisabled(), true);
    // The DJ's tempo now leads the recommendations too.
    await showsPicks(["Low End Theory Club", "Midnight Savanna", "Lights on Lower Marsh"]);

    // No picks: the card says why, in the engine's words (minus the re-roll hint; the card has no dice).
    const why = "Nothing that mixes from 5A matched the style of “Pirate Radio Sunday” closely enough, so there are no filler picks.";
    answer = { tracks: [], sources_used: [], empty: { code: "low_quality", message: `${why} Roll the dice to look wider.` }, notes: [] };
    await page.reload();
    await fit.getByRole("status").waitFor();
    assert.equal(await fit.getByRole("status").innerText(), why);
    assert.equal(await fit.getByRole("list").count(), 0);
  } finally {
    await context.close();
  }
});

test("a gig picks its venue and starts its brief from the venue's profile", async () => {
  const { context, page } = await open("mobile", "brief");
  try {
    await page.goto("/gigs");
    await page.getByRole("link", { name: /Rooftop Day Party/ }).click();
    const card = page.getByRole("region", { name: "Venue" });
    const pick = card.getByLabel(/^Where you.re playing/);
    await pick.waitFor();
    assert.equal(await pick.inputValue(), "");
    await pick.selectOption({ label: "Question Mark Tavern · residency" });
    await card.getByText("Learned from 1 reviewed gig").waitFor();

    assert.equal(await card.getByRole("link", { name: "Manage venues" }).getAttribute("href"), "/gigs/venues");
    await card.getByRole("button", { name: "Add the venue to the brief" }).click();
    await card.getByRole("status").filter({ hasText: "The brief starts from this venue" }).waitFor();
    const brief = await page.getByRole("form", { name: "Details" }).getByLabel("Brief").inputValue();
    assert.match(brief, /^Question Mark Tavern, San Francisco, a room of about 90 \(residency\)\. .*Peaks around 23:30 at \d+–\d+ BPM\./);
    assert.match(brief, /\n\nRooftop day party for about 80 friends/);

    await page.reload();
    assert.equal(await page.getByRole("region", { name: "Venue" }).getByLabel(/^Where you.re playing/).locator("option:checked").innerText(), "Question Mark Tavern · residency");
  } finally {
    await context.close();
  }
});

test("add a venue, then archive it", async () => {
  const { context, page } = await open("desktop", "archive");
  try {
    await page.goto("/gigs/venues");
    const form = page.getByRole("form", { name: "New venue" });
    await form.getByLabel("Name").fill("Warehouse 9");
    await form.getByLabel("City (optional)").fill("Oakland");
    await form.getByRole("button", { name: "Add venue" }).click();
    await page.getByRole("heading", { level: 1, name: "Warehouse 9" }).waitFor();
    await page.getByRole("region", { name: "The room" }).getByText("No reviewed gigs here yet").waitFor();
    assert.equal(await page.title(), "Warehouse 9 | MixInKey");
    await page.getByRole("region", { name: "Tracks that fit this room" }).getByText(/Once a track lands here/).waitFor();

    await page.getByRole("button", { name: "Archive venue" }).click();
    await page.getByText(/^Archived: hidden from venue lists/).waitFor();
    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Venues" }).click();
    const list = page.getByRole("list", { name: "Your venues" });
    await list.getByRole("link", { name: /The Blue Light/ }).waitFor();
    assert.equal(await list.getByRole("link", { name: /Warehouse 9/ }).count(), 0);
    await page.getByRole("button", { name: "Show archived (1)" }).click();
    await list.getByRole("link", { name: /Warehouse 9/ }).waitFor();
  } finally {
    await context.close();
  }
});
