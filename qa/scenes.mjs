/**
 * Before/after scenes per phase, for `qa/pairs.mjs` (CONVENTIONS.md
 * "Screenshot policy": one labeled pair per visible change, same scene,
 * camera and time of day; no look-alikes; invisible changes get numbers).
 *
 * Each phase entry has the half labels and a list of scenes:
 *   { id, title (what changed), viewport: "desktop" | "mobile",
 *     steps: async (page, h) => void, fullPage?: boolean,
 *     keepScroll?: boolean (shoot where the steps scrolled to),
 *     live?: boolean (shoot right after the steps, without waiting for the
 *       page to settle — for states that move on, like research streaming) }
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


/**
 * Phase 2 (Dig UI): both sides in mock mode; the base is the Phase 1 branch
 * (`run-capture.sh --base-ref=origin/murmur/phase-1-foundations`). New
 * screens show what the same route did on Phase 1 as their "before":
 * `/gigs/new` was an unknown gig id ("Gig not found"), `/taste` was the 404,
 * and the gig page had no Dig section. Waits that only the head can pass use
 * short timeouts, so the base's failing step costs seconds, not the default.
 * One viewport per scene; the phone scenes are the ones whose layout differs.
 */
const QUICK = { timeout: 8000 };
const poolRows = (page) => page.getByRole("list", { name: "Track pool" }).locator(":scope > li");

async function scrollTo(page, locator, offset = 96) {
  const top = await locator.evaluate((el, off) => el.getBoundingClientRect().top + window.scrollY - off, offset);
  await page.evaluate((y) => window.scrollTo(0, y), top);
}

async function openGig(page, name) {
  await page.goto("/gigs");
  await page.getByRole("link", { name }).click(QUICK);
  await page.getByRole("heading", { level: 1, name }).waitFor(QUICK);
}

/** Teaches the visitor a few signals and completes the quiz through the API (both sides; Phase 1 answers 404). */
async function seedTaste(page) {
  await page.goto("/gigs");
  const clientId = await page.evaluate(() => localStorage.getItem("dj-companion-client-id"));
  const headers = { "x-client-id": clientId };
  const { gigs = [] } = await (await page.request.get("/api/gigs", { headers })).json();
  const gig = gigs.find((g) => g.name === "Blue Light Friday");
  const { dig } = gig ? await (await page.request.get(`/api/gigs/${gig.id}`, { headers })).json() : {};
  const react = (track, reaction) => page.request.post(`/api/gigs/${gig.id}/pool/${track.id}/react`, { headers, data: { reaction } });
  if (dig?.pool?.length) {
    await react(dig.pool[4], "fire");
    await react(dig.pool[9], "fire");
    await react(dig.pool[6], "ice");
  }
  const answers = { q1: "b", q2: "b", q3: "a", q4: "b", q5: "a", q6: "a", q7: "b", q8: "a", q9: "b", q10: "a" };
  await page.request.put("/api/taste", { headers, data: { answers } });
}

