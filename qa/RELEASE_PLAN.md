# Release plan: open PRs, merge order, migrations and env vars

Written 2026-12-10 00:05 UTC, updated 2026-12-10 for migrations `100000` – `180000`, `main`'s `20261210000000` – `20261210020000`, and the reconciliation of #31's taste writes with the recs engine's (#120) at 23:40 UTC. `docs/MIGRATIONS.md` (from `main`'s #100) has production's status per file; `qa/db/check-schema.sql` shows what any database is missing. Use it top to bottom. Each merge to `main` deploys to production, and the code on `main` expects its migrations, so **apply a PR's migrations in Supabase before merging that PR**. Every DB-backed feature shows a "needs the database update" state instead of failing when its tables are missing.

## Where things stand

On `main` now:

| Merged into `main` | What | Migrations it needs |
| --- | --- | --- |
| Kdog128/MixInKey#2, #8 | Phase 0: mock mode, QA tooling | none |
| #3, #6, #9 (recs agent) | What's Next, playlist co-occurrence, quality bar + DJ-set/Beatport research | `20261209010000_playlist_scan_cache`, `20261209030000_recs_research` |
| #7, #13/#14 (phases 10–18) | Web MIDI live sync, Studio, RMX | none |
| #10, #29 | Compatibility dashboard | none |
| #12 (carrying #15, #21, #22, #23, #18, #19) | Phases 1–5 (gigs, Dig, Plan, Prep, Perform) + public gigs feed + venue memory | `…020000` → `…020300`, `…030500`, `…050000`, `…060000` |
| #91, #100 (release agent) | Atomic pool/bench reorder; every migration safe to re-run, `check-schema.sql`, `docs/MIGRATIONS.md` | `20261210000000_dig_renumber` |
| #120 (recs agent, recs parts 4–11) | One recommendation engine, 🔥/🧊 on What's Next learning into the taste profile Dig shares, recs lab | `20261210010000_recs_golden`, `20261210020000_recs_record_reaction` |

Still open, or stranded:

| PR / branch | What | Status |
| --- | --- | --- |
| **Kdog128/MixInKey#31** `murmur/phase-8-hardening` → `main` | Phases 6, 7 and 8 | Open, mergeable. Phases 6 and 7 were stranded: #24 (with #25 inside) was merged into `murmur/phase-1-foundations` 8 s after #12 had merged that branch into `main`. #31 carries them. |
| Kdog128/MixInKey#30 (recs agent) | Set Planner recommendations from the engine | Open. Conflicts with #31 (see below). |
| `murmur/phase-13-venues` (no PR) | Phase 16: mashup and acapella finder | **Stranded.** #20 was merged into this branch 9 s after #19 had merged it into `murmur/phase-14-gig-feed`, so it reached neither #18 nor `main`. It also fails its own test (`lib/mashups/find.test.ts`) once combined with `main`'s recs engine (#9), independent of this track. The phases 10–18 agent needs to fix that and open a PR from this branch to `main`. |
| #1 `macroscope-test` → `pre-scope` | Old test PR | Not part of this release. |

## Merge order

1. **Apply the migrations `main` already needs** (section "Migrations", step A). `main` is live with Phases 1–5 + gigs feed + venues; until these are applied, those pages show their "needs the database update" state.
2. **Merge Kdog128/MixInKey#31** (Phases 6–8) after applying step B.
3. **Merge Kdog128/MixInKey#30** (recs agent).
   - Expected conflicts with #31 (`git merge-tree`): `README.md`, `app/setlist/page.tsx`, `components/compatible-track-row.tsx`, `components/setlist-recommended-next.tsx`.
   - If #30 goes first instead, I merge `main` into #31 and resolve it on our side. Either order works; the second PR resolves.
