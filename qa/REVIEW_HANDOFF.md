# Code review handoff

How to pick up the Dec 8–9 correctness review if this agent stops. Log: `qa/REVIEW_LOG.md`. Triage: `qa/CODE_REVIEW.md`. Report: `qa/CODE_REVIEW_REPORT.md`.

## State

- Base: `review/base` = `7b8a93d`. Reviewed `main`: `525930c`.
- Review PRs (draft, review-only, never merge): Kdog128/MixInKey#36, #38–#49, #51–#59. One per area part; the part → files mapping is in the log's scope entry. Triage is done; they're closed at the end of the run.
- Macroscope reviews each PR automatically. Don't comment `@macroscope-app review this PR` on a PR it has already reviewed: that bills again.
- Triage: `qa/CODE_REVIEW.md` (248 rows, generated). Report: `qa/CODE_REVIEW_REPORT.md`.
- Fix PRs into `main` (branches `murmur/review-fix-*`): Kdog128/MixInKey#62, #63, #70–#89, #91, #92, #94, #95. "Ready to merge" is posted once the latest Macroscope review is clean. #88 is stacked on #73: merge #73 first. #62 and Kdog128/MixInKey#64 are the same fix: merge one.
- Sent elsewhere: account/OAuth + `plan-3-3` → Kdog128/MixInKey#31; `lib/recs` ranking → Kdog128/MixInKey#65.
- Migrations for the owner (never apply them yourself): `20261210000000_dig_renumber.sql` (Kdog128/MixInKey#91). #63 and #71 rely on the existing `20261209030000_recs_research.sql` being applied (fail safe without it).

## Rules for this work

- No force-pushes, no merges, never push to `main`. Fix PRs go into `main` from `murmur/review-fix-<topic>`, each with a test that would have caught the bug, then "ready to merge" for the owner.
- Migrations go in a file and are listed for the owner to apply. Never apply one.
- Don't touch `murmur/release-*` branches (release agent). Findings in code it is changing go on its PR as comments.
- `lib/recs` ranking belongs to the recs agent: findings there go on its PR as comments, unless they are security or cost issues.

## Next action

1. For fix PRs still in a Macroscope round (#75, #79, #80, #83, #85, #88, #91, #92, #94, #95): when the latest review is clean, post "ready to merge" (`/home/murmur/review-tools/ready.py <n>` does it and refuses unless the check passed). If it only finds narrower edge cases than `main`'s behaviour, reply on the comment and post ready anyway, saying so.
2. Re-run the spend total over all review and fix PRs (`spend.py <prs…>`) and update the report's Spend section.
3. The deferred rows in `qa/CODE_REVIEW.md` (32 Medium, 137 Low) are the backlog; the report's top-5 risks are the ones to schedule.
