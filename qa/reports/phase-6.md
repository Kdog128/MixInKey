# Phase 6 report — Review

Branch `murmur/phase-6-review` (from `murmur/phase-5-perform`; `origin/main` and `origin/murmur/phase-5-perform` had nothing new when Phase 6 started). PR Kdog128/MixInKey#24 (base `murmur/phase-5-perform`, stacked on Kdog128/MixInKey#23). Phase 6 is built in two passes on this branch: **6a** — the post-set review, pattern recognition and the status flow; **6b** — the graveyard, share pages, backup/restore, a Phase 5 focus fix and the PR.

## 6a — Post-set review + pattern recognition

No migration (the rating uses Phase 1's `gigs.review_rating` / `review_notes` / `reviewed_at`; the taste feed is a new key in `taste_profiles.learned`). No new dependency.

### What changed, and why

1. **The status flow.** Ending a Perform-mode set (`PATCH /api/perform/sessions/<id>` → `ended`) moves its gig to **played** on the server unless it's already played or reviewed (route test: never back from reviewed); the gig page's Stage card gains **Mark as played** (a set played without Perform mode) and, once played, **Review the set**; Perform mode's Set done links to the review; saving the review moves the gig to **reviewed**. **Review is in the nav** (`lib/cycle.ts` gives the stage `href: "/review"`; `/gigs/<id>/review` highlights Review, not Dig): the sidebar under Perform, and on a phone the bottom bar now holds all five stages with the tools in Tools (the layout Phase 1 planned for).
2. **The post-set review page** `/gigs/<id>/review`, built from the gig's last ended Perform-mode set (`lib/review/log.ts` reads the log back into the played sequence — `track_started` / `back` replayed in time order, plan matching by Spotify id, off-plan and request sources, skips, swaps, requests taken, crowd taps per track; `lib/review/review.ts` builds the review; both pure, 16 tests driven through Perform mode's own state machine):
   - **The set in numbers:** length against the plan, tracks played of planned (skipped), off-plan picks and how many mixes went as planned, requests taken (played), crowd taps.
   - **Planned vs played** as two timelines on one clock, each block in the Energy Arc's colour language (blue building, red peak, purple comedown, `lib/arc-colors.ts`), lines joining each planned track to where it was played (swaps cross), skipped / not-reached slots hatched, off-plan picks (amber) and requests (green) marked; hover or tab a block for the track.
   - **Every transition** with its multi-factor badge (`lib/mix-badges.ts` through `TransitionBadge`) and how it came about — as planned, swapped in (a swap or a skip put them together), off-plan (with the mix the plan had and its badge), a guest request — and the crowd's taps on the incoming track.
   - **The key journey** on the glowing Camelot wheel (`CamelotWheel` gained `legend` / `children` and `camelotWheelPoint`, so the review draws on the same wheel): the dashed path through every played key, a marker that walks it track by track with the move lit purple → blue, a step scrubber, the moves summed up (same key / compatible / adjacent / clash). It plays once on arrival; with `prefers-reduced-motion` it doesn't autoplay and the marker jumps instead of gliding.
   - **BPM and energy, planned vs actual** on the Energy Arc's BPM axis (`computeYAxisRange`, `bpmTicks`): the plan dashed grey, the set in the colour language, nodes cool → warm by energy (the tempo within the night, on one scale for both lines — the app's measure of energy), when each peak landed, and both lines' build / peak / comedown as bars. One axis (energy is derived from tempo, so no second scale).
   - **Crowd reactions:** 🔥 ❄️ 🙌 per track with the live meter's stacked bars, the set's totals, and the transitions with the biggest response (🔥 + 🙌 on the incoming track, and how much warmer the room got than on the track before).
   - **Requests taken** (`request_accepted`): guest, fit score, whether it got played.
   - **Rate the set 1–5 + notes** (a radio group, arrow keys), saved with `PUT /api/gigs/<id>/review`.
   - **Graceful:** a gig with no log says so and can still be rated; without the perform tables the route answers `log: "needs_migration"` and the page builds the review from this browser's outbox (`localSetLog`); before reading, the page uploads whatever the outbox still holds (`flushPerformLog`) — the e2e caught a review read before the last events of a just-ended set had gone up.
