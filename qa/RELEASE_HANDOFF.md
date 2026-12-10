# Release handoff

**This file is a self-contained prompt for whoever takes over the release (Claude Code, Codex, OpenCode, a human).** Read it top to bottom, then do "Exact next action". The timestamped history is in `qa/RELEASE_LOG.md`. Keep both current.

## The job

Owner's brief (Kdog128, 2026-12-10): get Kdog128/MixInKey (Next.js 16, Supabase, Vercel; live at mixinkey.vercel.app; pushing to `main` deploys) into a clean, fully merged, reviewed and working state while other agents finish. Parts:

1. Rescue stranded work.
2. Retroactive review. **Skipped by owner:** a separate review agent, `review-mixin-key-code`, owns it, and its comments count as review findings.
3. Fix what's visibly broken on the live site.
4. UI audit and cleanup.
5. Finish Phase 8.
6. Repo hygiene.
7. Final verification and `qa/RELEASE_REPORT.md`.

**Rules:**
- Release agents can't merge (`gh pr merge` is blocked). Prepare each PR, then post "Ready to merge. Apply these migrations first: …" and the owner merges.
- Never apply migrations to production. Files must be add-only and safe to re-run (`docs/MIGRATIONS.md`).
- Never push to `main` or to another agent's active branch, never force-push, never touch `sf7x7_*`, never commit secrets or media.
- Evidence goes through Murmur's upload. Every PR has a **Files changed** table and a CHANGELOG entry.
- Force a Macroscope review with `@macroscope-app review this PR`; re-run all reviews with `@macroscope-app run all enabled reviews on the latest commit`.
- Vercel previews are off for `murmur/**`, so test locally in mock mode and with read-only checks on production.

## Status (01:10 UTC, `main` at ab1294e)

| Part | State |
| --- | --- |
| 1.1 Phase 6+7 | In Kdog128/MixInKey#31 (phases 0–9 agent, active). Not mine. I commented about its sidebar overflow and its 5 unguarded policies (with a tested patch). |
| 1.2 AI picks + MCP | **Merged** as Kdog128/MixInKey#50. Macroscope found 9 issues after the merge; a helper is fixing them in `murmur/release-fix-ai-picks-review` (PR pending). |
| 1.3 Mashups | **Merged** as Kdog128/MixInKey#37, by another agent. |
| 1.4 key-shift leftover | Nothing to rescue (content already on `main`). |
| 2 Review | Skipped (owner). The review agent's report: `qa/CODE_REVIEW.md` + `qa/CODE_REVIEW_REPORT.md` in Kdog128/MixInKey#99; 26 fix PRs; #91 adds migration `20261210000000_dig_renumber.sql`. |
| 3.1 Sidebar fits | The owner's Kdog128/MixInKey#68 regrouped and compacted the nav. Kdog128/MixInKey#93 (dedicated sidebar agent) restructures it again (Gigs = one link, stages as gig tabs, You pinned) and tests the fit at 1440×900 / 1280×800 / 1280×720. My #90 and #96 are closed as superseded. |
| 3.2 Review in nav | Arrives with #31. With #93, Review is a gig-page tab after Perform (dimmed until #31 lands). |
| 3.3 Recs quality | Repro and tests posted on Kdog128/MixInKey#66. The recs agent is active in `lib/recs`. If it's idle 6+ h, fix it yourself (≤ 1 track per artist; never a seed or set track) in `murmur/release-fix-recs-diversity`. |
| 3.4 Production crawl | Done (read-only). Two bugs, fixed in Kdog128/MixInKey#104. |
| 4 UI | Audit and design doc in Kdog128/MixInKey#105. Layout pass Kdog128/MixInKey#118 is **ready to merge**. Accessibility pass Kdog128/MixInKey#125 **ready to merge**. PR B1 (gradient/glow) is dropped: the owner's own Kdog128/MixInKey#109 "Calmer look" does it and more (no gradient even on titles). PR A (type & spacing) and B2 (components) wait for #109 to land. |
| 5 Phase 8 | Being finished in #31 by its own agent (pushing within the last hour). Take over only if nobody has pushed to `murmur/phase-8-hardening` for 2+ hours. |
| 6.1 PR #1 | Already merged/closed. |
| 6.2 Stale branches | List below. |
| 6.3 Migrations | Kdog128/MixInKey#100: every file re-runnable, `test:db` applies twice, `qa/db/check-schema.sql`, `docs/MIGRATIONS.md`. **Ready to merge.** |
| 6.4 Docs | README / CHANGELOG / ROADMAP_COVERAGE update not started. Do it after #31 lands, so it describes what's actually live. |
| 7 Final verification | Not started. |

