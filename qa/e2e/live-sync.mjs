/**
 * Shared setup for the Live sync e2e test and evidence captures: a Set
 * Planner set built from the mock catalog, a fake DDJ-400 and the panel open
 * and connected. Needs the app in mock mode (`pnpm dev:mock`).
 */
import { openPage } from "../harness.mjs";
import { installFakeMidi } from "./fake-midi.mjs";

export const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
export const SET_QUERIES = ["Midnight Telephone", "Bongo Fever", "Lagos Heat"];

/** Set Planner tracks built from the mock catalog through the real search and features routes. */
export async function mockSetlist(baseURL = BASE_URL, queries = SET_QUERIES) {
  const found = await Promise.all(
    queries.map(async (q) => {
      const res = await fetch(`${baseURL}/api/spotify/search?q=${encodeURIComponent(q)}`);
      return (await res.json()).tracks[0];
    })
  );
  const res = await fetch(`${baseURL}/api/spotify/features`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tracks: found }),
  });
  const { features } = await res.json();
  return found.map((t, i) => ({
    spotify_id: t.id,
    position: i + 1,
    name: t.name,
    artist: t.artist,
    album: t.album,
    image: t.image,
    bpm: features[i].bpm,
    original_bpm: features[i].bpm,
    musical_key: features[i].musical_key,
    camelot_label: features[i].camelot?.label ?? null,
    duration_ms: t.duration_ms,
  }));
}

/** Set Planner with a seeded set, a fake DDJ-400 and Live sync open and connected. */
export async function openLiveSync(browser, { viewport = "desktop", setlist, contextOptions } = {}) {
  const { context, page } = await openPage(browser, { baseURL: BASE_URL, viewport, ...contextOptions });
  await installFakeMidi(context);
  await context.addInitScript((tracks) => localStorage.setItem("dj-companion-setlist", JSON.stringify(tracks)), setlist);
  await page.goto("/setlist");
  await page.getByRole("button", { name: "Live sync" }).click();
  await page.getByRole("button", { name: "Connect controller" }).click();
  await page.getByText("DDJ-400 mapping").waitFor();
  return { context, page };
}

