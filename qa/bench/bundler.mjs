/**
 * Turbopack vs webpack on this repo — the measurements and stress runs behind
 * `docs/BUNDLER.md`. Plain Node ESM; servers run in mock mode (`MOCK_APIS=1`)
 * on 127.0.0.1, each in its own process group so stopping one stops its
 * workers. Results and server logs go to `qa/bench/out/` (gitignored; or
 * `BENCH_OUT=<dir>`, which keeps the logs out of the watched tree) with the
 * 1-minute load average next to every number; `report` prints medians.
 *
 *   node qa/bench/bundler.mjs build  [--runs=3] [--cache=warm] clean (or .next/cache kept) `next build`, interleaved
 *   node qa/bench/bundler.mjs dev    [--runs=3]             dev cold start (no .next/dev), then warm
 *   node qa/bench/bundler.mjs hmr    [--runs=3] [--edits=3] edit `/`'s heading; time server log + browser
 *   node qa/bench/bundler.mjs stress <scenario> [--cycles=10] [--bundler=turbopack|webpack]
 *        restart     restart `next dev` with an edit between runs
 *        kill        SIGKILL `next dev` mid-compile (or mid-start), restart, load pages
 *        concurrent  two `next build`s, two `next dev`s, and a build under a running dev, one .next
 *        foreign     .next/dev left by another branch (`--from=<git ref>`), then dev + build
 *        switch      `git switch` to another branch and back under a running dev
 *        modules     node_modules/next removed and relinked under a running dev
 *   node qa/bench/bundler.mjs serve [--e2e=a,b]              `next start` on each build: pages + API 200, e2e files
 *   node qa/bench/bundler.mjs report                         medians and ranges of everything recorded
 *
 * Options: `--bundler=` limits to one bundler, `--port=` (default 3410),
 * `--fs-cache=off` turns Turbopack's dev filesystem cache off for the run.
 * Never run it in a checkout someone else is using: it deletes `.next`.
 */
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { loadavg } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const NEXT = join(ROOT, "node_modules/.bin/next");
const OUT = process.env.BENCH_OUT ? resolve(process.env.BENCH_OUT) : join(ROOT, "qa/bench/out");
const DIST = join(ROOT, ".next");
const PAGE = join(ROOT, "app/page.tsx");
const CONFIG = join(ROOT, "next.config.mjs");
const HEADING = /(<h1 className="gradient-flow-text[^>]*>\s*)Compatibility[^<]*(\s*<\/h1>)/;
const PAGES = ["/", "/gigs", "/setlist", "/perform", "/festival"];
const PANIC = /panic|FATAL|unexpected Turbopack error|corrupt|Next\.js package not found|ENOENT|Unexpected end of JSON|SyntaxError/i;

const [command = "report", ...rest] = process.argv.slice(2);
const positional = rest.filter((arg) => !arg.startsWith("--"));
const opts = Object.fromEntries(rest.filter((arg) => arg.startsWith("--")).map((arg) => arg.slice(2).split("=")));
const BUNDLERS = opts.bundler ? [opts.bundler] : ["turbopack", "webpack"];
const PORT = Number(opts.port ?? 3410);
const RUNS = Number(opts.runs ?? 3);

mkdirSync(OUT, { recursive: true });

const load = () => Number(loadavg()[0].toFixed(2));
const bundlerFlag = (bundler) => (bundler === "webpack" ? "--webpack" : "--turbopack");
const sizeMb = (path) => (existsSync(path) ? Number((Number(execFileSync("du", ["-sb", path]).toString().split("\t")[0]) / 2 ** 20).toFixed(1)) : 0);
const panicLogs = () => new Set(readdirSync("/tmp").filter((name) => name.startsWith("next-panic-")));

function record(kind, row) {
  const line = { at: new Date().toISOString(), ...row };
  appendFileSync(join(OUT, `${kind}.jsonl`), `${JSON.stringify(line)}\n`);
  console.log(kind, JSON.stringify(line));
}

/** What a scenario must put back even if it fails or is interrupted (a moved `node_modules/next`, a switched branch); run last first. */
const undo = [];

/** Runs `fn` with `undo` and then `files` restored afterwards: on success, on a crash and on Ctrl-C. */
async function withRestore(files, fn) {
  const saved = files.map((file) => [file, readFileSync(file, "utf8")]);
  const restore = () => {
    while (undo.length) undo.pop()();
    saved.forEach(([file, text]) => writeFileSync(file, text));
  };
  process.once("SIGINT", () => (restore(), process.exit(130)));
  try {
    return await fn();
  } finally {
    restore();
  }
}

function setHeading(text) {
  const source = readFileSync(PAGE, "utf8");
  if (!HEADING.test(source)) throw new Error("app/page.tsx heading not found");
  writeFileSync(PAGE, source.replace(HEADING, `$1${text}$2`));
}

function fsCacheOff() {
  const source = readFileSync(CONFIG, "utf8");
  writeFileSync(CONFIG, source.replace("const nextConfig = {", "const nextConfig = {\n  experimental: { turbopackFileSystemCacheForDev: false },"));
}

/** A Next server in its own process group; output kept in memory and in `logFile`. */
function startNext(mode, bundler, { port = PORT, logFile = join(OUT, `${mode}-${bundler}.log`), env = {} } = {}) {
  const args = [mode, ...(mode === "start" ? [] : [bundlerFlag(bundler)]), ...(mode === "build" ? [] : ["-p", String(port), "-H", "127.0.0.1"])];
  const t0 = performance.now();
  const child = spawn(NEXT, args, {
    cwd: ROOT,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, MOCK_APIS: "1", MOCK_LATENCY: "0", NEXT_TELEMETRY_DISABLED: "1", RATE_LIMIT_SCALE: "100", ...env },
  });
  const out = openSync(logFile, "w");
  const server = { child, t0, text: "", events: [], exited: null, port };
  const onData = (chunk) => {
    const at = performance.now();
    const text = chunk.toString();
    server.text += text;
    server.events.push({ at, text });
    appendFileSync(out, text);
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  server.done = new Promise((resolveDone) => child.on("exit", (code, signal) => resolveDone((server.exited = { code, signal, at: performance.now() }))));
  return server;
}

/** Time (ms since `since`) when the server output first matches `pattern` after `since`, or null. */
async function waitForOutput(server, pattern, { since = server.t0, timeoutMs = 180_000 } = {}) {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const hit = server.events.find((event) => event.at >= since && pattern.test(event.text));
    if (hit) return Math.round(hit.at - since);
    if (server.exited) return null;
    await delay(25);
  }
  return null;
}

