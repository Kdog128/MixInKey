/**
 * AI picks under What's Next: when every pick in the AI's answer is already
 * listed in What's Next (so the AI section hides them all), asking again must
 * ask past the tracks on screen, or the cached answer comes back and nothing
 * new ever appears. What's Next and the agent route are stubbed so the lists
 * are fixed. `pnpm test:e2e` starts the app in mock mode (or uses BASE_URL).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { clientIdFor, openPage, pickTrack, settle, waitForCompatibility } from "../harness.mjs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser?.close());

const track = (spotify_id, name) => ({
  spotify_id,
  name,
  artist: "E2E Artist",
  image: null,
  bpm: 126,
  camelot: "7A",
  compatibility: { type: "perfect", label: "Perfect Match", score: 100, description: "Identical key — seamless mix" },
  reason: "Fits the groove",
});
const SHOWN = [track("e2e-next-1", "Shown Track One"), track("e2e-next-2", "Shown Track Two")];

test("asking AI again after an answer that's all on screen asks past the shown tracks", async () => {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, clientId: clientIdFor("e2e-ai-picks") });
  try {
    await page.route("**/api/recommendations/next-track*", (route) => route.fulfill({ json: { tracks: SHOWN, notes: [] } }));
    const asks = [];
    await page.route("**/api/recommendations/agent", (route) => {
      const body = route.request().postDataJSON();
      if (body.cached_only) return route.fulfill({ json: { status: "ok", picks: [], cached: false } });
      asks.push(body);
      // First answer: only tracks What's Next already lists. After that, one new track.
      const picks = asks.length === 1 ? SHOWN : [track("e2e-fresh-ai-pick", "Fresh AI Pick")];
      return route.fulfill({ json: { status: "ok", picks } });
    });

    await page.goto("/");
    await settle(page);
    await pickTrack(page, "Track 1", "low tide", "Low Tide Signals");
    await pickTrack(page, "Track 2", "rubber floor", "Rubber Floor");
    await waitForCompatibility(page);
    await page.getByText("Shown Track One").first().waitFor();
    const askAi = page.getByRole("button", { name: "Ask AI for picks" });

    await askAi.click();
    await page.getByRole("status").filter({ hasText: "The AI found nothing new" }).waitFor();
    await askAi.click();
    await page.getByText("Fresh AI Pick").waitFor();

    assert.equal(asks.length, 2);
    assert.equal(asks[0].exclude, undefined, "a first ask stays unfiltered, so its cache can be reused");
    assert.deepEqual([...(asks[1].exclude ?? [])].sort(), SHOWN.map((t) => t.spotify_id).sort());
  } finally {
    await context.close();
  }
});
