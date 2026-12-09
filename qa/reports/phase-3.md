# Phase 3 report — Plan

Branch `murmur/phase-3-plan` (from `murmur/phase-2-dig` at 8fc8909; `origin/main` had nothing new when 3a started). Built in two parts on the same branch: **3a** the Energy Arc, the multi-factor badges and the visual treatments (this section), **3b** the rest of Phase 3 and the PR — Kdog128/MixInKey#21 (base `murmur/phase-2-dig`, stacked on Kdog128/MixInKey#15). Every number was measured in this VM on 2026-12-09; "before" is the Phase 2 head (8fc8909).

## 3a — what changed, and why

1. **Energy Arc Y axis** (Bug Log): only `computeYAxisRange` changed (moved to the pure, tested `lib/energy-arc.ts`): 4 BPM of padding either side, at least 18 BPM tall, the extra room above the set (where energy builds and where a DJ drags a track to lift it). 122–127 → **118–136**, the brief's "about 118–136". `SVG_HEIGHT` is unchanged.
2. **Last track clipped with 6+ tracks** (Bug Log) + **160 px per track**: the old chart overflowed silently (6 tracks: a 720 px chart in a 652 px card, 6 of the last cover's 48 px showing, no scroll cue on desktop). Now each track gets a 160 px slot with its cover in the middle (`arcSlotWidth`, `nodeX`), so no cover is ever cut once scrolled; the BPM axis sits outside the scroller and stays put; edge fades and ‹ › buttons show there is more; slots widen only when the whole set fits. The covers are HTML buttons over the SVG at 1:1 (the SVG is never scaled), the likely way the reverted attempt broke the geometry (the old markers only lined up because the SVG was drawn 1:1).
3. **The other arc items:** maximize (base-ui Dialog, Esc/×, the plot fills the screen); node rings in the tone of the outgoing mix badge; auto-scroll to a newly added track (not on load); the line cool → warm by tempo within the set; a ↕ grip on every cover (ns-resize cursor, 4 px drag threshold, ↑/↓ and Shift for 5 BPM, ←/→ between covers); a card on hover, keyboard focus and tap with the track, its next mix badge and a glowing mini Camelot wheel.
4. **Colour-language arc:** a remembered **Line** menu (`lib/stored-choice.ts`, key `mixinkey:arc-line`) switches between cool → warm and build/peak/comedown (blue/red/purple). The colours and the phase finder are pure and tested in `lib/arc-colors.ts` (`arcPhases`, `lineColors`, `PHASE_COLORS`) so Perform mode (Phase 5) paints a set the same way.
5. **Live arc while dragging rows:** `SetlistTrackList` reports the would-be order from `onDragUpdate` (`onDragPreview`) and the planner draws the arc from it until the drop; nothing is saved before the drop.
6. **Multi-factor badges everywhere in our territory:** `lib/mix-badges.ts` (Phase 2) now drives every badge through `TransitionBadge` (moved from `components/dig/` to `components/mix-badges.tsx`): the Dig pool, Set Planner rows (desktop and phone), What's Next (display only: it passes `from={lastTrack}`, no fetch or ranking change), Recommendations and the arc's rings and card. The old key-only `MixBadge` and `getTransitionAnalysis` are deleted; every table rule is unit-tested, including set rows' `camelot_label`.
7. **Set Planner rows** carry their cover across the row at 18%, unblurred, with a dark scrim behind the text; **cards** (gig cards, Dig pool/bench rows, suggestion rows) get the cover blurred behind them — one shared `artworkBackdrop()` + `.artwork-backdrop` (a single static layer, clipped with `clip-path` so popovers still escape). Secondary text is lifted on these surfaces to keep AA.
8. **Glowing Camelot wheel:** `<CamelotWheel glow>` (static halo, near-solid highlighted keys, per-instance filter ids) and `compact` (mini) variants, used by the arc's card. Not wired into `compatibility-card.tsx` (the Compatibility dashboard agent's file).
9. **Rich dark texture:** `.app-texture` (violet-to-ink gradient, low sheens) under the artwork mosaic and `.app-grain` (one 180 px SVG-turbulence tile + vignette) over it, in `AppShell`. Static, no blend modes; the mosaic still pauses when the tab is hidden (`useDocumentVisible`, unchanged).
10. **Planner 🔥/🧊:** every row gets Phase 2's `ReactionButtons` narrowed to 🔥/🧊. A set linked to a gig (`/setlist?gig=<id>`, a chip in the header) sends reactions on that gig's pool tracks to the gig's reaction API (Krate's toasts; 🧊 also takes the track out of the gig's pool and a bench track replaces it, the set keeps it, and the hint says so); otherwise they are kept on the device (`lib/set-feedback.ts`). Phone rows put 🔥/🧊, favourite and remove on a second line so titles get the first.