4. **Mashups PR** (phases 10–18 agent, from `murmur/phase-13-venues`) once its test is fixed, after applying step C. Expected conflicts with `main`: `CHANGELOG.md`, `lib/nav-items.ts`, `lib/nav-items.test.ts`, `lib/gradient-flow-masks.ts`, `lib/mock/db/schema.ts`, `lib/reccobeats.ts`, `qa/e2e/server.mjs`. I resolved the same set in a dry run: all unions. The one real change is `lib/reccobeats.ts`, where both sides added a field (`danceability` here, `instrumentalness` there) and both helpers collapse into one.
5. **Kdog128/MixInKey#127** (the release agent's report and handoff) goes last, after #31 (owner, 2026-12-11).
6. Phase 9 (final QA), as its own PR.

Why the conflicts were so many: three agents stacked PRs on the same base branch (`murmur/phase-1-foundations`). Whichever stack landed second conflicted in ~15 files. To make the stack linear, I merged #18's branch into Phase 2 and resolved everything on this track's branches (main ← Phase 1 ← #18 ← Phase 2 … 8). That's why #18 was marked merged together with #15. From here on, the plan is one PR per feature, straight to `main`.

## Migrations

Apply in the Supabase SQL editor, one file at a time in the order below. Paste each file from `supabase/migrations/` on the branch named. The `supabase` CLI also works (`supabase db push --include-all`): `--include-all` is needed because several versions are older than ones already applied (e.g. `030500` after `030000`).

Never touch `sf7x7_*` tables; none of these files do.

**A. Needed now (the code is already on `main`), in this order:**