3. **Pattern recognition** across every played set (`lib/review/patterns.ts`, pure, tested; built by a helper fork against a fixed contract): home keys and favourite key moves, the typical BPM ramp and where the peak lands, go-to tracks and artists, tracks always iced (crowd ❄️ beat 🔥 + 🙌, or a Dig 🧊, and never warm) or never played (in 2+ pools, played in none), how often the DJ leaves the plan and **when** (first / last 20 minutes or the middle), and rating correlations (4–5 vs 1–3 stars: peak position, length, requests, off-plan rate). Shown as insight cards on **`/review`** (`GET /api/review`, scoped by `x-client-id`) with the played gigs — waiting for a review first, then rated.
   - **Thresholds** (all exported constants, documented in the module): no insights below 2 sets; "strong" from 3 sets, else an "early read" that the card says; home keys need 8+ keyed tracks and a 15% share each; a favourite move 6+ keyed mixes and a 40% share; the off-plan "when" needs 5+ off-plan tracks and a bucket rate 1.5× every other's with 3+ tracks; always iced ≥ 2 ices and never warm; never played ≥ 2 pools; ratings ≥ 2 sets a side (3 for strong) and margins of 10 points of the set (peak), 15 minutes, 1 request per set, 10 points of off-plan rate; at most 8 cards, strong first.
4. **Closing the loop into the taste profile.** Every review save re-runs the patterns and replaces `taste_profiles.learned.sets` (`lib/review/feed.ts`, `lib/review/patterns-store.ts` `feedTaste`): go-to artists as ranking weights (+1 / +2, always-iced −1, within ±3 — never outweighing a run of 🔥 / 🧊) that `tasteWeights` adds to the bench ranking, and up to 6 plain-English lines that `tasteFragments` adds to research prompts ("From their played sets (N): …"). Explicit: the Taste page lists it under **From your sets**; resettable: the existing **Reset** clears it (route test).
5. **Mock mode** seeds five past nights per visitor (`lib/mock/db/seed-review.ts`): Cellar Sessions ★2, Sunset Terrace ★5, Halloween Warehouse ★5, Garage Nation Warm-up ★3 (reviewed) and Loft Party (played, waiting for its review), each with a plan, a perform log (skips, swaps, off-plan picks concentrated late, requests, crowd taps), a pool and Dig 🧊s — 8 insights in mock mode, including "You leave the plan most in the last 20 minutes." (strong) and "Your 5-star sets peak later." (early read).