Judgment calls (also in `qa/LOG.md`): ring = the outgoing badge's tone, not the 7 key-compatibility colours; cool → warm = tempo within the set; peak = first to last track within 25% of the set's BPM range (≥ 1 BPM) of the top tempo, before it building, after it comedown, a set moving < 2 BPM all building; the Set Planner column widens to `lg:max-w-5xl` (at 160 px per track the old 768 px column showed 3.8 tracks); the global `--muted-foreground` (3.6–3.9:1 on plain cohesive surfaces) is left for Phase 8's a11y pass.

## 3a before/after pairs

Both sides in mock mode with the same clock (2026-12-09 21:30 PT), seed and per-scene visitor (`qa/pairs.mjs --phase=phase-3`, scenes in `qa/scenes.mjs`; base = the worktree `/home/murmur/wt-phase3-before` at `origin/murmur/phase-2-dig`). Planner sets come from `qa/planner-sets.mjs` through each side's own search and features APIs. Arc scenes clip to the Energy Arc card; the after card is wider (the column is `lg:max-w-5xl`). Every composite was inspected before upload; 03, 07, 08 and 10 were reshot so no two pairs look alike.

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 01 | Y axis, 4 / 8 / 20 tracks: 122–127 → 118–136 (was pinned to 122–127), 121–128 → 117–135 (was 111–138), 115–132 → 111–136 (was 105–142) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/3c88029b-aacb-4a6e-aa78-305e92551aef |
| 02 | Right edge: 6 tracks at rest (before: the last cover cut to 6 px with no cue; after: edge fade + › button) and 20 tracks scrolled to the end (the BPM axis stays) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/02ae6fb1-abaf-4851-8ff9-dddffc20a421 |
| 03 | Rings in the next mix's tone, the line cool → warm, a ↕ grip on every cover (before: line coloured by key, no rings) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/e25164d3-579a-47bb-992e-5d9c427b4fe9 |
| 04 | Colour-language line from the Line menu: blue building, red peak, purple comedown | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/d2aae264-1f57-40ce-aec6-0f29c05088da |
| 05 | Maximize: the arc full screen (before: no such button) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/4a739eee-745e-4d04-a8fa-830fa8e3bd67 |
| 06 | Hovering a cover: track, next mix badge, mini wheel (before: name, BPM, key) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/a04c5da6-9a31-4cdc-a786-d077197d54e8 |
| 07 | Glowing Camelot wheel close up on a phone tap, 8A → 9A both lit (before: a name/BPM/key tip) | mobile | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/b4672b1e-304d-4771-8877-3809f5f772db |
| 08 | Adding a track from Add Track scrolls the arc to it (before: the arc stays at the start) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/ed2f0d4f-0d48-404d-aeab-7d14d4041f3f |
| 09 | Dragging a track-list row: the arc follows before the drop (before: on drop) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/12dcb33b-3d07-4698-955d-9504f4fed49d |
| 10 | Multi-factor badges replace the key-only labels, rows 12–20 close up (e.g. Pager → Two Step Romance, +1 BPM 9A → 8A: "Energy Drop" → Smooth Mix) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/8aea6471-c354-417b-9823-3d2325c14e2b |
| 11 | Set Planner rows: the cover across the row at 18% + scrim, the Vibe column | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/2fc7593a-8e4b-4b79-8d1b-0831cbc72d5c |
| 12 | Phone, a set linked to its gig: 🔥 on a pool track → the bench refills (toast); actions on their own line | mobile | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/e7eb6e30-c998-4451-80d7-aa663ee4ccdd |
| 13 | Blurred album artwork behind the gig card (also Dig rows and suggestion rows) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/7392dfbd-d995-4d60-be79-23af17cef3a5 |
| 14 | Rich dark ground instead of flat black (most visible where the mosaic fades) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/63d7f2c5-a1ab-4597-bb60-c2a22a8980da |

Not pictured (covered by e2e or numbers instead): keyboard focus on covers and ↑/↓ BPM, the Line choice surviving a reload, the 🔥/🧊 kept on the device for sets without a gig, the gig chip in the planner header.

