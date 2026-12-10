/**
 * Shared Playwright harness for the QA scripts (`qa/capture.mjs`, `qa/pairs.mjs`,
 * `qa/scenes.mjs`). Plain Node ESM on the repo's `playwright` devDependency.
 *
 * Every capture uses the same fixed inputs so runs are comparable across
 * branches and phases (CONVENTIONS.md "Screenshot policy"):
 * - `CLOCK`: browser `Date` frozen with `page.clock.setFixedTime` — timers keep
 *   running, so search debounces, fetch timeouts and polling still work (with
 *   `clock.install` they would stall unless every step advanced the clock by
 *   hand). Pass the same instant to the mock server as `MOCK_NOW`.
 * - `CLIENT_ID`: the visitor id written to localStorage before any page script
 *   runs, so per-visitor seed data is predictable. `clientIdFor(key)` derives
 *   other fixed ids (one per scene / viewport) so runs don't see each other's writes.
 * - Reduced motion (context + `emulateMedia`), screenshots with
 *   `animations: "disabled"`, and a seeded `Math.random` (mosaic layout and
 *   placeholder picks repeat exactly).
 * - The `next dev` dev-tools button is hidden, so dev-server runs (e2e) can
 *   tap the phone nav underneath it.
 * - `freeze: true` additionally reports the tab as hidden to the app, which
 *   pauses the artwork-mosaic crossfades and placeholder rotation (they only
 *   run while `document.hidden` is false) — used for before/after stills.
 *
 * Key exports: `CLOCK`, `CLIENT_ID`, `VIEWPORTS`, `parseArgs`, `clientIdFor`,
 * `openPage`, `ConsoleLog`, `settle`, `pickTrack`, `waitForCompatibility`,
 * `loadLargestSavedSet`, `relPath`.
 */
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const CLOCK = "2026-12-09T21:30:00-08:00";
export const CLIENT_ID = "6f9a3c1e-2b7d-4e8a-9c41-0d5e7f3a1b2c";
export const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const VISITOR_ID_STORAGE_KEY = "dj-companion-client-id";