Judgment calls (also in `qa/LOG.md`):
- The review reads the gig's **last ended** Perform-mode set (else its latest); rehearsal runs are counted ("opened in Perform mode N times"). Chill-mode sessions aren't reviewed.
- "Off-plan" in patterns counts every played track not matched to the plan (off-plan picks and guest requests; the copy names both); the review page keeps them apart.
- Energy is the Energy Arc's measure (tempo within the night) rather than a provider's energy score: the perform log snapshots BPM and key, not energy, and it keeps planned and played on one scale.
- New routes share one composite pair with one before (Phase 5's 404) so no before repeats (no look-alikes).
- Two Phase 5 fixes the e2e surfaced: off-plan candidates are keyed on the running order's ids (a re-render with the same order cancelled a load in flight — flaky with requests open), and e2e / scenes press Next by button after the side panel closes, because closing it leaves keyboard focus outside Perform mode's popup (noted for Phase 8's keyboard pass, not changed here).

### Before/after pairs

Both sides in mock mode with the same clock (2026-12-09 21:30 PT), seed and per-scene visitor (`qa/run-capture.sh --phase=phase-6a --pairs --base-mock --base-dir=/home/murmur/wt-phase6-before --base-ref=origin/murmur/phase-5-perform`; scenes `phase-6a` in `qa/scenes.mjs`). Base = Phase 5 (`origin/murmur/phase-5-perform` at 99cdc0b).

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 01 | **New post-set review pages**, one before (Phase 5's 404 at `/gigs/<id>/review` — `/review` is the same 404) against seven afters from the same 32-minute set on Blue Light Friday (6 of 8 planned tracks, an off-plan pick, a skip, Ana's request, 25 crowd taps): the review's top (numbers + planned vs played timelines); the key journey stepped to its last move; BPM and energy planned vs actual; every transition with its badge and how it came about; the crowd per track + biggest response, and the request taken; Rate the set (4 stars + a note, saved); `/review`'s insight cards (the demo's past nights + this set) | desktop 1440×900 | [01-review-pages](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/d538f666-87b9-45ba-831f-4d37f8e2f2de) |
| 02 | **The status flow:** Set done gains "Review the set" (before: Back to the launcher only); after that set Blue Light Friday's Stage card reads Perform with "Review the set" (before: still Plan); a gig still digging gets "Mark as played" | desktop 1440×900 | [02-set-done-gig-stage](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/13446376-bcc9-436d-991d-069761875114) |
| 03 | **Review in the phone's bottom bar** (Dig, Plan, Prep, Perform, Review + Tools), clipped to the bar | mobile 390×844 | [03-nav-review-phone](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/a8033915-66e8-4f81-acca-3774337351b9) |
| 04 | **The Taste page's "From your sets"** after a review is saved: the lines fed to research prompts and the artist weights fed to bench ranking (before: the same card without it) | desktop 1440×900 | [04-taste-from-sets](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/6705c368-82de-4085-b48e-aeea406e12b4) |

Inspected before upload: every composite and its raw halves (`qa/screenshots/phase-6a/`, gitignored). Not shot separately (no look-alikes / not this phase's change): the desktop sidebar's Review entry (the same nav change as 03), `/gigs` listing the demo's five past nights (mock seed data, not a product change). Console (`qa/console/phase-6a-pairs.log`): the only error is the expected 404 on the base; failed requests are aborted Next prefetches when a scene's context closes.

### Numbers

| Check | Phase 5 | 6a |
| --- | --- | --- |
| Vitest | 1293 + 2 todo | 1349 + 2 todo |
| `pnpm test:db` | 189 | 189 (no migration) |
| E2E | 67 | 69: the full run (`E2E_SERVER=start`, production build in mock mode) passed 66; the 3 failures were older tests expecting the nav without Review and two "Nothing yet." on the Taste page — updated, and those two files pass 10/10 on a rerun |
| Lint | 0 errors / 19 warnings | 0 errors / 19 warnings |
| tsc | 3 (compatibility-card) | 3 (compatibility-card) |

### Limits

- Mock mode only, like every phase: the review reads logs from Perform mode in mock mode; no real club set has been reviewed.
- Pattern recognition is only as good as the logs: a set played outside Perform mode (marked as played by hand) can be rated but adds nothing to the patterns.
- The 6b items (graveyard, tracklist and pool share pages, backup/restore) aren't in this pass (see 6b below).

## 6b — Graveyard, share pages, backup & restore

One migration: `supabase/migrations/20261209040000_review_share.sql` (`shared_tracklist(token)`, a stable `security definer` read; test:db 210/210). No new dependency. Built partly by two helper forks in worktrees (share pages, backup), merged at 2912eb5; the graveyard UI, archive and focus fix were finished by a fresh agent after an orchestrator crash at 13:28Z.

### What changed, and why

1. **Never play again / always play** (brief items 3 + 7; `lib/graveyard/`, README there). A track sits on at most one list (a `track_reactions` row, reaction `never` / `always`, no gig, latest wins; no migration). **Editable from every track card in our territory** through one list menu (`components/graveyard/track-mark-menu.tsx`: ⋮ when unmarked, ∞ always, ⊘ never): pool rows (on phones on the title line — the bottom bar has no room beside the 44 px reactions), bench rows, set rows in the planner, Perform mode's now playing and up next, the review's transitions, and the graveyard page. One shared copy of the lists per page (`useGraveyard`), so a mark shows everywhere at once; a toast says what changed.
   - **Effects:** research prompts get "Always-play staples …" / "Never play again …" lines and never-play tracks join the don't-suggest lists (the brief cache key includes the lists, so a cached dig can't bring one back); the research and refill logs say "Your lists: leaving out …; leaning toward …"; **bench ranking** sinks never-play (−10, last) and lifts always-play (+3) and their artists (+1), dropping never-play candidates; **recommendations** — on our side of the boundary, in `lib/recs-client.ts` (`lib/recs/` untouched) — drop never-play picks and put always-play ones first; plan candidates carry the lists.
2. **The track graveyard** `/review/graveyard` (linked from `/review`): the two lists (marks editable in place), then every track **iced** in Dig, **skipped** at the decks or **never played** from a played gig's pool, as headstones in three plots (`lib/graveyard/archive.ts`: one plot per track, most repeated first; tracks on a list leave the plots). Covers stay faded until hover or focus; a slow ground fog drifts behind each plot and holds still with `prefers-reduced-motion`. **Bring back**: clear the ice (deletes the Dig 🧊s and undoes what they taught the taste profile), always play, add to an upcoming gig's pool (`importToPool`, the bench when the pool is full), or lay it to rest on the never-play list. A headstone whose track is in an upcoming gig's pool says so ("In Blue Light Friday's pool").
3. **Share a played set** (brief item 4, 1001Tracklists-style): the review's "Share the tracklist" card (get / copy / open / new link / turn off, and the SoundCloud or Mixcloud mix link, checked as you type) → `/t/<token>`: the night, the recording behind a play button (the provider's official player loads only on press; `lib/mix-embed.ts` takes strict https SoundCloud track/set and Mixcloud show URLs only), numbered rows with timestamp, cover, BPM, Camelot + key, the mix badge into each, off-plan / request marks (no guest names). `GET /api/share/<token>` is the JSON. **Phase 14 links `/t/<token>`** from its public feed (`lib/review/README.md`).
4. **Share a pool** (Krate's read-only share, moved here from Phase 2): Share on the gig page's pool toolbar → `/s/<token>` (tracks, BPM, key, covers; no brief, bench or reactions).
5. **Backup & restore** (brief item 5; `lib/backup/`, README there): Tools → **Settings** → Backup & restore — download the visitor's data as one versioned JSON file (every visitor table but live share tokens and research job state), restore a file or a backup link (merge, or replace after a confirmation; idempotent; ids of rows that belong to another visitor are re-derived), and a rotatable `backup` link (`/api/backup/pull/<token>`, 12 pulls an hour per link, 30 per IP). No migration.
6. **Perform mode focus fix** (Phase 5 nit): closing the side panel used to leave focus on the first status chip (Base UI's own focus return), so Space pressed the chip instead of Next. The panel now puts focus back on the dashboard once it has closed (`onOpenChangeComplete`); the review e2e plays on from the keyboard and asserts it (the click-Next workaround is gone).

Judgment calls (also in `qa/LOG.md`):
- A graveyard track that's back in an upcoming pool stays in its plot with where it went: the plots are history, and the demo's upcoming pools hold most of the past tracks. Tracks on either list leave the plots (they're shown as the lists).
- Lists are visitor-wide (no gig) and one per track: putting a track on one list takes it off the other.
- Thawing undoes the ice's learned taste once per 🧊 removed, the inverse of what the 🧊 taught.
- One 404 message for revoked and unknown share links; the plan on `/t` is exposed as ids only and requests as a flag.
- Scenes still press Next by button after closing the side panel: the same scene runs on the Phase 5 base, which doesn't have the fix.

### Before/after pairs

Both sides in mock mode with the same clock (2026-12-09 21:30 PT), seed and per-scene visitor (`qa/run-capture.sh --phase=phase-6b --pairs --base-mock --no-build --base-dir=/home/murmur/wt-phase6-before --base-ref=origin/murmur/phase-5-perform`; scenes `phase-6b` in `qa/scenes.mjs`). Base = Phase 5 (99cdc0b), as for 6a. 6a already spent the 404 "before" on new routes, so each new page here is paired with what stood in for it on Phase 5, and the before's label says so.

| # | Change | Viewport | Upload |
| --- | --- | --- | --- |
| 01 | **New track graveyard** `/review/graveyard`: the lists and the plots (a Blue Light Friday track iced for the shot + the demo's past nights), and Bring back open on it (clear the ice, always play, into Rooftop Day Party's or Blue Light Friday's pool, never play again). Before: Phase 5's only trace of an iced track — a "🧊 Less like …" line in the Taste page's learned signals | desktop 1440×900 | [01-graveyard](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/7c4457ad-60c7-4024-934e-6ed1ed867151) |
| 02 | **The list menu on track cards**, same scenes both sides: Blue Light Friday's pool rows (Low Tide Signals marked ⊘, the menu open on Glasshouse) and Perform mode's now playing (∞) and up next (⋮ beside Skip it) | desktop 1440×900 | [02-list-menus](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/4b12357c-8d99-4139-a917-fc2ba95ebcb6) |
| 03 | **Sharing with other DJs:** one before (Phase 5's pool toolbar: Sort and Transitions, no Share) against the toolbar's Share popover with a link, `/s/<token>` (the pool as a stranger sees it), `/t/<token>` (Sunset Terrace's set with its SoundCloud mix) and `/t/<token>` on a phone (one column — its own layout) | desktop 1440×900 + phone 390×844 | [03-share-pages](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/34bc1e53-97c4-49d6-b763-d8cc56f12d2c) |
| 04 | **Backup & restore:** the phone's Tools sheet gains Settings (before: it ends at Taste), and `/settings` with a backup link made | phone 390×844 + desktop 1440×900 | [04-settings-backup](https://attachment.cloud.murmur.dev/v1/uploads/github/291210863/01a25807-516d-7c70-94e3-3c3445272da1/e9789338-277c-4f34-a868-763de96a87c8) |

Inspected before upload: every composite (`qa/screenshots/phase-6b/`, gitignored). Not shot separately (no look-alikes): the list menu on bench rows, set rows and the review's transitions (the same control as 02; the review didn't exist on the base), the review's "Share the tracklist" card (a 6a page, so its before would be Phase 5's 404 again), the desktop sidebar's Settings entry (the same nav change as 04). Console (`qa/console/phase-6b-pairs.log`): no page errors; the failed requests are aborted Next prefetches and cover loads when a scene's context closes.

### Numbers

| Check | 6a | 6b |
| --- | --- | --- |
| Vitest | 1349 + 2 todo | 1429 + 2 todo (graveyard model/store/archive, archive routes, share, mix embed, backup format/plan/store/routes, share tokens) |
| `pnpm test:db` | 189 | 210 (the `shared_tracklist` migration) |
| E2E | 69 | 76/76 in one full run (`E2E_SERVER=start`, production build in mock mode): new `graveyard` (2), `share-pages` (3), `backup` (2); `review` now plays on from the keyboard after closing the side panel and asserts focus |
| Lint | 0 errors / 19 warnings | 0 errors / 19 warnings |
| tsc | 3 (compatibility-card) | 3 (compatibility-card) |
| Focus after closing Perform mode's side panel | the first status chip (Space pressed it) | Perform mode's dashboard (Space / → play on) |

### Limits

- Mock mode only: no real Perplexity research has been steered by the lists, and no real SoundCloud/Mixcloud embed has been loaded (the player is the providers' documented embed URL).
- Phase 1's `shared_gig()` also answers a pool for a tracklist token when called with the anon key directly; our API never does. Replacing it isn't additive, so it stays (noted for Phase 8's security pass).
- Backup covers this app's tables; files picked in Prep's library match stay in the browser and aren't in the backup by design.
- The review's first played track has no transition row, so its list mark is made from the set row, Perform mode or the graveyard.
- `perform-mode` e2e's off-plan test can drop its first key presses against `next dev` (seen with and without this pass's Perform-mode changes); the full run uses `E2E_SERVER=start`.
