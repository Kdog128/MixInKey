# Code review report: Dec 8–9 merges

About 47,000 lines of production code merged to `main` on Dec 8–9 (`7b8a93d..525930c`) without a correctness review. Macroscope reviewed all of it in 22 review-only PRs, and I read the code behind every finding. Of 232 Macroscope findings plus 16 found while reading, 244 are real and 4 are not. Reviewing the fixes turned up 5 more, including a Critical: deleting a gig refunded its paid research, so the Dig caps never bound. Every real Critical and High is either fixed in one of 61 small PRs into `main`, or handed to the agent whose PR changes that code. **Two fixes come with migrations you need to apply soon (see risk 1).** **Macroscope spend: $226.76** ($106.06 for the area reviews, $65.72 for reviewing the fixes, $54.98 for the report PR).

Triage of every finding: `qa/CODE_REVIEW.md`. How the review was run: `qa/REVIEW_LOG.md`. How to pick it up: `qa/REVIEW_HANDOFF.md`.

## Scope

- **Reviewed:** all production code in the diff: `app/`, `components/`, `lib/`, `supabase/migrations/`, platform config, and the mock-mode gate (`lib/mock/env.ts`, `install.ts`). That's 47,368 changed lines across 22 parts, each about 3,000 lines or fewer (Kdog128/MixInKey#36, #38–#49, #51–#59).
- **Not sent to Macroscope:** tests (about 15k lines), mock fixtures (`lib/mock/**`, `lib/recs/mock/**`), `qa/`, docs, lockfiles and a committed `tsconfig.tsbuildinfo`. Macroscope bills per KB, and these were about 45% more bytes for little customer risk. They're still unreviewed; ask if you want them done.
- **Outside the diff, but you asked for extra attention:**
  - Main's Spotify OAuth flow and the orphan-setlist claim: read, both fine (`api-own-3`, `api-own-4`).
  - The account data claim and the new Spotify/PKCE code: these exist only in the stranded Phases 6–8 PR Kdog128/MixInKey#31. I reviewed them there (`pr31-*`) and posted the findings on that PR.

## Findings by severity

| | Critical | High | Medium | Low | No severity given | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Macroscope's own rating | 4 | 59 | 97 | 32 | 40 | 232 |
| Our rating, real | 2 | 15 | 74 | 153 | — | 244 |
| Found by Macroscope while reviewing the fix PRs | 1 | 1 | — | 3 | — | 5 |
| Our rating, dismissed | — | — | — | 4 | — | 4 |

"No severity given": Macroscope found 40 issues it never posted as comments. Kdog128/MixInKey#39 and #43 hit "failed to post", #48 hit its comment limit, and #42 marked one "out of scope". They sit only in the check runs' details. I parsed them from there instead of paying for a second review.

Our ratings run lower than Macroscope's. It called many narrow races and UI edge cases High; we keep High for lost data, a broken main flow, a cost leak or a security weakness. Our "real" counts include the 16 findings from reading the code: 10 on `main` and 6 in Kdog128/MixInKey#31. Of the 5 found while reviewing fixes, 3 are narrow races Macroscope found in the new code of #79 and #80, after two review rounds each. They're narrower than what `main` does today, so they didn't block those fixes. `perform-5-4-f2` has since been fixed in #80 and `api-own-2-f1` in #79; `perform-5-4-f1` is still open. The other 2 came from reviewing #145 and are older than this review: `api-10-f1` (High), visitor write grants on `research_runs` that could undo counted spend, fixed in #145; and `api-11` (Critical), deleting a gig cascading away its research runs and the spend the caps count, fixed in #147. I first dismissed `api-10` (missing GRANTs) because our DB harness copied Supabase's old default grants. Supabase stopped those defaults on Oct 30, 2026, so it's now real and High, fixed in #145.

## What was fixed

61 PRs into `main` fix 176 findings: all 3 Criticals, 14 Highs, 57 Mediums and 102 Lows. Each PR has a test that fails on `main` and passes on its branch, and each was reviewed by Macroscope. Every comment was either fixed in a follow-up commit with its own test or, for the one narrower follow-up still open above, answered on the PR. All are marked ready to merge once their latest review is clean. Merge Kdog128/MixInKey#73 before #88, which is stacked on it.

