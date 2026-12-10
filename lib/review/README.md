# lib/review — the post-set review and pattern recognition

Phase 6 of the DJ set cycle (Review). After a set, the review page (`/gigs/[id]/review`, `components/review/gig-review.tsx`) looks back on what actually happened at the decks, from the gig's perform log (`perform_sessions` / `perform_events`, `lib/perform/`), and the DJ rates it 1–5 with notes. Across every set played, pattern recognition turns the logs into plain-English insight cards on `/review` (`components/review/review-overview.tsx`) and feeds what it finds into the taste profile, which shapes the next dig.

| Module | What it does | Key exports |
| --- | --- | --- |
| `log.ts` | Reads a perform log (stored events, or the browser outbox's) back into the played sequence: start times and lengths, plan matching, off-plan picks and requests, skips, swaps, requests taken, crowd taps per track. Pure. | `readSetLog`, `SetLog`, `PlayedTrack`, `LogEvent`, `TakenRequest` |
| `review.ts` | One set's review: planned vs played (with each plan slot's fate), transitions with their mix badge and how they came about, the key journey, BPM/energy curves planned vs actual on one scale, the biggest crowd responses, length and counts; and a one-line summary. Pure. | `buildSetReview`, `summarizeSet`, `SetReview`, `ReviewTransition`, `wheelSteps` |
| `patterns.ts` | Pattern recognition across sets: home keys and key moves, the BPM ramp, go-to tracks and artists, always iced / never played, off-plan rate and when, rating correlations — as insight cards with documented thresholds. Pure. | `setPatterns`, `ReviewedSet`, `SetPatterns`, `Insight`, the thresholds |
| `feed.ts` | What the sets teach the taste profile: go-to (and always-iced) artists as ranking weights and plain-English prompt lines, stored as `taste_profiles.learned.sets`. Pure. | `setSignals`, `applySetSignals`, `SetSignals` |
| `store.ts` | Server: which session a gig's review reads (its last ended Perform-mode set), logs for many gigs in two queries, the review page's data, saving the rating → reviewed, pools and Dig 🧊 for patterns, the SoundCloud/Hypeddit pages of the gig's pool and bench (`lib/track-links.ts`). | `loadGigReview`, `saveGigReview`, `gigLogs`, `gigDigTracks`, `gigTrackLinks`, `pickSession` |
| `patterns-store.ts` | Server: the played/reviewed gigs with their sets, `/review`'s data, and `feedTaste` (run on every review save). | `reviewOverview`, `feedTaste`, `playedSets` |
| `client.ts` | Browser calls, and `localSetLog` — a gig's set from this browser's outbox when the site can't store perform logs yet. | `fetchGigReview`, `saveGigReview`, `fetchReviewOverview`, `localSetLog` |
| `share.ts` | The public share pages' data: the tracklist from `shared_tracklist`'s JSON through `readSetLog` (timestamps, BPM, Camelot + key, the mix badge into each track, off-plan/request, set length, the mix player) and the pool from `shared_gig`'s. Pure. | `tracklistView`, `poolShareView`, `TracklistView`, `PoolShareView`, `ShareView`, `SHARE_GONE_MESSAGE` |
| `share-store.ts` | Server: a gig's tracklist and pool links (get, mint or rotate, turn off; the gig must be the caller's) and what a stranger's token opens. | `shareLink`, `currentShareLink`, `revokeShareLinks`, `readShare`, `sharePath` |

Routes: `GET /api/gigs/[id]/review` (`{ gig, session, runs, review, log, links }` — `links`: SoundCloud/Hypeddit pages by Spotify id, shown on the transitions), `PUT /api/gigs/[id]/review` (`{ rating, notes }` → `{ gig, learned }`), `GET /api/review` (`{ gigs, patterns, insights }`). All scoped by `x-client-id`, Zod-validated, errors through `withGigsDb`.

## Share pages (6b)

A DJ shares a played set's **tracklist** from the review page's "Share the tracklist" card, and a gig's **pool** from the Share button in the gig page's pool toolbar. Each link is a read-only `share_tokens` row (scope `tracklist` or `pool`, per gig): get, copy, **New link** (the old address stops working) and **Turn off**. Strangers need no login and see no app navigation (`components/share/`, inside `components/guest/public-shell.tsx`).

**Stable public URLs — other features link to these, keep them:**

| URL | What it shows | Who links to it |
| --- | --- | --- |
| `/t/<token>` | The played set, 1001Tracklists-style: the night (name, date, track count, set length), the recorded mix when the DJ added one (SoundCloud/Mixcloud official player, loaded only when the listener presses play), then numbered rows with when each track came in ("0:00", "1:02:03"), cover, title, artist, BPM, Camelot + key, off-plan/request and the mix badge into it. | The review page; **Phase 14's public gigs feed** attaches it to a gig. |
| `/s/<token>` | A gig's pool: name, date, the tracks with cover, BPM, Camelot + key, up to three genres and SoundCloud/Hypeddit link-outs where research found them. Never the brief, notes, bench, reactions or other sources. | The gig page's pool toolbar. |

