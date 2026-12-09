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
 * Phase 0 has no separate artwork-mosaic scene: its "before" would repeat
 * scene 1's (keyless empty Compatibility page) and scene 1's "after" already
 * shows the covers — the no-look-alikes rule.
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
      title: "Compatibility works with no API keys: search finds tracks, the two-track report renders (score + Camelot wheel) and the artwork mosaic fills with mock covers",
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
      id: "history-seeded",
      title: "History shows the visitor's seeded comparison history (mock in-memory DB)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/history");
      },
    },
    {
      id: "set-planner-saved-set",
      title: "Set Planner loads a seeded saved set (UKG Peak Hour: 8 tracks, 48 min) and draws its Energy Arc",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await h.loadLargestSavedSet(page);
      },
    },
  ],
};

/**
 * Phase 1: both sides run in mock mode (`run-capture.sh --base-mock`) so the
 * only difference is the phase's own change. Brand-new routes (/gigs,
 * /gigs/[id], /perform) show main's 404 as their "before"; it looks empty
 * because Next's default 404 draws black text on the app's dark background
 * (fixed by Phase 1's app/not-found.tsx, the last scene).
 */
const PHASE_1 = {
  labels: {
    before: "Before — main (mock mode)",
    after: "After — Phase 1 (mock mode)",
  },
  scenes: [
    {
      id: "sidebar",
      title: "Sidebar organised around the cycle: Dig, Plan, Perform, then the tools (shown expanded on hover)",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await page.locator("aside.app-sidebar").hover();
        await page.waitForTimeout(600);
      },
    },
    {
      id: "phone-nav",
      title: "Phone bar: Dig · Plan · Perform · Mix, with Favorites, Recommendations and History in a Tools sheet",
      viewport: "mobile",
      async steps(page, h) {
        await page.goto("/favorites");
        await h.settle(page);
        await page.getByRole("button", { name: "Tools", exact: true }).click({ timeout: 3000 });
      },
    },
    {
      id: "set-planner-perform",
      title: "Set Planner: the Live sync panel moves to /perform; a 'Perform this set →' button opens it there",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await h.loadLargestSavedSet(page);
        await page.getByRole("button", { name: "Live sync" }).click({ timeout: 3000 });
      },
    },
    {
      id: "perform-launcher",
      title: "New /perform launcher: pick a set or gig, connect a controller, Live sync follows the set (before: 404 on main)",
      viewport: "desktop",
      fullPage: true,
      async steps(page, h) {
        await page.goto("/setlist");
        await h.settle(page);
        await h.loadLargestSavedSet(page);
        await page.goto("/perform?set=local&name=UKG+Peak+Hour");
        await page.getByRole("button", { name: "Connect controller" }).waitFor({ timeout: 5000 });
      },
    },
    {
      id: "gig-list",
      title: "New gig list (Dig): upcoming gigs with their set and a cycle indicator each (before: 404 on main)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/gigs");
        await page.getByRole("link", { name: /Blue Light Friday/ }).waitFor({ timeout: 5000 });
      },
    },
    {
      id: "gig-page",
      title: "New gig page: the cycle indicator (Dig done, Plan current), its linked set and details (before: 404 on main)",
      viewport: "mobile",
      async steps(page) {
        await page.goto("/gigs");
        await page.getByRole("link", { name: /Blue Light Friday/ }).click({ timeout: 5000 });
        await page.getByRole("heading", { level: 1, name: "Blue Light Friday" }).waitFor();
      },
    },
    {
      id: "not-found",
      title: "404 page in the app's style with links into the cycle (before: Next's default 404, black text on the dark background)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/no-such-page");
      },
    },
  ],
};

export const PHASES = { "phase-0": PHASE_0, "phase-1": PHASE_1 };