## 3a numbers

**Energy Arc geometry** (`qa/arc-geometry.mjs`, Set Planner, sets from `qa/planner-sets.mjs`; "last cover at rest" = px of the last cover visible before any scrolling / its width; "clipped at end" = px still cut off after scrolling to the end; covers are 48 px before, 60 px after with the hit padding):

| Set (BPM) | Axis before → after | Span | Spacing | Desktop scroller (visible / content) | Last cover at rest | Clipped at end | Phone scroller |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 4 (122–127) | 122–127 → 118–136 | 5 → 18 | 173 → 215 px (fills the card) | 652/652 → 860/860, no scroll | 48/48 → 60/60 | 0 → 0 | 290/480 → 242/640 |
| 6 (121–126) | 121–126 → 117–135 | 5 → 18 | 117 → 160 px | 652/720 → 860/960 | 6/48, no cue → 10/60 under a fade + › button | 0 → 0 | 290/720 → 242/960 |
| 8 (121–128) | 111–138 → 117–135 | 27 → 18 | 118 → 160 px | 652/960 → 860/1280 | 0/48, no cue → 0/60 + › | 0 → 0 | 290/960 → 242/1280 |
| 20 (115–132) | 105–142 → 111–136 | 37 → 25 | 119 → 160 px | 652/2400 → 860/3200 | 0/48, no cue → 0/60 + › | 0 → 0 | 290/2400 → 242/3200 |

Page-level horizontal overflow: 0 px in every case, both sides. The phone's visible plot is 48 px narrower after because the axis no longer scrolls away.

**Text contrast over artwork** (`qa/contrast.mjs`, worst background pixel under each text box, WCAG; AA = 4.5:1):

| Surface | Before (no artwork) | After (artwork) |
| --- | --- | --- |
| Set Planner rows, desktop | artist 3.73, BPM 3.91, position 3.67 ✗ | title 15.74, artist 8.49, BPM 8.4, position 9.03, key 4.76 |
| Set Planner rows, phone | artist 3.83, BPM 3.86, position 3.81 ✗ | artist 8.2, BPM 8.43, key 7.77 |
| Gig card, desktop / phone | details 3.62 / 3.67 ✗ | details 5.59 / 6.51 (name 10.48 / 12.04) |
| Dig pool rows, desktop / phone | details 2.73 / 2.01 ✗ | details 5.62 / 4.51 (artist 7.76 / 4.51) |

**Scroll cost of the artwork and texture** (`qa/scroll-perf.mjs`, 235 frames of 12 px, headless software rendering, two runs each, identical): gig page with 50 pool rows median 16.0 → 16.0 ms, p95 17.0 → 18.0 ms; Set Planner with 20 tracks 16.0 → 16.0 ms, p95 17.0 → 17.0 ms; frames over 25 ms 0 → 0.

**Checks**

| | Phase 2 head | After 3a |
| --- | --- | --- |
| `pnpm test` (Vitest) | 583 + 2 todo | 611 + 2 todo |
| `pnpm test:db` | 187 | 187 (no migration in 3a) |
| `pnpm test:e2e` (mock mode, own server) | 21 | 33 (`energy-arc.test.mjs` 10, `set-feedback.test.mjs` 2) |
| `pnpm lint` | 0 errors / 20 warnings | 0 / 19 |
| `tsc --noEmit` errors | 3 (compatibility-card) | 3 (compatibility-card) |
| `pnpm build` | passes | passes |

## Known limits (3a)

- The glowing wheel lives in the arc's card only; wiring `glow` into the Compatibility card is the Compatibility dashboard agent's (coordinated).
- The colour language is in the planner; Perform mode (Phase 5) reuses `lib/arc-colors.ts`.
- Saved sets don't carry `gig_id` yet, so the planner's gig link is per device (localStorage) and is dropped when a saved set is loaded or a new set started.
- `@hello-pangea/dnd` keyboard lifting doesn't start from Playwright's Space on the grip, so e2e drags rows with the mouse; keyboard reordering itself is the library's and unchanged.

## 3b — what changed, and why