## My open PRs

| PR | Branch | What | State |
| --- | --- | --- | --- |
| Kdog128/MixInKey#98 | `murmur/release-fix-e2e` | Venue e2e checks recommendations again | **Merged** 23:00 (my documented review; Macroscope skipped it as test-only) |
| Kdog128/MixInKey#100 | `murmur/release-hygiene` | Re-runnable migrations, schema check, `docs/MIGRATIONS.md` | Ready to merge |
| Kdog128/MixInKey#104 | `murmur/release-fix-guest-pages` | Dead guest links stop polling; no app chrome under full-screen pages | **Merged** 23:00 |
| Kdog128/MixInKey#105 | `murmur/release-ui-audit` | `qa/UI_AUDIT.md`, `docs/DESIGN_SYSTEM.md` | Waiting on #109's direction for §2.5 |
| Kdog128/MixInKey#108 | `murmur/release-fix-ai-picks-review` | The #50 findings #102 didn't cover (5) | Narrowed after #102 merged; re-review requested |
| Kdog128/MixInKey#118 | `murmur/release-ui-layout` | Layout pass (UI-09, UI-10) | Ready to merge |
| Kdog128/MixInKey#125 | `murmur/release-ui-a11y` | Accessibility pass (UI-01, 03, 06, 16, 17) | Ready to merge |
| (this branch) | `murmur/release-docs` | `qa/RELEASE_LOG.md`, this file; later the README/CHANGELOG/ROADMAP refresh and `qa/RELEASE_REPORT.md` | Not opened yet |

Merged: Kdog128/MixInKey#50. Closed: Kdog128/MixInKey#90 (superseded by #68), Kdog128/MixInKey#96 (superseded by #93).

## Migrations the owner applies, in order (all open PRs, 01:25 UTC)

Already applied in production: `010000` … `060000` (owner's list), and `070000_mashup_ideas` (production's `/api/mashup-ideas` answers 200). Apply each group **before** merging its PR, in version order:

| # | File | PR |
| --- | --- | --- |
| 1 | `20261209040000_review_share.sql` | Kdog128/MixInKey#31 |
| 2 | `20261209045000_festival_lookups.sql` | #31 |
| 3 | `20261209046000_accounts_claim.sql` | #31 |
| 4 | `20261209047000_share_scope_set_owner.sql` | #31 |
| 5 | `20261209080000_accounts_claim_all_tables.sql` | #31 |
| 6 | `20261209090000_backup_restore_replace.sql` | #31 |
| 7 | `20261209100000_taste_learned_patch.sql` | #31 |
| 8 | `20261210000000_dig_renumber.sql` | Kdog128/MixInKey#91 (review agent; applies twice cleanly, its assertions pass) |
| 9 | `20261210010000_recs_golden.sql` | Kdog128/MixInKey#66, which #97 → #101 → #106 → #111 build on (merge in that order) |

- Kdog128/MixInKey#100 adds no file; it only makes existing files re-runnable.
- Kdog128/MixInKey#61 (`20261209080000_accounts_claim_phases_10_18.sql`) should be closed: its base is a stranded branch, its version collides with #31's, and #31's file already covers the same tables (commented there).

## Known conflicts between open PRs

- #104 and #93 both edit `components/app-sidebar.tsx` / `app-mobile-nav.tsx`; they merge cleanly apart from `CHANGELOG.md`.
- #100 and #31: clean textually. After both land, `pnpm test:db` fails on #31's 5 unguarded policies until #31 applies the patch I posted.
- Deferred until #31 lands: untrack `tsconfig.tsbuildinfo` (it churns on every `tsc`), and add `.claude/**` to `vitest.config.mts`'s `exclude`. Both conflict with #31 today.