const PHASE_2 = {
  labels: {
    before: "Before — Phase 1 (mock mode)",
    after: "After — Phase 2 (mock mode)",
  },
  scenes: [
    {
      id: "brief",
      title: "New brief composer at /gigs/new: the brief, examples, name/date/venue, tracks I already want, the popularity slider and Krate's optional settings (before: an unknown gig on Phase 1)",
      viewport: "desktop",
      fullPage: true,
      async steps(page) {
        await page.goto("/gigs/new");
        const form = page.getByRole("form", { name: "Describe the night" });
        await form.getByRole("button", { name: "Rooftop day party" }).click(QUICK);
        await form.getByLabel("Search for Tracks I already want").fill("low tide");
        await form.getByRole("option", { name: /Low Tide Signals/ }).click(QUICK);
        await form.getByLabel("Date (optional)").fill("2027-06-12");
      },
    },
    {
      id: "seed-vibe",
      title: "Second way in: seed one track, then six vibe questions as big emoji buttons (before: an unknown gig on Phase 1)",
      viewport: "mobile",
      async steps(page) {
        await page.goto("/gigs/new?from=track");
        const flow = page.getByRole("region", { name: "Seed one track" });
        await flow.getByLabel("Search for 1 · Pick one track").fill("rubber floor", QUICK);
        await flow.getByRole("option", { name: /Rubber Floor/ }).click(QUICK);
        await flow.getByRole("button", { name: "Club" }).click(QUICK);
        await flow.getByRole("button", { name: "Peak time" }).click(QUICK);
        await flow.getByText("Who's on the floor?").waitFor(QUICK);
        await scrollTo(page, flow, 72);
      },
      keepScroll: true,
    },
    {
      id: "research-streaming",
      title: "Research streams in live: stage, counters and progress, 'Your gig is safe…', the research log, verified tracks with skeletons under them (before: the Phase 1 gig page)",
      viewport: "desktop",
      live: true,
      keepScroll: true,
      async steps(page) {
        await openGig(page, "Rooftop Day Party");
        await page.getByRole("button", { name: "Build the 50" }).click(QUICK);
        await page.getByText(/candidates checked/).waitFor(QUICK);
        await page.waitForFunction(() => document.querySelectorAll('[aria-label="Track pool"] > li[data-rfd-draggable-id]').length >= 18, null, { timeout: 30000 });
        const research = page.getByRole("region", { name: "Research" });
        await research.getByRole("button", { name: "Research log" }).click();
        await scrollTo(page, research, 24);
      },
    },
    {
      id: "pool",
      title: "The finished pool of 50 and the bench: confidence, energy/danceability, Camelot, 🔥 👍 👎 🧊, lock, + Pool (before: the Phase 1 gig page)",
      viewport: "desktop",
      keepScroll: true,
      async steps(page) {
        await openGig(page, "Blue Light Friday");
        await scrollTo(page, page.getByRole("region", { name: "Research" }), 24);
      },
    },
    {
      id: "phone-reaction",
      title: "Phone, one thumb: 🧊 on a track → Krate's toast, the replacement from the bench highlighted, the pool still 50; reactions in a bottom bar, Bench pill (before: the Phase 1 gig page)",
      viewport: "mobile",
      keepScroll: true,
      live: true,
      async steps(page) {
        await openGig(page, "Blue Light Friday");
        await poolRows(page).first().waitFor(QUICK);
        await scrollTo(page, poolRows(page).nth(1), 150);
        await poolRows(page).nth(1).getByRole("button", { name: /^Ice:/ }).click(QUICK);
        await page.getByRole("dialog").filter({ hasText: "Iced. Replaced and steering away from that lane." }).first().waitFor(QUICK);
        await page.waitForTimeout(300);
      },
    },
    {
      id: "transitions",
      title: "Sorted around the Camelot wheel with Transitions on: multi-factor mix badges between tracks, and the shared 30-second preview player (before: the Phase 1 gig page)",
      viewport: "desktop",
      keepScroll: true,
      async steps(page) {
        await openGig(page, "Blue Light Friday");
        await page.getByRole("button", { name: /^Sort/ }).click(QUICK);
        await page.getByRole("menuitemradio", { name: "Around the Camelot wheel" }).click(QUICK);
        await page.getByRole("button", { name: /Sort · Around the Camelot wheel/ }).waitFor(QUICK);
        await poolRows(page).nth(0).getByRole("button", { name: "Play 30-second preview" }).click(QUICK);
        await page.getByRole("region", { name: "Preview player" }).getByText(/^30s preview/).waitFor(QUICK);
        await scrollTo(page, page.getByRole("list", { name: "Track pool" }), 120);
      },
    },
    {
      id: "taste-quiz",
      title: "New taste quiz at /taste: Krate's ten questions, one per step, This / Or that (before: the 404 on Phase 1)",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/taste");
        await page.getByRole("button", { name: /Groovy tech house/ }).click(QUICK);
        await page.getByRole("button", { name: /90s \/ 2000s house/ }).click(QUICK);
        await page.getByText("Taste profile · 3 / 10").waitFor(QUICK);
        await page.mouse.move(1430, 890);
      },
    },
    {
      id: "taste-profile",
      title: "What MixInKey knows about you (phone): signals learned from 🔥/🧊 with Reset, under the quiz answers with Retake (before: the 404 on Phase 1)",
      viewport: "mobile",
      keepScroll: true,
      async steps(page) {
        await seedTaste(page);
        await page.goto("/taste");
        await page.getByRole("heading", { level: 1, name: "What MixInKey knows about you" }).waitFor(QUICK);
        await scrollTo(page, page.getByRole("region", { name: "Learned from reactions" }), 230);
      },
    },
    {
      id: "gig-list",
      title: "Gig list: 'Dig a new gig' with both ways in replaces the name + date form; each gig shows its pool size",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/gigs");
        await page.getByRole("link", { name: /Blue Light Friday/ }).waitFor(QUICK);
      },
    },
    {
      id: "search-popularity",
      title: "Track search results get the popularity slider (underground ←→ mainstream)",
      viewport: "desktop",
      async steps(page, h) {
        await page.goto("/");
        await h.settle(page);
        const input = page.getByLabel("Search for Track 1");
        await input.click();
        await input.fill("house");
        await page.getByRole("listbox").getByRole("option").first().waitFor(QUICK);
        const slider = page.getByRole("slider", { name: /Popularity/ });
        await slider.focus(QUICK);
        for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
        await page.getByText(/hidden by popularity/).waitFor(QUICK);
      },
    },
    {
      id: "recs-popularity",
      title: "Recommendations get the popularity slider: every group filtered to the chosen lean",
      viewport: "desktop",
      async steps(page) {
        await page.goto("/recommendations");
        await page.getByText("Based on your favorites").waitFor({ timeout: 20000 });
        const slider = page.getByRole("slider", { name: /Popularity/ });
        await slider.focus(QUICK);
        for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(300);
      },
    },
  ],
};

export const PHASES = { "phase-0": PHASE_0, "phase-1": PHASE_1, "phase-2": PHASE_2 };