1. **Build a set from this pool** (gig page, `components/plan/gig-plan-card.tsx`): a length in minutes or tracks, five arc shapes (Slow burn, Bangers from minute one, Peak in the middle, Around the Camelot wheel, Custom with a drawable 5-point curve — drag or ↑/↓), a preview of the built set against the arc, **Another take** (next seed) and **Open in the Set Planner**, which writes the rows, links the gig and opens `/setlist?gig=<id>` (still draggable). The ordering is `lib/plan/auto-build.ts`: a greedy start, then annealed local search (swap, 2-opt, insertion, swap-in, add/drop) over a documented objective — arc fit per slot, transition quality (badge tone + key distance + tempo jump), a clockwise Camelot walk for the wheel shape, 🔥 kept / locked always in, artist variety, length. Never worse than the greedy start (tested), deterministic per seed. Objective, search and scores: `lib/plan/README.md`.
2. **Seed one track → Build a starting set:** a gig created from the vibe questions gets the same card titled "Build a starting set", with the arc preset from the answers (`shapeForVibe`).
3. **Pacing alerts** (`lib/plan/pacing.ts`, `components/plan/pacing-alerts.tsx`): quiet chips under the Energy Arc — set fatigue (> 15 min at the arc's own peak band), BPM fatigue (> 30 min within ±2 BPM), key fatigue (> 25 min within one wheel step) and, for a set linked to a gig with times, where the peak lands against the planned peak hour and whether the set overruns. Colour language: red peak, amber tempo, purple keys, blue clock, green when on time. Each opens Show me (scrolls to and rings the rows) and a fix: move a contrasting track from elsewhere into the run (the one leaving the smoothest set), reorder with auto-build so the peak sits at the peak hour, or search the pool/bench/recs for a breather / tempo / key change at that slot; Undo. Thresholds in a popover, saved per browser.
4. **Fill the gaps** (`lib/plan/gap-fill.ts`, `components/plan/gap-fill.tsx`): every Hard Transition or key clash, with bridges that make both halves smooth — the linked gig's pool and bench first, then the recs engine's picks for both sides — showing where each slots and its two badges; one click inserts it.
5. **Tracks that would fit your set** (`lib/plan/fits.ts`, `components/plan/fit-recommendations.tsx`): the gig's bench and pool plus the recs engine's picks for the last track (cache + Last.fm similar tracks, through `lib/recs-client.ts` via `POST /api/plan/candidates`), with the mix badge, Perfect Match first, Hard Transitions dropped, BPM direction (building / winding down / holding), 🔥 artists up and 🧊 out, the popularity slider, one-click add. Rows reuse What's Next's `CompatibleTrackRow` and "Add to Set" look (the adjacent reference).
6. **Import from Rekordbox** (`lib/rekordbox/`, `components/plan/rekordbox-import.tsx`; Set Planner header and gig page): the XML is parsed in the browser by a small streaming tag scanner (no DOMParser, so Vitest, the browser and Phase 12's server code share it), playlists listed with their folders, into the working set (add or replace) or a gig's pool (`POST /api/gigs/[id]/pool/import`, overflow to the bench); every track goes search → features → Camelot with progress. Rekordbox's own BPM/key win (analysed from the DJ's file); unmatched tracks keep Rekordbox's data in a set and are skipped for a pool (pool rows need a Spotify id).
7. **Hybrid placeholder pool** (`lib/placeholder-pool.ts`, `GET /api/placeholders`): the Add Track example alternates recent `tracks_cache` tracks with the hard-coded pool, which stays the seed and fallback.
8. **Energy Arc x-axis** shows each track's key next to its number (makes "Around the Camelot wheel" readable on the arc; useful for any set).
9. **Coordinated pieces:** `AddToSetButton` / `addTrackToSet()` for the bridge cards; `GET /api/placeholders?kind=artists` for Compatibility's artist placeholders (`app/page.tsx`). Both are the dashboard/recs agents' surfaces; described on the PR.
10. Merged `origin/main` (Studio, RMX this set, the Vercel branch switch) twice: the planner keeps main's RMX section and leaves Live sync on `/perform`; the mobile nav keeps the bar + Tools sheet with Studio in the sheet. `<Analytics />` now renders only on Vercel (its script 404'd on every page in `next start` / mock QA).

Judgment calls are in `qa/LOG.md` (`[phase-3]`, 06:00–07:20Z).

## 3b before/after pairs

