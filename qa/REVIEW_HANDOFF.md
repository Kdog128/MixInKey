# Code review handoff

How to pick up the Dec 8–9 correctness review if this agent stops. Log: `qa/REVIEW_LOG.md`. Triage: `qa/CODE_REVIEW.md`. Report: `qa/CODE_REVIEW_REPORT.md`.

## State

- Base: `review/base` = `7b8a93d`. Reviewed `main`: `525930c`.
- Review PRs (draft, review-only, never merge; close when triage is done): Kdog128/MixInKey#36, #38–#49, #51–#59. One per area part; the part → files mapping is in the log's scope entry.
- Macroscope reviews each PR automatically. Don't comment `@macroscope-app review this PR` on a PR it has already reviewed: that bills again.

## Rules for this work

- No force-pushes, no merges, never push to `main`. Fix PRs go into `main` from `murmur/review-fix-<topic>`, each with a test that would have caught the bug, then "ready to merge" for the owner.
- Migrations go in a file and are listed for the owner to apply. Never apply one.
- Don't touch `murmur/release-*` branches (release agent). Findings in code it is changing go on its PR as comments.
- `lib/recs` ranking belongs to the recs agent: findings there go on its PR as comments, unless they are security or cost issues.

## Next action

Collect Macroscope's findings from every review PR into `qa/CODE_REVIEW.md` and triage them.
