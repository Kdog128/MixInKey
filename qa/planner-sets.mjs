/**
 * Set Planner fixtures for QA scenes and e2e tests: named sets of mock-catalog
 * tracks, loaded into the planner's working set (localStorage
 * `dj-companion-setlist`) through the app's own search and features APIs, so
 * names, artwork, BPM and keys are exactly what a DJ adding them would get.
 *
 * Mock mode only. Key exports: `PLANNER_SETS`, `seedPlannerSet`.
 */

/** Catalog titles (prefix match on the search result's name), in set order. */
export const PLANNER_SETS = {
  /** The bug-log case: four tracks spanning 122–127 BPM. */
  four: ["Glasshouse", "Hold the Light", "Somebody Like You Tonight", "Backroom Ritual"],
  /** The bug-log clipping case: six tracks (the first six of `eight`). */
  six: ["Low Tide Signals", "Umoya", "Kwaito Memory", "Okada Ride", "Lagos Heat", "Calle Caliente"],
  /** A short night with all three phases: build 121 → 124, peak 128/127, comedown 115. */
  five: ["Low Tide Signals", "Okada Ride", "Shake the Room", "Backroom Ritual", "Lanterns in Kyoto"],
  /** A warm-up into peak, 121 → 128, ending on a key clash. */
  eight: [
    "Low Tide Signals",
    "Umoya",
    "Kwaito Memory",
    "Okada Ride",
    "Lagos Heat",
    "Calle Caliente",
    "Backroom Ritual",
    "Tension Wire",
  ],
  /** A whole night: deep → house → tech → UK garage peak → comedown. */
  twenty: [
    "Paper Lanterns",
    "Moss & Marble",
    "Night Garden",
    "Low Tide Signals",
    "Glasshouse",
    "Copper Skies",
    "Hold the Light",
    "Piano in the Rain",
    "Somebody Like You Tonight",
    "Jack the Groove",
    "Backroom Ritual",
    "Shake the Room",
    "Rooftop in Peckham",
    "Pager",
    "Two Step Romance",
    "Overtime",
    "Pirate Radio Sunday",
    "Garage Gospel",
    "Mirage",
    "Lanterns in Kyoto",
  ],
};

/**
 * Replaces the planner's working set with `set` (a `PLANNER_SETS` name or a
 * list of titles) and reloads `/setlist`. Returns the stored rows.
 */
export async function seedPlannerSet(page, set) {
  const titles = typeof set === "string" ? PLANNER_SETS[set] : set;
  if (!titles) throw new Error(`Unknown planner set ${set}`);
  if (!page.url().startsWith("http")) await page.goto("/setlist");
  const rows = await page.evaluate(async (titles) => {
    const picks = [];
    for (const title of titles) {
      const res = await fetch(`/api/spotify/search?q=${encodeURIComponent(title)}`);
      const { tracks = [] } = await res.json();
      const hit = tracks.find((t) => t.name.toLowerCase().startsWith(title.toLowerCase()));
      if (!hit) throw new Error(`No catalog track "${title}"`);
      picks.push(hit);
    }
    const res = await fetch("/api/spotify/features", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tracks: picks }),
    });
    const { features = [] } = await res.json();
    const rows = picks.map((t, i) => {
      const f = features[i] ?? {};
      return {
        spotify_id: t.id,
        position: i + 1,
        name: t.name,
        artist: t.artist,
        album: t.album,
        image: t.image,
        bpm: f.bpm ?? null,
        original_bpm: f.bpm ?? null,
        musical_key: f.musical_key ?? null,
        camelot_label: f.camelot?.label ?? null,
        duration_ms: t.duration_ms ?? 0,
      };
    });
    localStorage.setItem("dj-companion-setlist", JSON.stringify(rows));
    return rows;
  }, titles);
  await page.goto("/setlist");
  return rows;
}