## Stale branches (all commits in `main`, no open PR; the owner can delete them)

`murmur/compat-dashboard`, `murmur/phase-0-baseline`, `murmur/phase-10-midi`, `murmur/phase-14-gig-feed`, `murmur/phase-16-mashups`, `murmur/phase-17-studio`, `murmur/phase-18-rmx`, `murmur/phase-18-rmx-build`, `murmur/phase-2-dig`, `murmur/phase-3-plan`, `murmur/phase-4-prep`, `murmur/phase-5-perform`, `murmur/recs-1-whats-next-fix`, `murmur/recs-2-spotify-playlists`, `murmur/recs-2b-sets-and-beatport`, `murmur/release-ai-picks-mcp`, `murmur/w/mixinkey/github/291210863/center-object`, `murmur/w/mixinkey/github/291210863/push-past-vercel-issues`.

Also safe: `murmur/phase-11-key-shift` and `murmur/phase-13-venues`. Each has 1 commit not in `main`'s history, but merging either changes nothing. Not stale yet:
- `murmur/phase-1-foundations`, `phase-6-review`, `phase-7-integrations`: carried by #31.
- `recs-2a-quality`: 7 lines of recs log only.
- `recs-3-agent-and-mcp`: Part 4, carried by Kdog128/MixInKey#65.
- `macroscope-test` / `pre-scope` (PR #1) are fully in `main`.
- `v0/yassinikeyan-2479-1d307ae8` (June, 7 commits, not murmur) is left alone.

## How to run things

- `pnpm install`. Mock-mode app: `pnpm build && MOCK_APIS=1 pnpm start -p <port>` (or `pnpm dev:mock`). `pnpm test`, `pnpm lint`, `npx tsc --noEmit`.
- e2e against a build: `E2E_SERVER=start E2E_PORT=<port> pnpm test:e2e`, or single files with `node --test --test-global-setup=qa/e2e/server.mjs qa/e2e/<file>`.
- `pnpm test:db` needs PostgreSQL 15 (`sudo apt-get install -y postgresql-15`).
- The VM has 7 GB of RAM: run one `next build` at a time (`flock /home/murmur/build.lock …`).
- Playwright: use a scratch dir outside the repo (`/home/murmur/pw`). Before desktop screenshots, `page.mouse.move(900, 450)`: the sidebar rail expands on hover, and Playwright's mouse starts over it.
- Recs pair in mock mode: `/?a=mock-witch-doctor-mixed&b=mock-dont-believe-it` needs `/api/tracks/metadata` and `/api/spotify/features` stubbed in the browser (the recs fixtures aren't in `lib/mock`'s catalog).

## Exact next action

Everything of mine is at a merge gate (02:10 UTC). Nothing has merged since #68 (00:42).
1. When the owner merges:
   - merge `main` into my still-open PRs if they conflict (expect `CHANGELOG.md` only; keep both entries);
   - after #31 lands: do the deferred hygiene (untrack `tsconfig.tsbuildinfo`, add `.claude/**` to `vitest.config.mts`'s `exclude`) and fold #31's features into the README.
2. **Part 7**, once #31, #93 and the release PRs are on `main`:
   - `pnpm build && E2E_SERVER=start pnpm test:e2e` on `main` (expect green once #31 and #93 land; `qa/e2e/prep.test.mjs`'s tap-tempo test is timing-flaky under CPU load, so re-run it alone if it fails);
   - the read-only production crawl (`/home/murmur/pw/crawl/` on this VM, or re-create it: every route at 1440×900 and 390×844, console errors, failed requests, overflow, links; no writes);
   - fill in `qa/RELEASE_REPORT.md`'s Part 7 section.
3. UI: after the owner's #109 lands, update `docs/DESIGN_SYSTEM.md` §2.5 to its direction (on #105), then do PR A (type & spacing, UI-02, UI-15) and B2 (components, UI-05, 11, 13, 14).
4. Keep `qa/RELEASE_LOG.md` and this file current.

**Preview:** an integration build of `main` + #104 + #118 + #125 (local branch `release-preview` in `/home/murmur/workspace/wt-main`, not pushed) runs in mock mode on port 3500, behind Murmur's sign-in (Murmur port URL). It only lives while this VM is up.
