/**
 * Before/after scenes per phase, for `qa/pairs.mjs` (CONVENTIONS.md
 * "Screenshot policy": one labeled pair per visible change, same scene,
 * camera and time of day; no look-alikes; invisible changes get numbers).
 *
 * Each phase entry has the half labels and a list of scenes:
 *   { id, title (what changed), viewport: "desktop" | "mobile",
 *     steps: async (page, h) => void, fullPage?: boolean }
 * `steps` runs identically against the base and head servers; a throwing step
 * is logged and the shot is still taken at whatever state the page reached
 * (e.g. search erroring on keyless `main`). `h` is the harness module.
 *
 * To add a phase: add `"phase-N": { labels, scenes }` covering only the
 * screens that phase changed.
 */

const PHASE_0 = {
  labels: {
    before: "Before — main, no API keys",
    after: "After — this branch, MOCK_APIS=1",
  },
  scenes: [
    {
      id: "compatibility-results",
      title: "Compatibility works with no API keys: search finds tracks and the two-track report renders (score + Camelot wheel)",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/");
        await h.settle(page);
        await h.pickTrack(page, "Track 1", "low tide", "Low Tide Signals");
        await h.pickTrack(page, "Track 2", "rubber floor", "Rubber Floor");
        await h.waitForCompatibility(page);
      },
    },
    {
      id: "artwork-mosaic",
      title: "Artwork mosaic background fills with generated mock covers (empty Compatibility page)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/");
      },
    },
    {
      id: "history-seeded",
      title: "History shows the visitor's seeded comparison history (mock in-memory DB)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/history");
      },
    },
    {
      id: "set-planner-saved-set",
      title: "Set Planner loads a seeded 8-track saved set: track list + Energy Arc",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await h.loadLargestSavedSet(page);
      },
    },
  ],
};

export const PHASES = { "phase-0": PHASE_0 };
