# Phase 3 report — Plan

Branch `murmur/phase-3-plan` (from `murmur/phase-2-dig` at 8fc8909; `origin/main` had nothing new when 3a started). Built in two parts on the same branch: **3a** the Energy Arc, the multi-factor badges and the visual treatments (this section), **3b** the rest of Phase 3 and the PR (base `murmur/phase-2-dig`, stacked on Kdog128/MixInKey#15). Every number was measured in this VM on 2026-12-09; "before" is the Phase 2 head (8fc8909).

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