/** `--key=value` / `--flag` → `{ key: value, flag: true }`. */
export function parseArgs(argv = process.argv.slice(2)) {
  const args = {};
  for (const arg of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unexpected argument: ${arg}`);
    args[m[1]] = m[2] ?? true;
  }
  return args;
}

/** Deterministic v4-shaped uuid for a key (accepted by `lib/visitor-id.ts`). */
export function clientIdFor(key) {
  const hex = createHash("sha256").update(`mixinkey-qa:${key}`).digest("hex");
  const variant = "89ab"[Number.parseInt(hex[16], 16) % 4];
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Repo-relative path, for logs and manifests. */
export function relPath(path) {
  return relative(REPO_ROOT, path) || ".";
}

export function ensureDir(path) {
  mkdirSync(path, { recursive: true });
  return path;
}

/** A fresh context + page with the fixed clock, visitor id, motion settings and seeded RNG. */
export async function openPage(browser, { baseURL, viewport = "desktop", clientId = CLIENT_ID, freeze = false } = {}) {
  const context = await browser.newContext({ ...VIEWPORTS[viewport], baseURL, reducedMotion: "reduce" });
  await context.addInitScript(
    ({ key, clientId, freeze }) => {
      try {
        localStorage.setItem(key, clientId);
      } catch {
        // storage blocked — the app falls back to a memory id
      }
      let seed = 0x5eed1234;
      Math.random = () => {
        seed = (seed + 0x6d2b79f5) >>> 0;
        let t = seed;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      // `next dev`'s floating dev-tools button sits on top of the phone nav; hide it (no-op on production builds).
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = "nextjs-portal { display: none; }";
        document.head.append(style);
      });
      if (freeze) {
        Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => true });
        Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => "hidden" });
      }
    },
    { key: VISITOR_ID_STORAGE_KEY, clientId, freeze }
  );
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.clock.setFixedTime(new Date(CLOCK));
  await page.emulateMedia({ reducedMotion: "reduce" });
  return { context, page };
}

/**
 * Collects console messages, page errors and failed requests per step.
 * `attach(page)` wires a page; `step(name)` starts a new group; `format()`
 * renders the grouped log (a message repeated within a step is written once
 * with its count) with totals and the distinct errors.
 */
export class ConsoleLog {
  constructor(header) {
    this.header = header;
    this.groups = [];
    this.pending = [];
    this.step("setup");
  }

  step(name) {
    this.current = { name, lines: [] };
    this.groups.push(this.current);
  }

  note(text) {
    this.current.lines.push({ kind: "note", text });
  }

  record(kind, text) {
    this.current.lines.push({ kind, text });
  }

  attach(page) {
    page.on("console", (msg) => {
      const entry = { kind: `console.${msg.type()}`, text: msg.text() };
      this.current.lines.push(entry);
      // Object arguments stringify as "JSHandle@object" — resolve them for a readable log.
      if (msg.args().some((a) => a.toString().startsWith("JSHandle@"))) {
        this.pending.push(
          Promise.all(msg.args().map((a) => a.jsonValue().catch(() => a.toString())))
            .then((values) => {
              entry.text = values.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(" ");
            })
            .catch(() => undefined)
        );
      }
    });
    page.on("pageerror", (err) => this.record("pageerror", err.stack?.split("\n").slice(0, 3).join(" | ") ?? String(err)));
    page.on("requestfailed", (req) => {
      this.record("requestfailed", `${req.method()} ${req.url()} — ${req.failure()?.errorText ?? "failed"}`);
    });
    page.on("response", (res) => {
      if (res.status() >= 400) this.record(`http ${res.status()}`, `${res.request().method()} ${res.url()}`);
    });
  }

  async flush() {
    await Promise.all(this.pending.splice(0));
  }

  counts() {
    const all = this.groups.flatMap((g) => g.lines);
    const count = (pred) => all.filter(pred).length;
    return {
      errors: count((l) => l.kind === "console.error"),
      warnings: count((l) => l.kind === "console.warning"),
      pageErrors: count((l) => l.kind === "pageerror"),
      failedRequests: count((l) => l.kind === "requestfailed" || l.kind.startsWith("http ")),
    };
  }

  format(summaryLines = []) {
    const out = [...this.header, ""];
    for (const group of this.groups) {
      if (group.lines.length === 0) continue;
      out.push(`== ${group.name} ==`);
      const seen = new Map();
      for (const line of group.lines) {
        if (line.kind === "note") {
          out.push(`  ${line.text}`);
          continue;
        }
        const text = `  [${line.kind}] ${line.text}`;
        if (seen.has(text)) out[seen.get(text)].count += 1;
        else seen.set(text, out.push({ text, count: 1 }) - 1);
      }
      for (const i of seen.values()) out[i] = out[i].count > 1 ? `${out[i].text} (×${out[i].count})` : out[i].text;
      out.push("");
    }
    const c = this.counts();
    out.push("== Summary ==", ...summaryLines);
    out.push(
      `console errors: ${c.errors}, warnings: ${c.warnings}, page errors: ${c.pageErrors}, failed requests (network or HTTP >= 400): ${c.failedRequests}`
    );
    const distinct = new Map();
    for (const line of this.groups.flatMap((g) => g.lines)) {
      if (!["console.error", "pageerror", "requestfailed"].includes(line.kind) && !line.kind.startsWith("http ")) continue;
      const key = `[${line.kind}] ${line.text.replace(/[?&]v=\d+/, "")}`;
      distinct.set(key, (distinct.get(key) ?? 0) + 1);
    }
    if (distinct.size > 0) {
      out.push("", "Distinct errors and failed requests:");
      for (const [key, n] of [...distinct].sort((a, b) => b[1] - a[1])) out.push(`  ${n}× ${key}`);
    }
    return `${out.join("\n")}\n`;
  }
}

/** Best-effort "page is done": network idle, no visible spinners, every <img> decoded. */
export async function settle(page, { timeout = 15000 } = {}) {
  const deadline = Date.now() + timeout;
  const left = () => Math.max(500, deadline - Date.now());
  await page.waitForLoadState("networkidle", { timeout: left() }).catch(() => undefined);
  await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll(".animate-spin")].every((el) => !(el instanceof HTMLElement) || el.offsetParent === null) &&
        [...document.images].every((img) => img.complete),
      null,
      { timeout: left() }
    )
    .catch(() => undefined);
  await page.waitForTimeout(300);
}

/** Types into a Compatibility/Set Planner search box and picks the result matching `pick` (else the first). */
export async function pickTrack(page, label, query, pick) {
  const input = page.getByLabel(`Search for ${label}`);
  await input.click();
  await input.fill(query);
  const options = page.getByRole("listbox").getByRole("option");
  await options.first().waitFor({ timeout: 15000 });
  const wanted = pick ? options.filter({ hasText: pick }) : options;
  await ((await wanted.count()) > 0 ? wanted.first() : options.first()).click();
}

/** Waits for the two-track report (score + Camelot wheel) or the "Analysis failed" card. */
export async function waitForCompatibility(page, { timeout = 45000 } = {}) {
  const results = page.getByRole("region", { name: "Compatibility analysis results" });
  const failed = page.getByText("Analysis failed");
  await results.or(failed).first().waitFor({ timeout });
  if (await failed.isVisible()) throw new Error("Compatibility shows 'Analysis failed'");
  await results.getByRole("img", { name: /^Camelot wheel/ }).first().waitFor({ timeout: 10000 });
}

/** Opens Set Planner's "Saved Sets" menu and loads the set with the most tracks. */
export async function loadLargestSavedSet(page) {
  await page.getByRole("button", { name: "Saved Sets" }).click();
  const menu = page.getByRole("listbox", { name: "Saved sets" });
  await menu.waitFor();
  await menu.getByText(/No saved sets yet|\d+ tracks?$/).first().waitFor({ timeout: 15000 });
  const options = menu.getByRole("option");
  const count = await options.count();
  if (count === 0) throw new Error("No saved sets to load");
  let best = 0;
  let bestTracks = -1;
  for (let i = 0; i < count; i++) {
    const tracks = Number(/(\d+) tracks?/.exec(await options.nth(i).innerText())?.[1] ?? 0);
    if (tracks > bestTracks) [best, bestTracks] = [i, tracks];
  }
  await options.nth(best).getByRole("button", { name: "Load" }).click();
  await page.getByText(/^Loaded ".+" with \d+ tracks$/).waitFor({ timeout: 30000 });
  return bestTracks;
}