async function get(port, path, timeoutMs = 180_000) {
  const t0 = performance.now();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(timeoutMs) });
    await res.arrayBuffer();
    return { path, status: res.status, ms: Math.round(performance.now() - t0) };
  } catch (err) {
    return { path, status: 0, ms: Math.round(performance.now() - t0), error: err.cause?.code ?? err.name };
  }
}

/** SIGTERM to the group (SIGKILL after 15 s); waits until it's gone. */
async function stop(server, signal = "SIGTERM") {
  if (server.exited) return server.exited;
  try {
    process.kill(-server.child.pid, signal);
  } catch {
    // Already gone.
  }
  const forced = delay(15_000).then(() => {
    try {
      process.kill(-server.child.pid, "SIGKILL");
    } catch {
      // Already gone.
    }
  });
  await Promise.race([server.done, forced]);
  await server.done;
  // Workers outlive their parent's exit by a moment; make sure the port is free.
  for (let i = 0; i < 40 && (await get(server.port, "/", 250)).status !== 0; i++) await delay(250);
  return server.exited;
}

/** Waits (≤ 30 s) until `.next/dev/cache` stops growing: both bundlers persist their dev cache when idle, not on exit. */
async function settleCache() {
  const dir = join(DIST, "dev/cache");
  let last = -1;
  for (let i = 0; i < 30; i++) {
    await delay(1000);
    const now = sizeMb(dir);
    if (now === last && i >= 2) return;
    last = now;
  }
}

/** Syntax errors in `.next/dev/types/*.ts` (the truncated-validator symptom), as file names. */
function brokenTypes() {
  const dir = join(DIST, "dev/types");
  if (!existsSync(dir)) return [];
  const ts = createRequire(join(ROOT, "package.json"))("typescript");
  return readdirSync(dir, { recursive: true })
    .map((name) => join(dir, String(name)))
    .filter((file) => file.endsWith(".ts"))
    .filter((file) => ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest).parseDiagnostics.length > 0);
}