`<token>` is base64url, 22–64 characters (`lib/share-tokens.ts`). A revoked, expired or unknown token, or a token of the other kind (a pool token at `/t/`), shows "This link was turned off or never existed."

**`GET /api/share/<token>`** (public, `Cache-Control: no-store`) answers `ShareView` (`share.ts`):

```ts
{ kind: "tracklist", tracklist: {
    gig: { name, gig_date, start_time, end_time, status },
    mix: null | { provider: "soundcloud" | "mixcloud", url, embed_url, height },
    set: null | { started_at, ended_at, live, length_ms, length },   // null until the gig has a Perform-mode set
    tracks: [{ number, offset_ms, timestamp, title, artist, artwork_url, bpm, camelot, musical_key,
               source: "plan" | "off_plan" | "request", transition: MixBadge | null }] } }
| { kind: "pool", pool: { gig: { name, gig_date },
    tracks: [{ number, title, artist, mix, artwork_url, bpm, camelot, musical_key, genres,
               links: { soundcloud?, hypeddit? } }] } }
```

or `404 { error, code: "not_found" }` (one message for revoked and unknown links) or `503 { code: "needs_migration" }`. Owner routes: `GET/POST/DELETE /api/gigs/[id]/share?scope=tracklist|pool` (`POST { rotate? }` → `{ scope, token, path }`; `GET` answers `token: null` while off). The mix link is `gigs.mix_url` (Phase 1 column), set through `PATCH /api/gigs/[id]` `{ mix_url }` and validated by `lib/mix-embed.ts` (https SoundCloud track/set or Mixcloud show only; empty clears it).

Reads go through security definer functions only: `shared_tracklist(token)` (migration `20261209040000_review_share.sql`: a live tracklist token's gig — name, date, times, status, mix link — and its latest ended Perform-mode set's `track_started` / `back` / `session_ended` events with rebuilt track snapshots; the plan as spotify ids of the tracks that were played only (`20261209120000`: what was planned but never played stays private); the payload cut to the off-plan source and whether a guest request was answered — no guest names, request ids, crowd taps, notes or ids) and Phase 1's `shared_gig(token)` for pools. Before `20261209040000` is applied, pool links still work and tracklist links answer `needs_migration`.

## The status flow

Ending a Perform-mode set (`PATCH /api/perform/sessions/<id>` with `status: "ended"`) moves its gig to **played** unless it's already played or reviewed (`lib/perform/store.ts`); the gig page can also **Mark as played** by hand. Saving the review moves it to **reviewed**. `/gigs/<id>/review` and `/review` belong to the Review stage in the nav (`lib/cycle.ts`).

## Closing the loop

`feedTaste` re-runs `setPatterns` over every played set on each review save and replaces `learned.sets` (null below two sets). `lib/dig/taste.ts` adds its artist weights to ranking (`tasteWeights` → the bench, `lib/dig/rank.ts`) and one line to research prompts (`tasteFragments`); the Taste page lists it under "From your sets", and Reset (`POST /api/taste/reset`) clears it with the other learned signals.

## Without the database update

6a needs no migration: the rating uses Phase 1's `gigs.review_rating` / `review_notes` / `reviewed_at`. When the perform tables are missing, `GET /api/gigs/[id]/review` still answers (`log: "needs_migration"`) and the page builds the review from this browser's outbox; `/review` still lists gigs, without summaries. Before reading, the page uploads anything the outbox still holds (`flushPerformLog`).

## Tests

`log` + `review` (`review.test.ts`, driven through Perform mode's state machine: empty log, Back, off-plan only, missing BPM/key, crowd taps), `patterns.test.ts`, `feed.test.ts`, the seed (`lib/mock/db/seed.test.ts`), routes (`app/api/review/review-routes.test.ts`, `app/api/perform/perform-routes.test.ts`, `app/api/taste/taste-routes.test.ts`), and `qa/e2e/review.test.mjs` (perform → end → played → review → rate → reviewed → `/review` insights → learned signals). Sharing: `share.test.ts`, `lib/mix-embed.test.ts`, `lib/share-tokens.test.ts`, the mock DB's share RPCs (`lib/mock/db/client.test.ts`), `app/api/share/share-routes.test.ts`, `pnpm test:db` (`shared_tracklist`: scope, liveness, exactly its gig, nothing private) and `qa/e2e/share-pages.test.mjs` (a stranger's context: tracklist and pool, new link, turn off, phone).
