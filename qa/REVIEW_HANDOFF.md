# Code review handoff

How to pick up the Dec 8–9 correctness review if this agent stops. Log: `qa/REVIEW_LOG.md`. Triage: `qa/CODE_REVIEW.md`. Report: `qa/CODE_REVIEW_REPORT.md`.

## State

- Base: `review/base` = `7b8a93d`. Reviewed `main`: `525930c`.
- Review PRs (draft, review-only, never merged): Kdog128/MixInKey#36, #38–#49, #51–#59. One per area part; the part → files mapping is in the log's scope entry. **Closed** at 01:05Z; their branches `review/*` and `review/base` are left in place, since the triage links point at their comments.
- Macroscope reviews each PR automatically. Don't comment `@macroscope-app review this PR` on a PR it has already reviewed: that bills again.
- Triage: `qa/CODE_REVIEW.md` (251 rows, generated from `/home/murmur/review-tools/triage-*.jsonl` by `gen_review.py`). Report: `qa/CODE_REVIEW_REPORT.md`. Both are in the report PR Kdog128/MixInKey#99.
- Fix PRs into `main` (branches `murmur/review-fix-*`): Kdog128/MixInKey#62, #63, #70–#89, #91, #92, #94, #95, #107, #110, #113, #114, #117, #119, #121–#124, #126, #128–#132, #134–#152 (61). "Ready to merge" is posted once the latest Macroscope review is clean. #88 is stacked on #73: merge #73 first. #62 and Kdog128/MixInKey#64 are the same fix: merge one.
- Sent elsewhere: account/OAuth + `plan-3-3` → Kdog128/MixInKey#31; `api-5`, `api-8` → Kdog128/MixInKey#93; `venues-2` fixed in Kdog128/MixInKey#103; `venues-3` → Kdog128/MixInKey#125; `lib/recs` ranking → Kdog128/MixInKey#65.
- Migrations for the owner (never apply them yourself): `20261210040000_data_api_grants.sql` (Kdog128/MixInKey#145; production still grants new tables by default, since `/api/mashup-ideas` answers 200, but it also revokes visitor writes on `research_runs`) and `20261210050000_research_runs_outlive_gig.sql` (Kdog128/MixInKey#147; without it, deleting a gig refunds Dig spend). Also `20261210000000_dig_renumber.sql` (Kdog128/MixInKey#91) and `20261210030000_perform_sessions_setlist_owner.sql` (Kdog128/MixInKey#144). #63 and #71 rely on the existing `20261209030000_recs_research.sql` being applied (fail safe without it).

## Rules for this work

- No force-pushes, no merges, never push to `main`. Fix PRs go into `main` from `murmur/review-fix-<topic>`, each with a test that would have caught the bug, then "ready to merge" for the owner.
- Migrations go in a file and are listed for the owner to apply. Never apply one.
- Don't touch `murmur/release-*` branches (release agent). Findings in code it is changing go on its PR as comments.
- `lib/recs` ranking belongs to the recs agent: findings there go on its PR as comments, unless they are security or cost issues.

## Next action

All 61 fix PRs and the report PR are merged (Dec 10, 22:52 UTC – Dec 11, 00:10 UTC), and the last production deploy, `e55fb75`, which includes every fix, is green. Nothing is waiting on this agent. The owner still has to apply four migrations, in order: `20261210000000_dig_renumber`, `20261210030000_perform_sessions_setlist_owner`, `20261210040000_data_api_grants` (apply soon: it also revokes visitor writes on `research_runs`) and `20261210050000_research_runs_outlive_gig`. The release agent's Kdog128/MixInKey#155 fixes the duplicate `030000` version (`tracks_cache_quality` moves to `060000`), so don't rename #144's file. If new review comments or CI failures arrive on merged code, fix them in a new `murmur/review-fix-*` PR into `main`.

Backlog, by priority:
1. The account/OAuth findings on Kdog128/MixInKey#31 (`pr31-*`) must be fixed before that rescue merges.
2. `plan-3-3` (unmatched Rekordbox rows lost on Save) needs a `setlist_tracks` migration; it's on #31.
3. The open follow-up (`perform-5-4-f1`) and the 5 open Mediums in `qa/CODE_REVIEW.md`; the races among them need unique or partial indexes (migrations).
4. Tests and mock fixtures were never sent to Macroscope (about 20k lines); review them if wanted (about $25 more at $0.05/KB).