/** Panic text in `server`'s output, plus any new `/tmp/next-panic-*.log`. */
function panics(server, before) {
  const lines = server.text.split("\n").filter((line) => PANIC.test(line)).slice(0, 5);
  const files = [...panicLogs()].filter((name) => !before.has(name));
  return { lines, files };
}

// ─── Measurements ───────────────────────────────────────────────────────────

async function build() {
  for (let run = 1; run <= RUNS; run++) {
    for (const bundler of run % 2 ? BUNDLERS : [...BUNDLERS].reverse()) {
      // Warm keeps .next/cache (what Vercel restores between deploys); `next build` clears the rest itself.
      const cache = opts.cache === "warm" ? "warm" : "clean";
      if (cache === "clean") rmSync(DIST, { recursive: true, force: true });
      const loadBefore = load();
      const server = startNext("build", bundler, { logFile: join(OUT, `build-${bundler}.log`) });
      const { code } = await server.done;
      const ms = Math.round(server.exited.at - server.t0);
      record("build", { bundler, cache, run, ms, code, load: loadBefore, loadAfter: load(), distMb: sizeMb(DIST), staticMb: sizeMb(join(DIST, "static")), panic: panics(server, new Set()).lines });
    }
  }
}

async function devStart(bundler, cache, run) {
  const before = panicLogs();
  const loadBefore = load();
  const server = startNext("dev", bundler);
  const ready = await waitForOutput(server, /Ready in/);
  const [, amount, unit] = server.text.match(/Ready in ([\d.]+)(m?s)/) ?? [];
  const reported = amount ? Number(amount) * (unit === "s" ? 1000 : 1) : null;
  const first = await get(PORT, "/");
  const gigs = await get(PORT, "/gigs");
  const again = await get(PORT, "/");
  await settleCache();
  await stop(server);
  record("dev", {
    bundler,
    cache,
    run,
    ready,
    reported: reported && Math.round(reported),
    firstPage: first.status === 200 ? ready + first.ms : null,
    firstMs: first.ms,
    gigsMs: gigs.ms,
    againMs: again.ms,
    statuses: [first.status, gigs.status, again.status],
    load: loadBefore,
    devMb: sizeMb(join(DIST, "dev")),
    fsCache: opts["fs-cache"] !== "off",
    panic: panics(server, before),
  });
}

async function dev() {
  await withRestore([CONFIG], async () => {
    if (opts["fs-cache"] === "off") fsCacheOff();
    for (let run = 1; run <= RUNS; run++) {
      for (const bundler of run % 2 ? BUNDLERS : [...BUNDLERS].reverse()) {
        rmSync(join(DIST, "dev"), { recursive: true, force: true });
        await devStart(bundler, "cold", run);
        await devStart(bundler, "warm", run);
      }
    }
  });
}

async function hmr() {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  await withRestore([PAGE], async () => {
    for (let run = 1; run <= RUNS; run++) {
      for (const bundler of run % 2 ? BUNDLERS : [...BUNDLERS].reverse()) {
        const server = startNext("dev", bundler);
        await waitForOutput(server, /Ready in/);
        const page = await browser.newPage();
        await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "load", timeout: 180_000 });
        await page.locator("h1", { hasText: "Compatibility" }).first().waitFor({ timeout: 120_000 });
        // Let the HMR socket connect and the first paint settle, as for a developer with the page open.
        await delay(3000);
        for (let edit = 1; edit <= Number(opts.edits ?? 3); edit++) {
          const marker = `Compatibility ${bundler} ${run}.${edit}`;
          const loadBefore = load();
          const t0 = performance.now();
          setHeading(marker);
          const [log, browserMs] = await Promise.all([
            waitForOutput(server, /Compiled|compiling|✓/i, { since: t0, timeoutMs: 10_000 }),
            page
              .locator("h1", { hasText: marker })
              .first()
              .waitFor({ timeout: 60_000 })
              .then(() => Math.round(performance.now() - t0), () => null),
          ]);
          record("hmr", { bundler, run, edit, log, browser: browserMs, load: loadBefore });
          await delay(1500);
        }
        await page.close();
        setHeading("Compatibility");
        await stop(server);
      }
    }
  });
  await browser.close();
}

