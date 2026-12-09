# lib/review — the post-set review and pattern recognition

Phase 6 of the DJ set cycle (Review). After a set, the review page (`/gigs/[id]/review`, `components/review/gig-review.tsx`) looks back on what actually happened at the decks, from the gig's perform log (`perform_sessions` / `perform_events`, `lib/perform/`), and the DJ rates it 1–5 with notes. Across every set played, pattern recognition turns the logs into plain-English insight cards on `/review` (`components/review/review-overview.tsx`) and feeds what it finds into the taste profile, which shapes the next dig.

| Module | What it does | Key exports |
| --- | --- | --- |
| `log.ts` | Reads a perform log (stored events, or the browser outbox's) back into the played sequence: start times and lengths, plan matching, off-plan picks and requests, skips, swaps, requests taken, crowd taps per track. Pure. | `readSetLog`, `SetLog`, `PlayedTrack`, `LogEvent`, `TakenRequest` |
| `review.ts` | One set's review: planned vs played (with each plan slot's fate), transitions with their mix badge and how they came about, the key journey, BPM/energy curves planned vs actual on one scale, the biggest crowd responses, length and counts; and a one-line summary. Pure. | `buildSetReview`, `summarizeSet`, `SetReview`, `ReviewTransition`, `wheelSteps` |
| `patterns.ts` | Pattern recognition across sets: home keys and key moves, the BPM ramp, go-to tracks and artists, always iced / never played, off-plan rate and when, rating correlations — as insight cards with documented thresholds. Pure. | `setPatterns`, `ReviewedSet`, `SetPatterns`, `Insight`, the thresholds |
| `feed.ts` | What the sets teach the taste profile: go-to (and always-iced) artists as ranking weights and plain-English prompt lines, stored as `taste_profiles.learned.sets`. Pure. | `setSignals`, `applySetSignals`, `SetSignals` |
| `store.ts` | Server: which session a gig's review reads (its last ended Perform-mode set), logs for many gigs in two queries, the review page's data, saving the rating → reviewed, pools and Dig 🧊 for patterns. | `loadGigReview`, `saveGigReview`, `gigLogs`, `gigDigTracks`, `pickSession` |
| `patterns-store.ts` | Server: the played/reviewed gigs with their sets, `/review`'s data, and `feedTaste` (run on every review save). | `reviewOverview`, `feedTaste`, `playedSets` |
| `client.ts` | Browser calls, and `localSetLog` — a gig's set from this browser's outbox when the site can't store perform logs yet. | `fetchGigReview`, `saveGigReview`, `fetchReviewOverview`, `localSetLog` |

Routes: `GET /api/gigs/[id]/review` (`{ gig, session, runs, review, log }`), `PUT /api/gigs/[id]/review` (`{ rating, notes }` → `{ gig, learned }`), `GET /api/review` (`{ gigs, patterns, insights }`). All scoped by `x-client-id`, Zod-validated, errors through `withGigsDb`.

## The status flow

Ending a Perform-mode set (`PATCH /api/perform/sessions/<id>` with `status: "ended"`) moves its gig to **played** unless it's already played or reviewed (`lib/perform/store.ts`); the gig page can also **Mark as played** by hand. Saving the review moves it to **reviewed**. `/gigs/<id>/review` and `/review` belong to the Review stage in the nav (`lib/cycle.ts`).

## Closing the loop

`feedTaste` re-runs `setPatterns` over every played set on each review save and replaces `learned.sets` (null below two sets). `lib/dig/taste.ts` adds its artist weights to ranking (`tasteWeights` → the bench, `lib/dig/rank.ts`) and one line to research prompts (`tasteFragments`); the Taste page lists it under "From your sets", and Reset (`POST /api/taste/reset`) clears it with the other learned signals.

## Without the database update

No migration: the rating uses Phase 1's `gigs.review_rating` / `review_notes` / `reviewed_at`. When the perform tables are missing, `GET /api/gigs/[id]/review` still answers (`log: "needs_migration"`) and the page builds the review from this browser's outbox; `/review` still lists gigs, without summaries. Before reading, the page uploads anything the outbox still holds (`flushPerformLog`).

## Tests

`log` + `review` (`review.test.ts`, driven through Perform mode's state machine: empty log, Back, off-plan only, missing BPM/key, crowd taps), `patterns.test.ts`, `feed.test.ts`, the seed (`lib/mock/db/seed.test.ts`), routes (`app/api/review/review-routes.test.ts`, `app/api/perform/perform-routes.test.ts`, `app/api/taste/taste-routes.test.ts`), and `qa/e2e/review.test.mjs` (perform → end → played → review → rate → reviewed → `/review` insights → learned signals).
