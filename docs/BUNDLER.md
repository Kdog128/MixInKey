# Turbopack vs webpack (Phase 8)

**Recommendation: keep Turbopack** (Next 16's default for `next dev` and `next build`). It is faster on every measure below — 3.5× on a clean build, 4.5× on a warm dev start, about 10× on HMR — and it survived every cache-abuse scenario we could think of. The "corrupted-cache panics" reproduce exactly in one way: **`node_modules` changes under a running Turbopack dev server** (`pnpm install` / `pnpm add` while `next dev` is up). That crashes the dev server with `FATAL … Next.js package not found`. A restart fixes it, and the cache is not damaged. Nothing was switched: `package.json` scripts and `next.config.mjs` are unchanged.

Measured 2026-12-09 on `phase-8a-bundler` (Phase 8a, from `murmur/phase-7-integrations` at 6dce5d6) with [`qa/bench/bundler.mjs`](../qa/bench/bundler.mjs).

## Setup

| | |
| --- | --- |
| Machine | Murmur VM, AMD EPYC 9655P, 18 vCPUs, 7.9 GB RAM, no swap; Node 24.23.0, pnpm 10.34.9 |
| Next | 16.2.6 (Turbopack `ee6e79b1`; webpack is Next's bundled copy), React 19, Tailwind 4.2 through `@tailwindcss/postcss` |
| Config | `turbopack.root` set; `typescript.ignoreBuildErrors: true`, so neither build type-checks; no `experimental` flags |
| Defaults (from `node_modules/next/dist/server/config-shared.js`) | `experimental.turbopackFileSystemCacheForDev: true` (persistent dev cache in `.next/dev/cache/turbopack`), `turbopackFileSystemCacheForBuild: false`, `lockDistDir: true`. Dev uses its own dist dir, `.next/dev`, for both bundlers |
| Mode | Every server ran in mock mode (`MOCK_APIS=1`, `MOCK_LATENCY=0`) on 127.0.0.1, so no network was involved |

**Load caveat.** Two other agents shared the VM (Vitest, e2e, builds). Each measurement interleaves the bundlers (A B, then B A, …) so load hits both equally. The 1-minute load average was recorded next to every number. All the numbers in the table were taken at load 0–5.3 on 18 vCPUs. Runs taken at load 9–84 are reported separately, not mixed in.

## Method

- **Build:** `next build [--webpack]`. *Clean* means `.next` was deleted first. *Cache kept* means only `.next/cache` survives, which is what Vercel restores between deploys. Wall time is process start to exit.
- **Dev start:** `next dev [--webpack]`. *Cold* means no `.next/dev`. *Warm* reuses the previous run's `.next/dev` after letting the dev cache persist (both bundlers write it a few seconds after going idle, not on exit). Measured: spawn → `Ready`, then spawn → first `GET /` 200, then the first `GET /gigs`.
- **HMR:** a Playwright page on `/`, 3 s after load. The script edits the `<h1>` text in `app/page.tsx` and times how long until the server logs a compile and until the page shows the new text. 3 edits per session, 3 sessions per bundler.
- **Both builds run:** each build was served with `next start` (mock mode, the e2e server's settings). Checked `/`, `/gigs`, `/setlist`, `/perform`, `/festival`, `/api/gigs`, `/api/setlists`, `/api/dig/status`, then ran `qa/e2e/navigation`, `gigs` and `plan` against it.
- **Stress:** see the matrix below. "Clean" means every page load returned 200, during the scenario and afterwards, every build exited 0, no server printed panic text, no new `/tmp/next-panic-*.log` appeared, and no `.next/dev/types/*.ts` had syntax errors (the stale-`validator.ts` TS1128 seen in Phase 7a). Two expected failures don't count: the refused second build and the page loads while `next` is missing. `report` applies that definition. On the recorded runs it also flags the seed run of the foreign-cache scenario, the 60 s stall described below.

## Numbers

Median (range, n). Load 0–5.3.

| Measure | Turbopack | webpack |
| --- | --- | --- |
| `next build`, clean `.next` | **6.4 s** (6.2–6.4 s, n=3) | 22.3 s (22.2–22.6 s, n=3) |
| `next build`, `.next/cache` kept | **6.5 s** (6.5–7.3 s, n=3) | 14.5 s (13.9–14.6 s, n=3) |
| `.next` after a clean build | **83.5 MB** | 686.4 MB (616 MB of it `.next/cache/webpack`) |
| `.next/static` (what ships) | 31.9 MB | 31.3 MB |
| dev cold: spawn → `Ready` | 230 ms (227–230 ms) | 224 ms (217–233 ms) |
| dev cold: spawn → first `/` 200 | **2.9 s** (2.8–2.9 s) | 5.3 s (5.1–5.4 s) |
| dev cold: first `/gigs` | 415 ms (402–419 ms) | 495 ms (493–576 ms) |
| dev cold: first `/setlist` (heaviest page; n=1, load 26–28) | 3.1 s | 6.1 s |
| dev warm: spawn → first `/` 200 | **787 ms** (777–953 ms) | 3.5 s (3.5–4.5 s) |
| dev warm: first `/gigs` | **67 ms** (62–71 ms) | 1.7 s (1.7–2.1 s) |
| dev warm, Turbopack dev cache **off**: spawn → first `/` 200 | 2.9 s (2.9–2.9 s) | — |
| HMR: edit → server logs it | 99 ms (94–148 ms, n=9) | — (webpack logs nothing on HMR) |
| HMR: edit → browser shows it | **82 ms** (77–180 ms, n=9) | 780 ms (185–787 ms, n=9) |
| `next start` on the build: 8 pages/APIs | 8/8 × 200 | 8/8 × 200 |
| e2e `navigation` + `gigs` + `plan` on the build | 16/16 pass | 16/16 pass |

`Ready` is the same for both (about 0.23 s): it is printed before anything compiles. The difference is in the first request.

Under heavy load (other agents' e2e runs, load 9–84), HMR edit → browser took Turbopack 76 ms–48 s (one 48 s outlier at load 78) and webpack 0.8–3.2 s, with 2 of 6 webpack edits never shown within 60 s. Without the 3 s settle after page load (edit as soon as the heading is visible), 4 of 9 webpack edits never showed within 60 s and 2 more took 59 s; Turbopack showed all 9 in ≤ 0.8 s.

## Panic reproduction matrix

| Scenario | Turbopack | webpack |
| --- | --- | --- |
| `next dev` restarted with an edit in between (SIGTERM / SIGINT alternating) | 28/28 clean, 1 stall (below) | 10/10 clean |
| SIGKILL mid-compile (0 of 3 requests done), mid-start, and across the cache-persist window (100 ms – 8 s after the requests), then restart and load 4 pages | 24/24 clean | 12/12 clean |
| Two `next build`s in one `.next` | 2nd refused: `⨯ Another next build process is already running.`; 1st build serves 5/5 | same |
| Two `next dev`s in one `.next/dev` | 2nd refused: `⨯ Another next dev server is already running.` | same |
| `next build` while `next dev` runs (build clears `.next` except `cache`, `dev`, `lock`) | build exits 0; dev keeps serving (3/3 pages 200 after an edit) | same |
| `.next/dev` left by another branch (`origin/murmur/phase-3-plan`; `.next/dev` of 233 MB Turbopack / 117 MB webpack), then dev and build on ours | clean; `/festival`, which only exists here, renders | clean |
| `git switch` to Phase 3 and back under a running dev server (3 round trips, 486 files each way), then restart | clean | clean |
| `node_modules/next` unlinked for 6 s under a running dev server, then relinked (what `pnpm install`/`pnpm add` does) | **panic**: dev server exits, restart clean | survives (requests 200 throughout) |
| Concurrent page requests during an HMR recompile | 0 errors in every log | 7 × HTTP 500 `Manifest file is empty` / `SyntaxError: Unexpected end of JSON input` (artwork route, one session at load 30–46); 0 at low load |

The panic, verbatim (`/tmp/next-panic-4081e9cc37bf0b79bd6b73fe74bfc249.log`, 17:01Z):

```
Next.js package not found

Debug info:
- Execution of subscribe_issues_and_diags_operation failed
- Execution of endpoint_server_changed_operation failed
- Execution of pick_endpoint failed
- Execution of entrypoints_without_collectibles_operation failed
- Execution of Project::entrypoints_with_app_route_filter failed
- Execution of AppProject::routes_with_filter failed
- Execution of directory_tree_to_entrypoints_internal failed
- Execution of directory_tree_to_loader_tree failed
- Next.js package not found
```

The dev server printed `FATAL: An unexpected Turbopack error occurred…`, then `Error: Turbopack build failed … We couldn't find the Next.js package (next/package.json)`, and exited. This is the same panic as the two on record:

- `qa/LOG.md` 2026-12-09T01:27Z [phase-17]: after `pnpm add` rewrote `node_modules` under the running dev server.
- `/tmp/next-panic-21c78e3d97d6af1a5d25acf3ed9cb1de.log` (14:20Z, the Phase 7 start). It has the same root error, `Next.js package not found`, reached through `PagesProject::routes`.

No other panic text appeared in any run, and no `.next/dev/types` file was ever truncated.

**Two Turbopack compile stalls, neither reproduced:**

1. **Restart cycle 9 of the first run, load 44–84.** The server pegged a core (PostCSS worker busy). `○ Compiling /setlist …` only started 8 min 46 s after the request.
   - A fresh server on a copy of that same `.next/dev` served all 5 pages in ≤ 1.2 s, so the cache was not corrupt.
   - 20 more restarts (10 at load ≤ 5, with the server logs inside the tree as in the first run) were clean.
2. **First `/setlist` on the Phase 3 code right after a 486-file `git switch`** took over 60 s. The retry compiled it in 1.0 s.

Related, measured: in Turbopack dev, **any file written under the project root reruns PostCSS/Tailwind**, even a gitignored one. The PostCSS worker went from 74 to 102 CPU ticks for 20 writes to an ignored log under `qa/bench/out/`, and to 225 for 20 writes to a tracked `.md`. Writes outside the repo cost nothing. Tailwind 4 registers the project directory as a dependency. QA scripts that write screenshots or logs into `qa/` while a dev server runs pay that cost on every write. It is harmless at normal load and may have amplified stall 1.

## Findings

1. **Speed:** Turbopack wins everything that compiles.
   - Build: 6.4 s vs 22.3 s clean, 6.5 s vs 14.5 s with the cache kept.
   - First page: 2.9 s vs 5.3 s cold, 0.8 s vs 3.5 s warm.
   - HMR: 82 ms vs 780 ms.
   - `.next`: 84 MB vs 686 MB.

   Its persistent dev cache is what makes warm starts fast: turning it off brings a warm start back to 2.9 s.
2. **Stability:** neither bundler corrupted its cache in 83 cycles: 38 restarts, 36 SIGKILLs, 3 foreign caches and 6 branch-switch round trips.
   - Next 16's dist-dir locks turn concurrent builds or dev servers into a clean refusal.
   - The recurring "panic" is a crash of the running dev server when `next` disappears from `node_modules`. That is an operational hazard (don't reinstall under a running server), not cache corruption.
   - webpack has its own failure: transient 500s from half-written manifests while it recompiles under load.
3. **Both produce working builds** (8/8 routes, e2e 16/16 each), so `--webpack` is a usable fallback. It is not a better default.

## Recommendation

**Keep Turbopack for `next dev` and `next build`; don't add `--webpack`.** Switching would make every build about 3.5× slower and every edit about 10× slower, to avoid one crash that a restart fixes. webpack doesn't win on stability either. Keep the Turbopack dev filesystem cache on (the default).

## If it panics (runbook)

| Symptom | Fix |
| --- | --- |
| `FATAL: An unexpected Turbopack error occurred` / `Next.js package not found` | You changed `node_modules` while `next dev` was running. Stop the dev server, let `pnpm install` finish, start it again. Nothing to delete. Stop dev servers before `pnpm add` / `pnpm install` / switching to a branch with different dependencies. |
| `pnpm typecheck` fails with TS1128 or other syntax errors in `.next/dev/types/*.ts` | A dev server was interrupted mid-write: `rm -rf .next/dev/types` (the next `next dev` writes it again). |
| `○ Compiling /page …` for over a minute with a core pegged | Stop and restart the dev server. If it comes back, `rm -rf .next/dev/cache` (Turbopack's persistent cache; the first page then takes about 3 s instead of 0.8 s). Keep logs and screenshots out of the project tree while dev runs, or under `.next/`. |
| `⨯ Another next build process is already running.` / `⨯ Another next dev server is already running.` | Working as intended (Next's lock). Wait for the other process, or stop it by port (`fuser -k <port>/tcp`). A lock left by a killed process is taken over automatically: 36 restarts after SIGKILL never tripped it. |
| Anything else odd in dev | `rm -rf .next/dev` (both bundlers' dev output and caches). Last resort: `rm -rf .next` (a clean build takes about 6 s). |
| A Turbopack bug blocks you | `next dev --webpack` / `next build --webpack` build and run this app (verified above). Expect 3.5× slower builds and about 616 MB in `.next/cache/webpack`. |

Reproduce: `node qa/bench/bundler.mjs build|dev|hmr|serve|stress <scenario>`, then `report` (header of the script). It deletes `.next`, so run it in a spare worktree. `BENCH_OUT=<dir outside the repo>` keeps its logs out of the watched tree.
