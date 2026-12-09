/**
 * Global setup for `pnpm test:e2e` (`node --test --test-global-setup`).
 *
 * Unless BASE_URL is already set (a server you started yourself), it starts
 * the app in mock mode on 127.0.0.1:E2E_PORT (default 3300) — `next dev` by
 * default, or `next start` on an existing `pnpm build` with
 * `E2E_SERVER=start` — with MOCK_NOW pinned to the QA clock and provider
 * latency off (`MOCK_LATENCY=0`, overridable) and the route rate limits ×20
 * (`RATE_LIMIT_SCALE`, mock mode only). It waits until the server
 * answers, compiles every route the tests visit once, and exports BASE_URL to
 * the test files. Teardown stops the whole server process group.
 *
 * Server output: `.next/e2e-server.log`.
 */
import { spawn } from "node:child_process";
import { mkdirSync, openSync } from "node:fs";
import { resolve } from "node:path";
import { CLOCK, REPO_ROOT } from "../harness.mjs";

/** Pages and API routes the e2e tests hit, compiled up front so the first test isn't racing `next dev`. */
const WARM = ["/", "/setlist", "/favorites", "/recommendations", "/history", "/gigs", "/gigs/new", "/taste", "/prep", "/perform", "/perform/crowd?link=warm", "/crowd/warm-up-token-0000000000", "/api/perform/crowd/warm-up-token-0000000000", "/request/warm-up-token-0000000000", "/party/warm-up-token-0000000000", "/api/guest/warm-up-token-0000000000", "/api/gigs", "/api/setlists", "/api/dig/status", "/api/taste", "/review", "/gigs/00000000-0000-4000-8000-000000000000/review", "/api/review", "/settings", "/api/backup/token", "/t/warm-up-token-0000000000", "/s/warm-up-token-0000000000", "/api/share/warm-up-token-0000000000", "/review/graveyard", "/api/graveyard", "/api/graveyard/archive", "/api/me/spotify", "/api/spotify/recently-played", "/api/mock/spotify/authorize", "/api/me/spotify/seeds"];

let server;

async function waitForServer(url, child, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error(`e2e server exited (${child.exitCode}); see .next/e2e-server.log`);
    const ok = await fetch(url, { signal: AbortSignal.timeout(5000) }).then((res) => res.ok, () => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`e2e server at ${url} not ready after ${timeoutMs / 1000}s; see .next/e2e-server.log`);
}

export async function globalSetup() {
  if (process.env.BASE_URL) return;
  const port = process.env.E2E_PORT ?? "3300";
  const baseURL = `http://127.0.0.1:${port}`;
  const mode = process.env.E2E_SERVER === "start" ? "start" : "dev";
  mkdirSync(resolve(REPO_ROOT, ".next"), { recursive: true });
  const log = openSync(resolve(REPO_ROOT, ".next/e2e-server.log"), "w");

  server = spawn(resolve(REPO_ROOT, "node_modules/.bin/next"), [mode, "-p", port, "-H", "127.0.0.1"], {
    cwd: REPO_ROOT,
    detached: true,
    stdio: ["ignore", log, log],
    env: {
      ...process.env,
      MOCK_APIS: "1",
      MOCK_NOW: CLOCK,
      MOCK_LATENCY: process.env.MOCK_LATENCY ?? "0",
      // Every test runs from one IP; the route limits (lib/rate-limit.ts) scale up in mock mode only.
      RATE_LIMIT_SCALE: process.env.RATE_LIMIT_SCALE ?? "20",
      MOCK_DB_FILE: "",
      // Every e2e request comes from 127.0.0.1: scale the route rate limits (mock mode only, lib/rate-limit.ts).
      RATE_LIMIT_SCALE: process.env.RATE_LIMIT_SCALE ?? "20",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });

  await waitForServer(baseURL, server);
  for (const path of WARM) await fetch(`${baseURL}${path}`).catch(() => undefined);
  process.env.BASE_URL = baseURL;
}

export async function globalTeardown() {
  if (!server || server.exitCode != null) return;
  const exited = new Promise((r) => server.once("exit", r));
  process.kill(-server.pid, "SIGTERM");
  const timer = setTimeout(() => process.kill(-server.pid, "SIGKILL"), 10_000);
  await exited;
  clearTimeout(timer);
}