**All merged:** every one of the 61 fix PRs is on `main`, merged between Dec 10, 22:52 UTC and Dec 11, 00:10 UTC. Each production deploy that ran succeeded; the others were cancelled when a newer merge superseded them. The last one, `e55fb75`, includes all 61 fixes and deployed fine. Five PRs (#128, #139, #142, #149, #150) conflicted with `main` on README tables or appended tests along the way. I merged `main` into each without a rebase, and their tests and end-to-end flows passed before they merged. Two migrations briefly shared version `20261210030000`: #144's `perform_sessions_setlist_owner` and the cache builder's `tracks_cache_quality`. The release agent's Kdog128/MixInKey#155 renames the latter to `060000`, following `docs/MIGRATIONS.md`'s merged-second rule. Until it merges, `qa/db/migration-versions.test.ts` fails on `main`.

| PR | Fixes | What |
| --- | --- | --- |
| Kdog128/MixInKey#63 | studio-own-1, studio-1-5 (**Critical**) | Studio AI assist (Claude Opus) caps were per server instance and keyed on any header string. They now use the shared `recs_ai_take_run` counter. |
| Kdog128/MixInKey#73 | dig-1-8, dig-1-14 (High), dig-own-2 | Dig's Perplexity caps hold when digs start together, and a run searches once instead of up to 6 times. |
| Kdog128/MixInKey#71 | perform-own-1 (High) | A guest link could make the server pay for BPM/key lookups (RapidAPI) for any track id. Lookups now count against per-link and site-wide caps. |
| Kdog128/MixInKey#62 | api-own-1 (High) | The GetSongBPM API key was logged on every cold start (since June). Same fix as Kdog128/MixInKey#64; merge one. **Rotate the key.** |
| Kdog128/MixInKey#75 | recs-2-4 (High), recs-2-6, recs-own-1 | One visitor could replace the shared tracklists that every visitor's "Played in sets" picks use. |
| Kdog128/MixInKey#79 | api-own-2, perform-3-h7 (High), api-own-2-f1 | Requests and guests could overwrite the shared track cache's titles and artwork that everyone sees, including writing back a row read before Spotify's own correction. |
| Kdog128/MixInKey#88 | dig-1-11, dig-1-12, dig-1-10 (High), dig-1-7 | A re-dig deleted the old pool before anything verified, and slow digs were failed. Stacked on #73. |
| Kdog128/MixInKey#85 | plan-3-1 (High), plan-3-4, plan-2-h1 | The Set Planner saved a different order from the one it showed, and stale edits could overwrite the set. |
| Kdog128/MixInKey#72 | midi-4 (High), midi-5, midi-3, midi-1, midi-2, perform-1-7, perform-1-8 | MIDI learn deleted the Load binding, and "Start set" logged the wrong track. The controller's port is now released when done, and device watching stops on unmount. After "Perform it again", the controller's next LOAD skipped the first tracks, and after a reorder (Play next, Swap, Skip) a loaded deck played as the wrong track. |
| Kdog128/MixInKey#76 | perform-own-2, perform-3-5 | Guest-sent artwork and preview URLs are checked; storage-blocked guests no longer share one id. |
| Kdog128/MixInKey#78 | perform-3-h2, perform-3-h3 | Guest filter: `fag!` got through, and "Spicy" was blocked as a slur. |
| Kdog128/MixInKey#80 | perform-3-13, perform-5-4, perform-5-5, perform-5-3, perform-5-1, perform-4-3, perform-3-14, perform-5-4-f2, perform-3-9, perform-3-10, perform-3-11, perform-3-12, perform-3-15 | Crowd and request links showed as off before the server had actually turned them off; a late Share answer could undo a Stop; the viewer count stayed after sharing stopped; after a restart, the request QR still pointed at the ended set, and Stop sharing could miss the new session's link; Close during a pending New link could leave requests open. Now-playing writes could land out of order, a failed played mark was never retried, a late accept could move a played request back, and the reaction meter could stay lit. |
| Kdog128/MixInKey#83 | perform-1-1 | The perform log dropped entries when browser storage was full. |
| Kdog128/MixInKey#141 | perform-2-8, perform-2-9, perform-2-10 | **Safe mode (the photosensitivity guarantee) missed flashes:** patterns inverting within a region (stripes, spinning spokes) kept region means flat; saturated red flashes weren't checked; and the dimming was a gamma estimate, so what was counted could differ from what was shown. |
| Kdog128/MixInKey#142 | perform-3-1, perform-3-6, perform-3-2, perform-3-3 | The guest page kept showing the previous track's room totals after the DJ moved on. Taps batched just before a track change were logged on the next track. An older answer could roll the totals back. A request on its way could replace a track picked meanwhile. Batches are also paced to the server's limit, and a refused one is resent. |
| Kdog128/MixInKey#140 | perform-2-2, perform-2-1, perform-2-6, perform-2-5, perform-2-3, perform-2-7 | The visualizer never locked onto kicks that fell between the beat clock's beats (the clock starts when Next is pressed). A new track's clock could be pulled back to the last track's tempo. A preview that wouldn't play showed as on, every track change reopened the microphone, a device at 3 fps never lowered quality, and a restored visuals setting could keep showing the old one. |
| Kdog128/MixInKey#139 | dig-3-14, dig-3-15, api-1 | On a gig's Dig page, a slow earlier action or a poll could roll the pool back over a newer change until the next poll (or for good, with polling off), and a poll could put back the stage, prep state or set link the DJ had just saved. |
| Kdog128/MixInKey#143 | api-2, api-4 | When saved sets failed to load, the gig page said "No saved sets yet", with no way to retry; with two linked sets, the second row's Perform this set opened the first. |
| Kdog128/MixInKey#147 | api-11 | **Critical, cost.** Deleting a gig deleted its research runs, which are what the Dig spend caps count, so create, dig, delete, repeat never hit either cap. Runs now outlive their gig. Migration below. |
| Kdog128/MixInKey#145 | api-10, api-10-f1 | The Dec 9 tables had no explicit grants. Since Supabase's Oct 30, 2026 change, that means 42501 on every Data API query, the server's included. The grants are now explicit, and `research_runs` is read-only for visitors so they can't undo counted spend. Migration below. |
| Kdog128/MixInKey#152 | venues-4, venues-7, venues-8, venues-10 | A long venue profile pushed "Start the brief from this venue" past the brief's 4,000-character limit, so it failed; a track first seen in a review never got its Spotify id, BPM or key from later plays. A daytime peak around noon was learned as midnight, and a one-sided peak BPM override was saved and then ignored. |
| Kdog128/MixInKey#151 | venues-1, venues-5, venues-6, venues-9 | On a gig's day, its tracklist link field appeared only the next day though the feed already listed the set as past; gigs in different time zones were listed out of order.; a feed rename racing a new link could revive the old link.; a withdrawn feed kept serving from caches for minutes, then once more stale. |
| Kdog128/MixInKey#150 | studio-1-7, studio-1-10, studio-1-9, studio-1-8, studio-1-12 | A full browser storage quota broke stem separation, and every retry downloaded the model again. Saving stems read every cached track's audio (about 250 MB each) just to evict, and two tabs could keep more than 3. Stretched vocals could start silent, and a slower file load could replace a newer one. |
| Kdog128/MixInKey#149 | studio-1-1, studio-1-2, studio-1-3, studio-1-4, studio-1-6 | Studio assist could suggest a vocal that ran past B's end, or past A's vocal, without counting double or half time. A drum intro near a track's end looped bars that don't exist, rendering silence. An echo-out and a loop roll on the same bar cancelled each other. |
| Kdog128/MixInKey#148 | recs-1-1 | The shared provider limiter kept a slot forever when a task threw before returning a promise. Latent: today's callers pass async functions. |
| Kdog128/MixInKey#146 | api-7 | Two link rotations at once could leave two live links; they now end on one. |
| Kdog128/MixInKey#144 | api-9 | An anon-key caller could point its own Perform session at another visitor's saved set (RLS checked the gig, not the set). Migration below. |
| Kdog128/MixInKey#138 | prep-1-4, prep-1-1, prep-1-5, prep-1-6, prep-1-9, prep-1-2, prep-1-8 | The library scan had several problems: it lost the tags after large cover art in unsynchronised ID3 tags and after some iTunes-sized frames; it froze on a FLAC with many repeated comments; it took a remix by DJ A for one by DJ B; it spun forever where storage is blocked; and it kept a file whose read failed as untagged until the file changed. Export filename patterns ending .opus/.aifc also got .mp3 appended. |
| Kdog128/MixInKey#137 | dig-3-12, dig-3-13, dig-3-11 | A double-click skipped a seed-track question; cancelling a taste-quiz retake within 160 ms still saved it; the research log stopped following when a poll added many lines. |
| Kdog128/MixInKey#136 | dig-3-8, dig-3-6, dig-3-7, dig-3-3, dig-3-10, dig-3-9 | Dig previews: a failed one never loaded again, and clicking a track still loading could play the previous track's audio. Pause showed when the browser refused to resume, one that arrived after leaving the page played with no controls, and the playing row's waveform never showed progress. Typing a theme that starts with a chip's name lost the text. |
| Kdog128/MixInKey#135 | prep-2-9, prep-2-1, prep-2-8 | When a gig's set failed to load, Prep checked the pool instead and could mark the gig prepped; a prepped pool-only gig offered a Perform link that couldn't open; a rescan kept the old track count. |
| Kdog128/MixInKey#134 | perform-4-5, perform-4-4, perform-4-6, perform-2-4 | After a reload, Chill mode loaded forever instead of offering "Tap to start the music"; on iPhones, audio stayed off after a call or backgrounding; pausing in a preview's last seconds silenced the rest of it; a stale Spotify play could start the wrong track (behind a flag, unreachable today). |
| Kdog128/MixInKey#132 | perform-1-5, perform-4-2 | Space on a focused button went to the next track (Perform) or paused (Chill) instead of pressing it. It now presses buttons reached with Tab and stays the shortcut after a click, so a Space after clicking End set doesn't end the set. |
| Kdog128/MixInKey#131 | perform-4-1 | When Chill's queue ran out, it stuck on the finished track with a Pause button, and tracks queued later never started. |
| Kdog128/MixInKey#130 | perform-1-4 | A short track's mix cue said "32-bar blend" for a shorter window. |
| Kdog128/MixInKey#129 | perform-1-9 | A hide and show while the screen wake lock was being requested could take a second lock, and leaving Perform mode didn't release it. |
| Kdog128/MixInKey#92 | perform-1-2, perform-1-6 | Perform log lost after a saved set was deleted; Perform mode crashed when storage was blocked. |
| Kdog128/MixInKey#87 | perform-5-8 | Crowd publishes undid guest requests' "now playing", so reactions landed on the wrong track. |
| Kdog128/MixInKey#94 | perform-3-h5 | The same race, from the guest-requests side. |
| Kdog128/MixInKey#95 | perform-3-h6, perform-3-7, perform-3-8 | After 300 party suggestions, new ones never reached the DJ; a failed party link change (including a turn-off) was silent; a failed add or reject could hide a suggestion until the next poll. |
| Kdog128/MixInKey#77 | api-6, prep-2-7, prep-2-5, api-3 | Concurrent Prep saves erased each other, and a PATCH linking one set and unlinking a wrong one linked the set before failing. |
| Kdog128/MixInKey#84 | prep-2-6, prep-2-3 | Closing the export dialog dropped the last edit, and settings only in this browser were labelled "Saved for you". |
| Kdog128/MixInKey#86 | prep-2-2 | A BPM/key fix was reported as "Saved" when nothing was saved. |
| Kdog128/MixInKey#89 | prep-1-3 | More spreadsheet formula starts are escaped in CSV exports (guest-supplied names can reach them). |
| Kdog128/MixInKey#91 | dig-2-1 | Reordering the pool undid locks and brought back removed tracks. |
| Kdog128/MixInKey#81 | dig-3-5 | Enter, or clicking a result, in the brief's track search submitted the brief and started paid research. |
| Kdog128/MixInKey#82 | recs-2-1, recs-2-2 | One web research lookup could be paid for twice. |
| Kdog128/MixInKey#70 | studio-2-5, studio-2-3, studio-2-2 | Loading Track B wiped Track A's Studio edits; a drum-only intro applied before stem separation exported a full-mix intro; old assist suggestions could be applied to a changed track. |
| Kdog128/MixInKey#74 | studio-2-1 | The Studio assist sent titles and artists, although it says it sends song structure only. |
| Kdog128/MixInKey#107 | plan-1-7, plan-1-9, plan-1-1, plan-1-3, plan-1-4, plan-1-6, plan-1-8 | Rekordbox import picked the wrong recording; an empty playlist scrambled folders; colliding ids for unmatched tracks; live fatigue went quiet mid-run; an incomplete copy hid a complete recommendation; a minutes build came back empty when only a short track fit; a suggested "tempo change" didn't break the run. |
| Kdog128/MixInKey#110 | shared-2-4 | A remembered UI choice snapped back when browser storage was blocked or full. |
| Kdog128/MixInKey#114 | dig-1-5, prep-1-7, dig-1-2, dig-2-12, dig-2-18 | Text folding dropped every non-Latin letter: Dig merged different Japanese, Chinese or Cyrillic tracks, the shared brief cache could reuse the wrong research, and the library match confused "東京 Love" with "大阪 Love". |
| Kdog128/MixInKey#123 | perform-5-7 | `/perform` didn't render at all in a browser that blocks storage. |
| Kdog128/MixInKey#128 | studio-2-9, studio-2-6, studio-2-4, studio-2-7, studio-2-8, studio-2-10, studio-2-11, studio-1-11 | A crafted `/studio?task=` link crashed the Studio page; the mashup preview cut the vocal short at double or half time; dragging the vocal lagged the pointer; times read "3:60"; the RMX banner ignored hand corrections; Remove left a preview playing; a full storage broke RMX status. A preview finishing after the Studio closed started a loop nobody could stop. |
| Kdog128/MixInKey#126 | plan-2-7, plan-2-1 | Keyboard users could get stuck in the Energy Arc when a track had no BPM, and the last node lost its ring and highlight. |
| Kdog128/MixInKey#124 | plan-2-2, plan-2-3, plan-2-4, plan-2-6, plan-2-5 | The set length field couldn't be typed into, dragging the curve stuttered, a popularity slider did nothing, and "Reset to defaults" didn't reset after a full storage. |
| Kdog128/MixInKey#122 | perform-5-6 | An ended set still showed a track Playing and one Next in the launcher's running order. |
| Kdog128/MixInKey#121 | perform-5-2 | Crowd screens on other devices froze on the old track after the DJ reloaded Perform mode, while still showing "connected". |
| Kdog128/MixInKey#119 | dig-1-13 | After 20 bench refills, a gig lost its dig's status and log, and refills could spend a web search instead of using leftovers. |
| Kdog128/MixInKey#117 | dig-1-4, dig-1-1 | A hung ReccoBeats or Spotify sign-in stalled a dig step past its lease, and one web page quoted by several searches counted as several sources. |
| Kdog128/MixInKey#113 | shared-2-1, shared-2-2, shared-2-5 | A waveform peek spun forever after a failed download, tap tempo could show NaN, and mix badges showed blank keys for tracks with only a musical key. |

One more High needed no PR: `venues-11` (venue learning read the wrong fields from real perform logs) was already fixed on `main` by Kdog128/MixInKey#37.

**Migrations for you to apply (none applied by me):**

| File | PR | What | Until it's applied |
| --- | --- | --- | --- |
| `supabase/migrations/20261210000000_dig_renumber.sql` | Kdog128/MixInKey#91 (**merged**: apply it now) | `dig_renumber()`: sets a gig's pool or bench positions (and the bench's rank) in one `UPDATE`, service role only, add-only | Reorders use position-only updates, one per row: no reverted locks or resurrected tracks, but two reorders at once can interleave |
| **`supabase/migrations/20261210040000_data_api_grants.sql`** | Kdog128/MixInKey#145 | Explicit Data API grants for the 18 tables the Dec 9 migrations create; `research_runs` read-only for visitors | **If the Dec 9 migrations are on the project, the app gets 42501 on those tables now** (check with the read-only query in #145) |
| **`supabase/migrations/20261210050000_research_runs_outlive_gig.sql`** | Kdog128/MixInKey#147 | `research_runs.gig_id` nullable, `on delete set null` | Deleting a gig still refunds its research, so the Dig caps don't bind |
| `supabase/migrations/20261210030000_perform_sessions_setlist_owner.sql` | Kdog128/MixInKey#144 | Replaces the `perform_sessions_visitor` RLS policy with one that also checks the saved set is the caller's; no data changes, safe to re-run | Nothing visible: the app's server routes use the service role; anon-key callers can still link a session to another visitor's set id |
| `supabase/migrations/20261209030000_recs_research.sql` (existing, from Dec 9) | Kdog128/MixInKey#63, #71 | `recs_ai_usage` and `recs_ai_take_run`, the shared daily counter the caps use | On Vercel the Studio assist stays rule-based, and guest requests for uncached tracks arrive without BPM/key (both fail safe) |

## Sent to other agents instead of fixed

- **Kdog128/MixInKey#31 (Phases 6–8, being rescued by the release agent):**
  - The account claim and Spotify OAuth review (`pr31-1`…`pr31-6`). These include a High: seven per-visitor routes skip the claimed-id lock. There are also an open redirect after sign-in and a permanent takeover of any visitor id an account learns.
  - `plan-3-3` (High): unmatched Rekordbox tracks come back as "Unknown Track" after Save. This needs a `setlist_tracks` migration and the setlists routes that #31 changes.
  - `dig-1-6`, Low: a dropped Perplexity response is reported as "unreadable" instead of a timeout. It's in `searchPerplexity`, which #31 rewrites.
  - `dig-1-9`, Medium: two digs can run on one gig at once. It's in `startResearch`, which #31 rewrites, and needs a one-active-run partial unique index (a migration).
  - `plan-1-2` and `plan-1-5`, in the Rekordbox import flow #31 rewrites: a playlist over 500 tracks imports nothing after paying for every lookup, and closing the dialog mid-read still commits.
  - `perform-3-4`, Low: the guest search keeps the previous query's results clickable. It's in `guest-search.tsx`, which #31 rewrites.
  - `dig-3-1`, `dig-3-2` and `dig-3-4`, all Low, are Dig UI lines next to ones #31 edits. A drop can land one slot off while a dig streams in; the Build button disagrees with the server about wanted-only and short briefs; bench rows lose BPM, key and tap tempo in the tablet bench sheet.
  - A table of the fix PRs that touch files #31 also changes. They don't overlap its hunks.
- **Kdog128/MixInKey#109 and #93 (UI agents, rewriting the mobile nav):** `shared-2-3`. On landscape phones the More/Tools sheet runs off the top of the screen and can't be scrolled. A one-line fix is suggested on #109, which edits that exact line. #93 also deletes the `/prep` overview card, which resolves `prep-2-4`: a failed pool load showed "nothing to check yet".
- **Kdog128/MixInKey#93 (release agent, restructuring the sidebar and moving the gig page into tabs):** `api-5` (Medium), where adding the venue to the brief remounts the details form and drops unsaved edits; and `api-8` (Low), where Studio opened from the nav isn't cross-origin isolated, so stem separation runs single-threaded until a reload. Both are in lines #93 (and #109) rewrite. Fixes and test ideas are [on #93](https://github.com/Kdog128/MixInKey/pull/93#issuecomment-7577151838).
- **Kdog128/MixInKey#125 (release agent):** `venues-3` (unchecking "Show this gig on my public feed" during a save doesn't stick): a one-line `disabled={saving}` on the line next to #125's change, [handed over there](https://github.com/Kdog128/MixInKey/pull/125#issuecomment-7579189775).
- **Kdog128/MixInKey#103 (refine gigs and venues, another agent):** `venues-2` (saving one venue form dropped the other's unsaved edits) is already fixed there: the forms are no longer keyed on `updated_at`.
- **Kdog128/MixInKey#65 (carries the recs agent's engine to `main`):** 19 ranking findings in `lib/recs` (5 Medium, 14 Low). The recs agent owns ranking. First posted on Kdog128/MixInKey#34, which turned out to be closed. Kdog128/MixInKey#66 links to them. On that branch since: `recs-1-2`, `1-3`, `1-5` and `1-7` are fixed, `1-6` is gone (the sources run in parallel) and `1-8` is mostly covered. Five Lows are still open there (`recs-1-4`, `1-9`, `1-10`, `1-11`, `1-12`); [a status note on #65](https://github.com/Kdog128/MixInKey/pull/65#issuecomment-7578246358) lists each with its one-line fix.

## Dismissed

| ID | Why |
| --- | --- |
| recs-2-11 | The single-page Spotify reads are deliberate bounds (at most 20 playlists), not a missed pagination. |
| studio-1-13 | The WAV encoder's only caller is always stereo, so the odd-frame mono case can't happen. |
| api-own-3 | Main's orphan-setlist claim is safe: it only moves rows with a null `client_id`, and only for the owner id set in the environment. |
| api-own-4 | Main's Spotify OAuth flow is sound: random state in an httpOnly SameSite=Lax cookie, tokens in httpOnly cookies, same-origin redirects. |

## Still open: top 5 risks

1. **Migrations to apply, all now on `main`.** I applied none of them. The app works with or without each one, and each is safe to re-run. In order:
   - `20261210000000_dig_renumber.sql` (#91): atomic Dig reorders. Until it's applied, two reorders at once can interleave.
   - `20261210030000_perform_sessions_setlist_owner.sql` (#144): a Perform session can only point at the visitor's own saved set.
   - `20261210040000_data_api_grants.sql` (#145): explicit Data API grants for the Dec 9 tables, and visitor writes revoked on `research_runs`. Production's `/api/mashup-ideas` answers 200 (`docs/MIGRATIONS.md`), so the project still grants new tables by default and the app isn't blocked today. Apply it anyway, soon: until then anyone with the anon key can rewrite `research_runs`, which the Dig spend caps count. #145's description has a read-only query to check the grants.
   - `20261210050000_research_runs_outlive_gig.sql` (#147): until it's applied, deleting a gig still deletes its research runs, and the Dig caps stop counting them.
   - The Studio, guest and research caps rely on `recs_ai_usage` (`20261209030000`); confirm it's applied (`qa/db/check-schema.sql`).
2. **The account claim and sign-in in Kdog128/MixInKey#31.** None of this is on `main` yet, but it's being rescued:
   - Seven routes skip the claimed-id lock, so a claimed id still opens the account's feed, venues and mashup ideas without signing in.
   - `return_to=/%09/evil.com` redirects off-site after sign-in.
   - Any account can permanently claim a visitor id it learns.

   These must be fixed before that rescue merges.
3. **The visitor id is the only credential.** `x-client-id` is a self-minted UUID with no secret behind it. RLS checks the same header, and `readVisitorClientId` also accepts `?client_id=` in URLs, where ids end up in logs and referrers. Anyone who learns an id has that visitor's data. Accounts (#31) are meant to fix this, which is why risk 1 matters.
4. **Shared data anyone can write.** `/api/tracks/essentia` (older than this run) lets any caller store a BPM/key for any Spotify id in the shared cache that every visitor reads. #79 stops metadata overwrites but not readings. Pasted tracklists (#75) are also still shared by everyone, by design. Whether they should be is a product call.
5. **Concurrency the database doesn't enforce.** Nothing stops two active research runs per gig (`dig-1-9`), and pool capacity (`dig-2-*`) and guest-request dedupe and caps (`perform-3-h8`, `h9`) are all check-then-write. Most of the review's race fixes use `updated_at` compare-and-swap in app code. The remaining ones need unique or partial indexes, which are migrations. They're deferred and listed in `qa/CODE_REVIEW.md`. 33 real findings remain open (5 Medium, 28 Low, including 1 follow-up), mostly UI edge cases, and tests and mock fixtures were never sent to Macroscope.

## Spend

| What | Reviews | KB billed | $ |
| --- | ---: | ---: | ---: |
| 22 area review PRs | 22 | 2,120.4 | 106.06 |
| 61 fix PRs, every push re-reviewed | 129 | 1,314.4 | 65.72 |
| Report PR Kdog128/MixInKey#99, every push | 45 | 1,098.9 | 54.98 |
| **Total** | **196** | **4,533.7** | **226.76** |

All reviews ran in Balanced mode at $0.05/KB, with a $0.50 minimum per review. Each check run's "Billed Total" line gives the actual figure. Macroscope reviewed every PR on its own once the limit was raised, so I posted no `@macroscope-app review this PR` comments: on a PR it had already reviewed, a manual trigger would have billed a second review. Further pushes are billed only on the change since the last review, with the same $0.50 minimum; this table doesn't include the review of the commit that adds it. On Kdog128/MixInKey#132, Macroscope skipped the correctness check ("All code in this push has already been reviewed") and ran only its approvability check, which billed nothing. A `@macroscope-app review this PR` comment didn't start a review: the integration posts comments under Macroscope's own app identity.
