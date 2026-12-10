# Code review handoff

How to pick up the Dec 8–9 correctness review if this agent stops. Log: `qa/REVIEW_LOG.md`. Triage: `qa/CODE_REVIEW.md`. Report: `qa/CODE_REVIEW_REPORT.md`.

## State

- Base: `review/base` = `7b8a93d`. Reviewed `main`: `525930c`.
- Review PRs (draft, review-only, never merged): Kdog128/MixInKey#36, #38–#49, #51–#59. One per area part; the part → files mapping is in the log's scope entry. **Closed** at 01:05Z; their branches `review/*` and `review/base` are left in place, since the triage links point at their comments.
- Macroscope reviews each PR automatically. Don't comment `@macroscope-app review this PR` on a PR it has already reviewed: that bills again.
- Triage: `qa/CODE_REVIEW.md` (251 rows, generated from `/home/murmur/review-tools/triage-*.jsonl` by `gen_review.py`). Report: `qa/CODE_REVIEW_REPORT.md`. Both are in the report PR Kdog128/MixInKey#99.
- Fix PRs into `main` (branches `murmur/review-fix-*`): Kdog128/MixInKey#62, #63, #70–#89, #91, #92, #94, #95, #107, #110, #113, #114, #117, #119, #121–#124, #126, #128–#132, #134–#152 (61). "Ready to merge" is posted once the latest Macroscope review is clean. #88 is stacked on #73: merge #73 first. #62 and Kdog128/MixInKey#64 are the same fix: merge one.
- Sent elsewhere: account/OAuth + `plan-3-3` → Kdog128/MixInKey#31; `api-5`, `api-8` → Kdog128/MixInKey#93; `venues-2` fixed in Kdog128/MixInKey#103; `venues-3` → Kdog128/MixInKey#125; `lib/recs` ranking → Kdog128/MixInKey#65.
- Migrations for the owner (never apply them yourself): **urgent:** `20261210040000_data_api_grants.sql` (Kdog128/MixInKey#145; without it, Dec 9 tables return 42501 on a project past Supabase's Oct 30, 2026 grant change) and `20261210050000_research_runs_outlive_gig.sql` (Kdog128/MixInKey#147; without it, deleting a gig refunds Dig spend). Also `20261210000000_dig_renumber.sql` (Kdog128/MixInKey#91) and `20261210030000_perform_sessions_setlist_owner.sql` (Kdog128/MixInKey#144). #63 and #71 rely on the existing `20261209030000_recs_research.sql` being applied (fail safe without it).

## Rules for this work

- No force-pushes, no merges, never push to `main`. Fix PRs go into `main` from `murmur/review-fix-<topic>`, each with a test that would have caught the bug, then "ready to merge" for the owner.
- Migrations go in a file and are listed for the owner to apply. Never apply one.
- Don't touch `murmur/release-*` branches (release agent). Findings in code it is changing go on its PR as comments.
- `lib/recs` ranking belongs to the recs agent: findings there go on its PR as comments, unless they are security or cost issues.

## Next action

26 fix PRs were merged on Dec 10, 22:52–22:58 UTC (#62, #63, #70–#89, #91, #92, #94, #95), and their production deploys are green. #91's `dig_renumber` migration is now on `main` and needs applying. The other 35 fix PRs are open, mergeable and marked ready to merge; #128, #142 and #149 had `main` merged in for README-table conflicts. Nothing is waiting on this agent. If the owner merges and new CI or review comments arrive on a fix PR, fix them on its branch (new commit, never force-push) and re-post "ready to merge" once Macroscope is clean (`/home/murmur/review-tools/ready.py <n>` refuses unless the check passed).

Backlog, by priority:
1. The account/OAuth findings on Kdog128/MixInKey#31 (`pr31-*`) must be fixed before that rescue merges.
2. `plan-3-3` (unmatched Rekordbox rows lost on Save) needs a `setlist_tracks` migration; it's on #31.
3. The open follow-up (`perform-5-4-f1`) and the 5 open Mediums in `qa/CODE_REVIEW.md`; the races among them need unique or partial indexes (migrations).
4. Tests and mock fixtures were never sent to Macroscope (about 20k lines); review them if wanted (about $25 more at $0.05/KB).