Same harness as 3a (mock mode both sides, clock 2026-12-09 21:30 PT, per-scene visitor; base = `/home/murmur/wt-phase3-before` at `origin/murmur/phase-2-dig`). Every composite was inspected before upload.

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 15 | An auto-built set per arc shape (8 tracks from Blue Light Friday's pool, Energy Arc maximized, colour-language line, keys under the track numbers): one before (the planner linked to the gig, empty) against five afters | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/a133b454-cb76-453f-a248-8a7edad475c2 |
| 16 | The gig page's Plan step: length, arc shapes, the custom curve drawn, the result against the arc | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/a7a5190f-ec41-49e8-9899-fdd60ef34fc5 |
| 17 | Pacing chips under the arc (16 min at peak; peak 113 min early) with the set-fatigue detail and its fix | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/449b14fa-685c-4c23-ada0-dd64a8e99a0c |
| 18 | Fill the gaps: 121 BPM 8A → 130 BPM 10A (Hard Transition) with pool bridges first, then recs (the before is clamped higher: the base page ends after What's Next) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/0f0a51bf-3e53-49ae-91a1-88451b6a43ba |
| 19 | Tracks that would fit your set after a smooth 3-track set: badges, Perfect Match first, direction, source, popularity slider (the before is clamped higher: the base page ends after What's Next) | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/8b0475dc-03c5-45f7-af24-61147cd4f649 |
| 20 | Import from Rekordbox: playlists with folders and where the playlist goes | desktop | https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/c443365e-ca1d-4840-a5ec-e6cbb9e9f05a |

Not pictured: the hybrid placeholder (only the example string changes — numbers below), the thresholds popover, Undo, the Rekordbox progress and summary steps (covered by e2e).

## 3b numbers

**Auto-build vs its greedy start** (demo pool, seed 1; full table with the cost parts in `lib/plan/README.md`):

| Shape | 12 tracks: greedy → final | 90 min: greedy → final | Time |
| --- | --- | --- | --- |
| Slow burn | 12.66 → 5.00 (−60%) | 14.63 → 5.36 (−63%) | 29–37 ms |
| Bangers from minute one | 15.46 → 13.43 (−13%) | 21.75 → 16.56 (−24%) | 22–24 ms |
| Peak in the middle | 12.82 → 6.70 (−48%) | 10.66 → 7.17 (−33%) | 35–46 ms |
| Around the Camelot wheel | 12.18 → 7.29 (−40%) | 11.61 → 9.90 (−15%) | 23–27 ms |
| Custom (default curve) | 11.49 → 4.76 (−59%) | 11.99 → 5.35 (−55%) | 25–31 ms |

Rough transitions in the result: 0 in nine of ten runs, 1 in the 90-minute wheel set. Bangers keeps both calm 🔥 tracks out at 12 tracks (each costs 3; fitting them would cost more arc fit) and takes one in at 90 minutes.

**Hybrid placeholder pool** (mock mode, `GET /api/placeholders`): before, 52 hard-coded examples, 0 from the cache; after, 48 = 24 recent cache tracks + 24 seed examples, alternating (e.g. "Glasshouse — Marlowe Vance", "Summer — Calvin Harris", "Umoya — Amani Sol"); with an empty or unreadable cache, the seed pool.

**Checks** (3b adds to 3a's column):

| | Phase 2 head | After 3a | After 3b (PR) |
| --- | --- | --- | --- |
| `pnpm test` (Vitest) | 583 + 2 todo | 611 + 2 todo | 765 + 2 todo (lib/plan 76, lib/rekordbox 21, placeholder pool 6) |
| `pnpm test:db` | 187 | 187 | 187 (no migration) |
| `pnpm test:e2e` | 21 | 33 | 44 (`plan.test.mjs` 8; with main's RMX ×2 and Studio) |
| `pnpm lint` | 0 errors / 20 warnings | 0 / 19 | 0 / 19 |
| `tsc --noEmit` errors | 3 | 3 | 3 (compatibility-card) |
| `pnpm build` | passes | passes | passes |

## Known limits (3b)

- Recommendations, gap-fill candidates and bridges come from the interim `lib/recs-client.ts` (over `recommendNextTracks`); no `getRecommendations()` has been posted. In mock mode the engine answers from its own catalog, so recs picks are tracks outside the demo pool.
- Auto-build is a heuristic: another seed ("Another take") can land a little better or worse (spread over seeds 1–5 in the README); every result beats its greedy start.
- Pool tracks carry energy; set rows don't, so the planner's pacing and "reorder for the peak hour" use BPM alone.
- Rekordbox import was tested on fixture XML that follows the documented schema, not on a real export (none in this VM).
- Time awareness shows where the peak lands; the live countdown is Phase 5.
- "Add to Set" on bridge cards and Compatibility's hybrid artist placeholders wait on the dashboard/recs agents (pieces ready).
