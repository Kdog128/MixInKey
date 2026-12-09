# Build log — Dig → Plan → Prep → Play → Review

Timestamped (UTC) record of how this run was worked: step starts/finishes, blockers, plan changes and judgment calls.

## Phase 0 — Baseline audit and Krate teardown

- 2026-12-08T23:46Z [phase-0] Started. Read README, app/, lib/, components/ (data layer + design tokens in detail).
- 2026-12-08T23:46Z [phase-0] Baseline checks on `main` (7b8a93d): `pnpm install` OK; `pnpm build` OK (Turbopack, but `ignoreBuildErrors: true` skips type-checking); `npx tsc --noEmit` → 11 errors (compatibility-card.tsx ×3, audio-analysis.ts ×1, deezer.ts ×2, tracks-cache.ts ×5); `pnpm lint` → fails, `eslint: not found` (no ESLint dependency or config).
- 2026-12-08T23:46Z [phase-0] Judgment call — PR stacking: phase N branches from phase N-1 and the PR's base is the previous phase branch, so each diff is reviewable on its own. Merge order 0 → 9.
- 2026-12-08T23:46Z [phase-0] Judgment call — mock mode design: a server-side fetch interceptor (installed from `instrumentation.ts` when `MOCK_APIS=1`) returns fixtures shaped like each real provider API, so the real parsing code runs; plus an in-memory supabase-js–compatible DB in mock mode so per-visitor features work with no keys and production is never touched.
- 2026-12-08T23:46Z [phase-0] Judgment call — the Krate bundle is studied from outside the repo and not committed (no minified code in the repo); the spec and screenshots are committed instead.
- 2026-12-08T23:46Z [phase-0] Judgment call — screenshots and videos are committed under `qa/` because the brief asks for it explicitly; disclosed as a waiver in each PR.
- 2026-12-08T23:50Z [phase-0] Phase 0 agent started on `murmur/phase-0-baseline`. Read BRIEF.md, CONVENTIONS.md and every provider module, route and Supabase call site. Re-ran `npx tsc --noEmit` (11 errors, unchanged) and `pnpm lint` (`eslint: not found`).
- 2026-12-08T23:50Z [phase-0] Finding — AcousticBrainz is still called: `lib/musicbrainz.ts` → `fetchAcousticBrainzAnalysis(mbid)` for every MusicBrainz hit. Mock mode answers it with 404 (the service is shut down) so the real "MusicBrainz found a recording but no BPM/key" path runs; removal is Phase 8.
- 2026-12-08T23:50Z [phase-0] Finding — the bridge section on `main` is the cache-based path finder (`/api/recommendations/bridge`); there is no per-card dice re-roll or lock on bridge cards any more (the dice lives on What's Next only). Recorded in BASELINE; screenshots show what exists.
- 2026-12-08T23:50Z [phase-0] Judgment call — test runner: adding Vitest now (`pnpm test`) for the mock-DB unit tests instead of a throwaway `node --test` harness, so Phase 1 extends it rather than replacing it.
- 2026-12-09T00:07Z [phase-0] Session crashed once (~23:59Z); partial work recovered and committed (bd02e4e + scripts/vitest config). Owner notified that the Supabase project is restored; the live site's Supabase-backed routes respond again (artwork wall returns tracks_cache artwork; a fresh visitor's history is empty). Decision: add a small live-production baseline capture with a fresh client_id (no customer data in view, read-mostly) alongside the mock-mode baseline, to check mock fidelity. No production schema or data changes.