1. `20261209010000_playlist_scan_cache.sql` (recs agent, #6). Skip if already applied.
2. `20261209020000_cycle_gigs.sql`
3. `20261209020100_cycle_dig.sql`
4. `20261209020200_cycle_perform.sql`
5. `20261209020300_cycle_share.sql`
6. `20261209030000_recs_research.sql` (recs agent, #9)
7. `20261209030500_dig_research_state.sql`
8. `20261209050000_gig_feed.sql` (phases 10–18, #18)
9. `20261209060000_venues.sql` (phases 10–18, #19)
9a. `20261210000000_dig_renumber.sql` (Kdog128/MixInKey#91, on `main` since 2026-12-10). Adds `dig_renumber()`, so a pool or bench reorder is one statement. Until it's applied, reorders fall back to one update per row.
9b. `20261210010000_recs_golden.sql` (recs agent, #120). The recs lab's golden set tables.
9b′. `20261210010000_tracks_cache_quality.sql` (cache builder, on `main` since 2026-12-11). Nullable quality columns and indexes on `tracks_cache`. **It shares its version with 9b**: in the SQL editor apply both, in either order. `supabase db push` keys files by version, so it would trip on the pair; renaming is up to `main`'s owner of either file. It's not yet in `docs/MIGRATIONS.md` or `qa/db/check-schema.sql`.
9c. `20261210020000_recs_record_reaction.sql` (recs agent, #120). Adds `taste_profiles.learned_overflow`, `learned_reset_at` and `recs_record_reaction()`: a 🔥/🧊 (What's Next's or Dig's) and what it teaches are saved in one transaction. #31's graveyard thaw goes through it too, and #31's backups carry the two columns, so apply it before merging #31 (a database without the columns backs up no taste profile).

**B. Before merging Kdog128/MixInKey#31:**

10. `20261209040000_review_share.sql`
11. `20261209045000_festival_lookups.sql`
12. `20261209046000_accounts_claim.sql`
13. `20261209047000_share_scope_set_owner.sql`. Replaces `shared_gig()` so a tracklist token can't read the pool, and adds two restrictive RLS policies.
14. `20261209080000_accounts_claim_all_tables.sql`. Replaces the two claim functions so the claim covers every table with a `client_id`.
15. `20261209090000_backup_restore_replace.sql`. Adds `restore_backup_replace()`: a backup "replace" restore runs in one transaction and keeps feed publications, share links and venue links of gigs that come back. Until it's applied, Settings' replace restore answers "needs the database update" (merge still works).
16. `20261209100000_taste_learned_patch.sql`. Adds `update_taste_learned()`: a post-set review updates the played-sets feed in one statement, so a Reset at the same moment is kept. 24 replaces it with `patch_taste_learned()`. Until either is applied, it falls back to the previous read-and-save.
17. `20261209110000_claimed_ids_need_account.sql`. Replaces `mixinkey_client_id()` (the helper every per-visitor RLS policy uses) so a claimed visitor id opens nothing through the public anon key unless the request is signed in as the claiming account. The app itself uses the service key, so nothing changes for it.
18. `20261209120000_tracklist_played_plan_only.sql`. Replaces `shared_tracklist()` so a tracklist link no longer returns the Spotify ids of planned tracks that were never played. The page reads the same.
19. `20261209130000_backup_restore_venues.sql`. Replaces `restore_backup_replace()` so a backup "replace" restore takes venues and each gig's venue (backups now carry them), and so a column a row leaves out gets its default. Until it's applied, a replace of a file with venues answers "needs the database update" (merge still works).
20. `20261209140000_backup_restore_merge.sql`. Adds `restore_backup_merge()`: a backup "merge" restore adds its rows in one transaction, so a refused row can't leave a set without its tracks. Until it's applied, merge works request by request as before.
21. `20261209150000_claim_merge_revokes_backup_link.sql`. Replaces `claim_client_data()` so a merge turns the device's visitor-wide backup link off instead of moving it onto the account. **Changed 2026-12-11 01:10 UTC**: when the account's taste profile wins, the device's 🔥/🧊 now move marked as learned under no profile, so taking one back can't change the account's scores. If you applied it before then, apply it again.
22. `20261209160000_change_dig_reactions.sql`. **Retired 2026-12-10 23:40 UTC**: it now only drops `change_dig_reactions()` and `thaw_track()` if an earlier version created them. Dig reactions and the graveyard thaw are saved through `main`'s `recs_record_reaction()` (9c) instead, so What's Next and Dig learn into one taste profile without overwriting each other. Applying it on a database that never had the drafts changes nothing. If you applied an earlier version, apply this one.
23. `20261209170000_start_research_run.sql`. Adds `start_research_run()`: two simultaneous Dig starts on one gig start one dig. Until it's applied, starts work as before.
24. `20261209180000_taste_learned_merge.sql` (**renamed 2026-12-10 23:40 UTC** from `…180000_learned_merge_and_notes.sql`). Adds `patch_taste_learned()`: a Spotify and a Last.fm sync at the same moment no longer erase each other's listening signals, and a review's feed lands in place. It drops `update_taste_learned()` (16) and any `change_dig_reactions()`. Until it's applied, it falls back to 16. If you applied the old file, apply this one: it removes what the old one added.
24a. `20261211000000_visitor_claim_keys.sql` (**new 2026-12-11**, code review `pr31-3`). Adds the server-only `visitor_claim_keys` table: a visitor id can be claimed or merged only by the browser holding its claim key, so an account that learns an id can't take it. Until it's applied, the claim answers "needs the database update" (guest use is unaffected).

**C. Mashups (Kdog128/MixInKey#37, merged to `main` 2026-12-10) — apply now:**

25. `20261209070000_mashup_ideas.sql` (phases 10–18). No re-run of steps 14–15 is needed: the claim and the replace restore find `mashup_ideas` at run time.

**Version collisions fixed** (owner request, 2026-12-09 23:33Z): `030000`, `050000` and `060000` were each used twice. Ours were renamed, SQL byte-identical:
- `030000_dig_research_state` → `030500` (in 07b328f)
- `050000_accounts_claim` → `046000` (in 5999b31)
- `060000_share_scope_set_owner` → `047000` (in 6e70219)

The recs and phases 10–18 files kept their numbers. Every version is now unique, and the version order matches the merge order of each track.

### How the migrations were checked

`qa/db/test-migrations.sh` (`pnpm test:db`) runs everything on a throwaway local Postgres 15 in the VM:
1. A Supabase-like bootstrap (roles `anon`/`authenticated`/`service_role`, `auth.uid()`, `request.headers`).
2. The **pre-existing production schema**, as reconstructed from the code in `qa/db/baseline-inferred.sql`: `tracks_cache`, `bridge_cache`, `next_track_cache`, `favorites`, `setlists`, `setlist_tracks`, `comparison_history`, and an `sf7x7_guard` stand-in.
3. The migrations.
4. Every assertion file. Those cover:
   - RLS isolation between visitors
   - share tokens read-only
   - RLS on for every new table
   - no existing column changed
   - `sf7x7_*` untouched
   - claim races across two sessions
   - the gig-feed, venues and mashup checks from the other track

Results:

| Run | Result |
| --- | --- |
| Version order (empty DB + inferred production schema), every file applied twice (#100's harness: each must be safe to run again) | **446 / 446 passed** (28 files, incl. `main`'s `dig_renumber`, `recs_golden`, `recs_record_reaction`); `check-schema.sql`: all 69 objects present, RLS on |
| The real apply order: A, then C (already on `main`), then B | **446 / 446 passed** |
| On a completely empty database (no production tables) | Fails at `020000_cycle_gigs` (`setlists` doesn't exist), as expected: these migrations extend production's existing tables. |

**Not verified against the real production schema.** The VM has no Supabase credentials, and the live site doesn't ship the anon key, so I couldn't introspect production. To run the same check against the real schema (read-only, nothing applied to production):

```bash
supabase db dump --schema public -f prod-schema.sql   # from your machine, linked to the project
BASELINE_SQL=prod-schema.sql pnpm test:db
```

If production's legacy tables have extra columns or constraints, this is where it would show.

## Env vars (Vercel → Production)

Set before or with the merge that uses them. Values are never in the repo; `docs/SECRETS.md` has every variable and the rotation checklist.

**Already relevant (code on `main`):**

| Variable | Needed for | Without it |
| --- | --- | --- |
| `PERPLEXITY_API_KEY` | Dig research (Phase 2), Festival Match page lookups (#31) | Dig says "research is paused"; pasted lineups still work |
| `DIG_DAILY_CAP_PER_VISITOR` / `DIG_DAILY_CAP_GLOBAL` / `DIG_CACHE_TTL_HOURS` | Perplexity cost caps | defaults 5 / 100 / 48 h |
| `PERPLEXITY_MODEL`, `PERPLEXITY_TIMEOUT_MS` | optional | sensible defaults |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | the Dig worker calling itself, if deployment protection is on | research steps run only while someone polls |
| `GUEST_FINGERPRINT_SALT` | guest request rate limits (Phase 5) | a built-in salt |
| `ANTHROPIC_API_KEY` or `AI_GATEWAY_API_KEY`, `RECS_AI_MODEL`, `RECS_RESEARCH_DAILY_CAP`, `RECS_RESEARCH_ENABLED` | recs agent's DJ-set/Beatport research (#9) | that research stays off |

**For #31 (all optional; features stay hidden until set):**

| Variable | Needed for |
| --- | --- |
| `SPOTIFY_OAUTH=1`, `SPOTIFY_TOKEN_SECRET` (32+ chars), optional `SPOTIFY_REDIRECT_URI` | Spotify sign-in, recently played, export to playlist. Also add the redirect URIs and allow-list users in the Spotify dashboard (`docs/SPOTIFY_SETUP.md`). |
| `ACCOUNTS=1`, `ACCOUNT_SESSION_SECRET`, optional `ACCOUNT_OAUTH_PROVIDERS` | Optional accounts. Also configure Supabase Auth (`docs/ACCOUNTS_SETUP.md`). The three account findings from the code review are fixed on #31 (2026-12-11): every visitor-data route, What's Next's included, binds claimed ids to their account (`pr31-1`); sign-in returns only to this site (`pr31-2`); a claim needs the browser's claim key (`pr31-3`, migration 24a). Turn it on only after 24a is applied. |

**Remove:** `ACOUSTICBRAINZ_API_URL` (dead provider, code removed in #31).

**Never set in production:** `MOCK_APIS`, `MOCK_*`, `RATE_LIMIT_SCALE`.

## After each merge

- Load `/gigs`, `/perform`, `/review` (after #31) and `/settings` on production as a fresh visitor. Each should render, not show "needs the database update".
- The Vercel deploy for the merge commit should be green. Builds for `murmur/*` agent branches are off by design (#16), so a PR's preview may not exist.
