# Phase 6 report — Review

Branch `murmur/phase-6-review` (from `murmur/phase-5-perform`; `origin/main` and `origin/murmur/phase-5-perform` had nothing new when Phase 6 started). Stacked on Kdog128/MixInKey#23; the PR opens after pass 6b. Phase 6 is built in two passes on this branch: **6a** — the post-set review, pattern recognition and the status flow (this section); **6b** — the graveyard, share pages, backup/restore and the PR.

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
- The 6b items (graveyard, tracklist and pool share pages, backup/restore) aren't in this pass.