async function serve() {
  for (const bundler of BUNDLERS) {
    rmSync(DIST, { recursive: true, force: true });
    const built = startNext("build", bundler, { logFile: join(OUT, `serve-build-${bundler}.log`) });
    await built.done;
    // The e2e suite's server settings (`qa/e2e/server.mjs`): the QA clock and no persisted mock DB.
    const server = startNext("start", bundler, { logFile: join(OUT, `serve-${bundler}.log`), env: { MOCK_NOW: "2026-12-09T21:30:00-08:00", MOCK_DB_FILE: "" } });
    await waitForOutput(server, /Ready in/);
    const results = [];
    for (const path of [...PAGES, "/api/gigs", "/api/setlists", "/api/dig/status"]) results.push(await get(PORT, path));
    let e2e = null;
    if (opts.e2e) {
      const files = opts.e2e.split(",").map((name) => `qa/e2e/${name}.test.mjs`);
      try {
        const output = execFileSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--test", "--test-concurrency=1", ...files], {
          cwd: ROOT,
          env: { ...process.env, BASE_URL: `http://127.0.0.1:${PORT}` },
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 600_000,
        }).toString();
        e2e = { ok: true, summary: output.split("\n").filter((line) => /^(#|ℹ) (tests|pass|fail) /.test(line)).join(" ") };
      } catch (err) {
        e2e = { ok: false, summary: String(err.stdout ?? err.message).split("\n").filter((line) => /^(#|ℹ) (tests|pass|fail) |not ok|✖/.test(line)).join(" | ") };
      }
    }
    await stop(server);
    record("serve", { bundler, buildCode: built.exited.code, results: results.map((r) => `${r.path} ${r.status}`), allOk: results.every((r) => r.status === 200), e2e });
  }
}

// ─── Stress ─────────────────────────────────────────────────────────────────

/** Statuses of `paths`, one after another; a page that takes over a minute counts as 0 (a hang). */
async function loadPages(port, paths = PAGES) {
  const results = [];
  for (const path of paths) results.push(await get(port, path, 60_000));
  return results.map((r) => r.status);
}

async function restartCycles(bundler, cycles) {
  for (let cycle = 1; cycle <= cycles; cycle++) {
    const before = panicLogs();
    setHeading(`Compatibility restart ${cycle}`);
    const server = startNext("dev", bundler);
    const ready = await waitForOutput(server, /Ready in/);
    const statuses = await loadPages(PORT);
    await stop(server, cycle % 2 ? "SIGTERM" : "SIGINT");
    record("stress", { scenario: "restart", bundler, cycle, ready, statuses, broken: brokenTypes(), ...panics(server, before) });
  }
}

const LAYOUT = join(ROOT, "app/layout.tsx");
/** Kill points after the requests go out: mid-compile (< ~1.5 s), then across the idle window when the dev cache is persisted. */
const KILL_AFTER_MS = [100, 400, 800, 1200, 1600, 2000, 2500, 3000, 4000, 5000, 6000, 8000];

async function killCycles(bundler, cycles) {
  const targets = ["/setlist", "/gigs", "/perform", "/festival", "/studio", "/review", "/prep", "/taste", "/settings", "/history"];
  const layout = readFileSync(LAYOUT, "utf8");
  for (let cycle = 1; cycle <= cycles; cycle++) {
    const before = panicLogs();
    // Edits to the page and the root layout, so every route recompiles and the kill lands on real work.
    setHeading(`Compatibility kill ${cycle}`);
    writeFileSync(LAYOUT, `${layout}\n// bench kill ${cycle}\n`);
    const victim = startNext("dev", bundler, { logFile: join(OUT, `kill-${bundler}.log`) });
    const duringStart = cycle % 4 === 0;
    const wait = duringStart ? 40 * (cycle / 4) : KILL_AFTER_MS[(cycle - 1) % KILL_AFTER_MS.length];
    let finished = 0;
    if (duringStart) {
      await delay(wait);
    } else {
      await waitForOutput(victim, /Ready in/);
      for (const path of ["/", targets[cycle % targets.length], targets[(cycle + 3) % targets.length]]) void get(PORT, path, 60_000).then((r) => r.status && finished++);
      await delay(wait);
    }
    const cacheBefore = sizeMb(join(DIST, "dev/cache"));
    await stop(victim, "SIGKILL");
    const server = startNext("dev", bundler);
    const ready = await waitForOutput(server, /Ready in/);
    const statuses = await loadPages(PORT, ["/", targets[cycle % targets.length], targets[(cycle + 3) % targets.length], "/gigs"]);
    await stop(server);
    record("stress", {
      scenario: "kill",
      bundler,
      cycle,
      killedAt: duringStart ? `spawn+${wait}ms` : `requests+${wait}ms`,
      requestsDoneAtKill: duringStart ? null : finished,
      cacheMbAtKill: cacheBefore,
      ready,
      statuses,
      broken: brokenTypes(),
      ...panics(server, before),
      victimPanic: panics(victim, before).lines,
    });
  }
}

async function concurrent(bundler) {
  const before = panicLogs();
  // Two builds in one .next.
  rmSync(DIST, { recursive: true, force: true });
  const a = startNext("build", bundler, { logFile: join(OUT, `concurrent-a-${bundler}.log`) });
  await delay(1000);
  const b = startNext("build", bundler, { logFile: join(OUT, `concurrent-b-${bundler}.log`) });
  await Promise.all([a.done, b.done]);
  const lock = (s) => s.text.split("\n").find((line) => /lock|another/i.test(line)) ?? null;
  const served = startNext("start", bundler);
  await waitForOutput(served, /Ready in/);
  const statuses = await loadPages(PORT);
  await stop(served);
  record("stress", { scenario: "concurrent-build", bundler, codes: [a.exited.code, b.exited.code], lock: [lock(a), lock(b)], statuses, ...panics(a, before), panicB: panics(b, before).lines });

  // Two dev servers in one .next/dev.
  const devA = startNext("dev", bundler, { logFile: join(OUT, `concurrent-dev-a-${bundler}.log`) });
  await waitForOutput(devA, /Ready in/);
  const devB = startNext("dev", bundler, { port: PORT + 1, logFile: join(OUT, `concurrent-dev-b-${bundler}.log`) });
  await Promise.race([waitForOutput(devB, /Ready in/, { timeoutMs: 60_000 }), devB.done]);
  const devStatuses = await loadPages(PORT, ["/", "/gigs"]);
  await stop(devB);
  // A build while that dev server keeps running (build cleans .next but not .next/dev).
  const underDev = startNext("build", bundler, { logFile: join(OUT, `concurrent-build-under-dev-${bundler}.log`) });
  await underDev.done;
  setHeading("Compatibility after build");
  const afterBuild = await loadPages(PORT, ["/", "/setlist", "/perform"]);
  await stop(devA);
  record("stress", {
    scenario: "concurrent-dev",
    bundler,
    secondDev: { code: devB.exited?.code ?? null, says: devB.text.split("\n").find((line) => /lock|another|already|in use/i.test(line)) ?? null },
    devStatuses,
    buildUnderDev: underDev.exited.code,
    devAfterBuild: afterBuild,
    ...panics(devA, before),
  });
}

function git(...args) {
  return execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
}

/** Refuses to switch branches over real edits; `next-env.d.ts` (rewritten by every build/dev) is reset. Run before the bench's own edits. */
function assertClean(what) {
  git("checkout", "--", "next-env.d.ts");
  if (git("status", "--porcelain", "--untracked-files=no")) throw new Error(`commit or stash first: ${what} switches branches`);
}

/** `git switch` with the bench's own edits set aside: `next-env.d.ts` and the fs-cache patch are reset, and the patch is reapplied on the other side. */
function switchTo(...args) {
  git("checkout", "--", "next-env.d.ts", "next.config.mjs");
  git("switch", ...args);
  if (opts["fs-cache"] === "off") fsCacheOff();
}

/** Switches back to `here` if a scenario stopped elsewhere. */
const backTo = (here) => () => git("rev-parse", "--abbrev-ref", "HEAD") !== here && switchTo(here);

/** Dev on another branch's code (in this checkout), then back on ours with its `.next/dev` left in place. */
async function foreign(bundler) {
  const from = opts.from ?? "origin/murmur/phase-3-plan";
  const here = git("rev-parse", "--abbrev-ref", "HEAD");
  const before = panicLogs();
  rmSync(join(DIST, "dev"), { recursive: true, force: true });
  undo.push(backTo(here));
  switchTo("--detach", from);
  let old;
  try {
    old = startNext("dev", bundler, { logFile: join(OUT, `foreign-old-${bundler}.log`) });
    await waitForOutput(old, /Ready in/);
    const oldStatuses = await loadPages(PORT, ["/", "/gigs", "/setlist"]);
    await settleCache();
    await stop(old);
    record("stress", { scenario: "foreign-seed", bundler, from, oldStatuses, devMb: sizeMb(join(DIST, "dev")) });
  } finally {
    if (old && !old.exited) await stop(old);
    backTo(here)();
  }
  const server = startNext("dev", bundler, { logFile: join(OUT, `foreign-${bundler}.log`) });
  const ready = await waitForOutput(server, /Ready in/);
  const statuses = await loadPages(PORT);
  // /festival only exists on this branch: a stale cache would 404 it.
  const html = await fetch(`http://127.0.0.1:${PORT}/festival`).then((res) => res.text(), () => "");
  await stop(server);
  const built = startNext("build", bundler, { logFile: join(OUT, `foreign-build-${bundler}.log`) });
  await built.done;
  record("stress", { scenario: "foreign", bundler, from, ready, statuses, festivalRendered: /Festival/.test(html), buildCode: built.exited.code, broken: brokenTypes(), ...panics(server, before), buildPanic: panics(built, before).lines });
}

/** `git switch` to another branch and back while `next dev` keeps running. */
async function switchUnderDev(bundler, cycles) {
  const from = opts.from ?? "origin/murmur/phase-3-plan";
  const here = git("rev-parse", "--abbrev-ref", "HEAD");
  const before = panicLogs();
  undo.push(backTo(here));
  const server = startNext("dev", bundler, { logFile: join(OUT, `switch-${bundler}.log`) });
  await waitForOutput(server, /Ready in/);
  const rows = [];
  try {
    for (let cycle = 1; cycle <= cycles; cycle++) {
      await loadPages(PORT, ["/", "/gigs"]);
      switchTo("--detach", from);
      await delay(2000);
      const onOld = await loadPages(PORT, ["/", "/gigs", "/setlist"]);
      switchTo(here);
      await delay(2000);
      rows.push({ cycle, onOld, back: await loadPages(PORT) });
    }
  } finally {
    backTo(here)();
  }
  await stop(server);
  const restarted = startNext("dev", bundler, { logFile: join(OUT, `switch-restart-${bundler}.log`) });
  await waitForOutput(restarted, /Ready in/);
  const afterRestart = await loadPages(PORT);
  await stop(restarted);
  record("stress", { scenario: "switch", bundler, from, rows, afterRestart, broken: brokenTypes(), ...panics(server, before), restartPanic: panics(restarted, before).lines });
}

/** The observed panic: `node_modules` rewritten (here: `next` unlinked, then relinked) under a running dev server. */
async function modules(bundler) {
  const before = panicLogs();
  const server = startNext("dev", bundler, { logFile: join(OUT, `modules-${bundler}.log`) });
  await waitForOutput(server, /Ready in/);
  const warm = await loadPages(PORT, ["/"]);
  const nextDir = join(ROOT, "node_modules/next");
  const backup = join(ROOT, "node_modules/.next-bench-backup");
  // pnpm links node_modules/next; moving the link away is what a reinstall does for a moment.
  const relink = () => existsSync(backup) && execFileSync("mv", [backup, nextDir]);
  undo.push(relink);
  execFileSync("mv", [nextDir, backup]);
  const missing = await loadPages(PORT, ["/gigs", "/setlist"]);
  setHeading("Compatibility modules");
  await delay(3000);
  relink();
  await delay(3000);
  const relinked = await loadPages(PORT);
  await stop(server);
  const restarted = startNext("dev", bundler, { logFile: join(OUT, `modules-restart-${bundler}.log`) });
  await waitForOutput(restarted, /Ready in/);
  const afterRestart = await loadPages(PORT);
  await stop(restarted);
  record("stress", { scenario: "modules", bundler, warm, missing, relinked, afterRestart, ...panics(server, before), restartPanic: panics(restarted, before).lines });
}

async function stress() {
  const scenario = positional[0];
  const cycles = Number(opts.cycles ?? 10);
  if (scenario === "foreign" || scenario === "switch") assertClean(scenario);
  await withRestore([PAGE, CONFIG, LAYOUT], async () => {
    if (opts["fs-cache"] === "off") fsCacheOff();
    for (const bundler of BUNDLERS) {
      if (scenario === "restart") await restartCycles(bundler, cycles);
      else if (scenario === "kill") await killCycles(bundler, cycles);
      else if (scenario === "concurrent") await concurrent(bundler);
      else if (scenario === "foreign") await foreign(bundler);
      else if (scenario === "switch") await switchUnderDev(bundler, Number(opts.cycles ?? 3));
      else if (scenario === "modules") await modules(bundler);
      else throw new Error(`unknown scenario ${scenario}`);
    }
  });
}

// ─── Report ─────────────────────────────────────────────────────────────────

function rows(kind) {
  const file = join(OUT, `${kind}.jsonl`);
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
}

function summary(values) {
  const sorted = values.filter((v) => typeof v === "number").sort((a, b) => a - b);
  if (!sorted.length) return "—";
  const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const s = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
  return `${s(median)} (${s(sorted[0])}–${s(sorted[sorted.length - 1])}, n=${sorted.length})`;
}

function report() {
  const line = (label, pick, list, bundlers = ["turbopack", "webpack"]) =>
    console.log(`| ${label} | ${bundlers.map((b) => summary(list.filter((r) => r.bundler === b).map(pick))).join(" | ")} |`);
  console.log("| Measure | Turbopack | webpack |\n| --- | --- | --- |");
  const builds = rows("build");
  line("`next build`, clean .next", (r) => r.ms, builds.filter((r) => r.cache !== "warm"));
  line("`next build`, .next/cache kept", (r) => r.ms, builds.filter((r) => r.cache === "warm"));
  const mb = (b) => builds.filter((r) => r.bundler === b && r.cache !== "warm").map((r) => r.distMb).sort((x, y) => x - y)[0] ?? "—";
  console.log(`| .next after a clean build | ${mb("turbopack")} MB | ${mb("webpack")} MB |`);
  const devs = rows("dev").filter((r) => r.fsCache !== false);
  for (const cache of ["cold", "warm"]) {
    const list = devs.filter((r) => r.cache === cache);
    line(`dev ${cache}: spawn → Ready`, (r) => r.ready, list);
    line(`dev ${cache}: spawn → first / 200`, (r) => r.firstPage, list);
    line(`dev ${cache}: first / request`, (r) => r.firstMs, list);
    line(`dev ${cache}: first /gigs request`, (r) => r.gigsMs, list);
  }
  const noFs = rows("dev").filter((r) => r.fsCache === false && r.bundler === "turbopack");
  if (noFs.length) for (const cache of ["cold", "warm"]) console.log(`| Turbopack, fs cache off, ${cache}: spawn → first / 200 | ${summary(noFs.filter((r) => r.cache === cache).map((r) => r.firstPage))} | |`);
  const hmrs = rows("hmr");
  line("HMR: edit → server log", (r) => r.log, hmrs);
  line("HMR: edit → browser shows it", (r) => r.browser, hmrs);
  const loads = [...builds, ...devs, ...hmrs].map((r) => r.load);
  console.log(`\nload (1 min) during runs: ${Math.min(...loads)}–${Math.max(...loads)}`);
  console.log("\n| Stress scenario | Turbopack | webpack |\n| --- | --- | --- |");
  const stressRows = rows("stress");
  // "Clean" as docs/BUNDLER.md defines it, over everything a scenario recorded. Not counted: a refused
  // second build (`codes`; the dist-dir lock working) and pages loaded while `next` was missing (`missing`).
  const pages = (row) => [row.statuses, row.afterRestart, row.devAfterBuild, row.devStatuses, row.oldStatuses, row.warm, row.relinked, row.rows?.map((r) => [r.onOld, r.back])];
  const panicked = (row) => [row.lines, row.files, row.victimPanic, row.panicB, row.buildPanic, row.restartPanic].some((list) => list?.length);
  const bad = (row) =>
    pages(row).flat(Infinity).some((s) => s != null && s !== 200) ||
    [row.buildCode, row.buildUnderDev].some((code) => code != null && code !== 0) ||
    row.festivalRendered === false ||
    panicked(row) ||
    row.broken?.length;
  for (const scenario of [...new Set(stressRows.map((row) => row.scenario))]) {
    const cell = (b) => {
      const list = stressRows.filter((row) => row.scenario === scenario && row.bundler === b);
      return list.length ? `${list.filter((row) => !bad(row)).length}/${list.length} clean` : "—";
    };
    console.log(`| ${scenario} | ${cell("turbopack")} | ${cell("webpack")} |`);
  }
}

const commands = { build, dev, hmr, serve, stress, report };
if (!commands[command]) throw new Error(`unknown command ${command}`);
await commands[command]();
