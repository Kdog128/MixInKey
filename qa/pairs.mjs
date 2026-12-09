#!/usr/bin/env node
/**
 * Before/after screenshot pairs for one phase (CONVENTIONS.md "Screenshot policy").
 *
 *   node qa/pairs.mjs --phase=phase-0 --base=http://localhost:3200 --head=http://localhost:3100 [--only=id[,id]]
 *
 * Runs every scene from `qa/scenes.mjs` twice — against the base server (the
 * phase's base branch) and the head server (this branch) — with identical
 * steps, viewport, frozen clock, per-scene visitor client_id (seed data is
 * per visitor) and motion frozen (`harness.openPage({ freeze: true })`). A
 * failing step is logged and the shot is still taken at the resulting state.
 * A scene may `clip` its shot to a region (`clip(page)` → {x, y, width,
 * height} in viewport px), and may have `rows` ([{ label, steps, clip? }]): one
 * before/after shot per row, stacked in one labelled composite (e.g. the
 * same chart with 4, 8 and 20 tracks).
 *
 * Outputs (gitignored, shared via PR uploads):
 *   qa/screenshots/<phase>/<NN>-<id>-before.png, -after.png
 *   qa/screenshots/<phase>/<NN>-<id>.png    labeled side-by-side composite
 *   qa/screenshots/<phase>/pairs.json       manifest (id, title, files, step errors)
 * and the browser console log qa/console/<phase>-pairs.log (committed).
 * With `--only`, the reshot scenes replace their entries in an existing
 * manifest and the log is appended to, so a partial rerun keeps the rest.
 * Exits non-zero only if the script itself crashes.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import * as harness from "./harness.mjs";
import { PHASES } from "./scenes.mjs";

const { CLOCK, ConsoleLog, REPO_ROOT, VIEWPORTS, clientIdFor, ensureDir, openPage, parseArgs, relPath, settle } = harness;

const args = parseArgs();
const phase = args.phase ?? "phase-0";
const urls = { before: args.base ?? "http://localhost:3200", after: args.head ?? "http://localhost:3100" };
const only = typeof args.only === "string" ? new Set(args.only.split(",")) : null;
const config = PHASES[phase];
if (!config) throw new Error(`No scenes for ${phase} in qa/scenes.mjs (have: ${Object.keys(PHASES).join(", ")})`);

const outDir = ensureDir(resolve(REPO_ROOT, "qa/screenshots", phase));
const logPath = resolve(ensureDir(resolve(REPO_ROOT, "qa/console")), `${phase}-pairs.log`);
const log = new ConsoleLog([
  `# pairs ${phase} — before ${urls.before}, after ${urls.after}`,
  `# browser clock frozen at ${CLOCK}; motion frozen; one client_id per scene`,
]);

function escapeHtml(value) {
  return value.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

async function composite(browser, scene, nn, files) {
  const { viewport, deviceScaleFactor } = VIEWPORTS[scene.viewport];
  const gap = 24;
  const half = (side) => `
    <figure>
      <figcaption><span class="chip ${side}">${side === "before" ? "Before" : "After"}</span>${escapeHtml(config.labels[side].replace(/^(Before|After)\s*—\s*/, ""))}</figcaption>
      <img src="data:image/png;base64,${readFileSync(files[side]).toString("base64")}">
    </figure>`;
  const html = `<!doctype html><html><head><style>
    body { margin: 0; background: #09090b; color: #e4e4e7; font: 14px/1.4 ui-sans-serif, system-ui, sans-serif; }
    header { padding: ${gap}px ${gap}px 12px; }
    .meta { color: #a1a1aa; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; }
    h1 { margin: 4px 0 0; font-size: 20px; font-weight: 700; }
    main { display: flex; gap: ${gap}px; padding: 0 ${gap}px ${gap}px; align-items: flex-start; }
    figure { margin: 0; width: ${viewport.width}px; }
    figcaption { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; color: #d4d4d8; }
    .chip { padding: 2px 10px; border-radius: 999px; font-weight: 700; font-size: 12px; }
    .before { background: #27272a; color: #e4e4e7; }
    .after { background: #a855f7; color: #fff; }
    img { display: block; width: 100%; border: 1px solid #27272a; border-radius: 6px; }
  </style></head><body>
    <header><div class="meta">MixInKey · ${phase} · ${nn} · ${scene.viewport} ${viewport.width}×${viewport.height}</div><h1>${escapeHtml(scene.title)}</h1></header>
    <main>${half("before")}${half("after")}</main>
  </body></html>`;
  const page = await browser.newPage({ viewport: { width: viewport.width * 2 + gap * 3, height: 600 }, deviceScaleFactor });
  await page.setContent(html);
  await page.waitForFunction(() => [...document.images].every((img) => img.complete));
  const path = resolve(outDir, `${nn}-${scene.id}.png`);
  await page.screenshot({ path, fullPage: true });
  await page.close();
  return path;
}

async function compositeRows(browser, scene, nn, rows) {
  const gap = 24;
  const dims = await Promise.all(
    rows.flatMap((row) => ["before", "after"].filter((side) => row.files[side]).map(async (side) => {
      const page = await browser.newPage();
      await page.setContent(`<img src="data:image/png;base64,${readFileSync(row.files[side]).toString("base64")}">`);
      const size = await page.evaluate(async () => {
        const img = document.images[0];
        await img.decode();
        return [img.naturalWidth, img.naturalHeight];
      });
      await page.close();
      return size;
    }))
  );
  const { deviceScaleFactor } = VIEWPORTS[scene.viewport];
  const colWidth = Math.ceil(Math.max(...dims.map(([w]) => w)) / deviceScaleFactor);
  const cell = (row, side) =>
    row.files[side]
      ? `
    <figure>
      <figcaption><span class="chip ${side}">${side === "before" ? "Before" : "After"}</span>${escapeHtml(side === "before" && scene.beforeOnce ? scene.beforeOnce : row.label)}</figcaption>
      <img src="data:image/png;base64,${readFileSync(row.files[side]).toString("base64")}">
    </figure>`
      : "<div></div>";
  const html = `<!doctype html><html><head><style>
    body { margin: 0; background: #09090b; color: #e4e4e7; font: 14px/1.4 ui-sans-serif, system-ui, sans-serif; }
    header { padding: ${gap}px ${gap}px 12px; }
    .meta { color: #a1a1aa; font-size: 12px; letter-spacing: .04em; text-transform: uppercase; }
    h1 { margin: 4px 0 0; font-size: 20px; font-weight: 700; max-width: ${colWidth * 2 + gap}px; }
    .labels { color: #a1a1aa; font-size: 12px; margin-top: 6px; }
    main { display: grid; grid-template-columns: ${colWidth}px ${colWidth}px; gap: ${gap}px; padding: 0 ${gap}px ${gap}px; align-items: start; }
    figure { margin: 0; }
    figcaption { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; color: #d4d4d8; }
    .chip { padding: 2px 10px; border-radius: 999px; font-weight: 700; font-size: 12px; }
    .before { background: #27272a; color: #e4e4e7; }
    .after { background: #a855f7; color: #fff; }
    img { display: block; max-width: 100%; border: 1px solid #27272a; border-radius: 6px; zoom: ${1 / deviceScaleFactor}; }
  </style></head><body>
    <header><div class="meta">MixInKey · ${phase} · ${nn} · ${scene.viewport}</div><h1>${escapeHtml(scene.title)}</h1>
    <div class="labels">Before: ${escapeHtml(config.labels.before.replace(/^Before\s*—\s*/, ""))} · After: ${escapeHtml(config.labels.after.replace(/^After\s*—\s*/, ""))}</div></header>
    <main>${rows.map((row) => cell(row, "before") + cell(row, "after")).join("")}</main>
  </body></html>`;
  const page = await browser.newPage({ viewport: { width: colWidth * 2 + gap * 3, height: 200 }, deviceScaleFactor });
  await page.setContent(html);
  await page.waitForFunction(() => [...document.images].every((img) => img.complete));
  const path = resolve(outDir, `${nn}-${scene.id}.png`);
  await page.screenshot({ path, fullPage: true });
  await page.close();
  return path;
}

/** Opens a fresh page on `side`, runs `steps`, and shoots it (clipped when the scene says so). */
async function shoot(browser, scene, side, steps, path, stepErrors, key, row) {
  const { context, page } = await openPage(browser, {
    baseURL: urls[side],
    viewport: scene.viewport,
    clientId: clientIdFor(`${phase}:${scene.id}`),
    freeze: true,
  });
  log.attach(page);
  try {
    await steps(page, harness);
    log.note("steps: ok");
  } catch (err) {
    stepErrors[key] = String(err?.message ?? err).split("\n")[0];
    log.note(`steps: FAILED — ${stepErrors[key]} (shot taken at the resulting state)`);
  }
  if (!scene.live) await settle(page);
  if (!scene.keepScroll) await page.evaluate(() => window.scrollTo(0, 0));
  const clipFn = row?.clip ?? scene.clip;
  const clip = clipFn ? await clipFn(page).catch(() => undefined) : undefined;
  await page.screenshot({ path, animations: "disabled", fullPage: !clip && (scene.fullPage ?? false), clip });
  log.note(`shot: ${relPath(path)}`);
  await log.flush();
  await context.close();
}

const browser = await chromium.launch();
const manifest = [];
try {
  for (const [index, scene] of config.scenes.entries()) {
    if (only && !only.has(scene.id)) continue;
    const nn = String(index + 1).padStart(2, "0");
    const stepErrors = {};
    let out;
    let files;
    if (scene.rows) {
      const rows = scene.rows.map((row) => ({ label: row.label, files: {} }));
      for (const side of ["before", "after"]) {
        for (const [i, row] of scene.rows.entries()) {
          // `beforeOnce`: one before (the first row's steps) against every after row.
          if (side === "before" && scene.beforeOnce && i > 0) continue;
          log.step(`${nn} ${scene.id} [${row.label}] — ${side} (${urls[side]})`);
          rows[i].files[side] = resolve(outDir, `${nn}-${scene.id}-${i + 1}-${side}.png`);
          await shoot(browser, scene, side, row.steps, rows[i].files[side], stepErrors, `${side} ${row.label}`, row);
        }
      }
      out = await compositeRows(browser, scene, nn, rows);
      files = { before: rows.flatMap((r) => (r.files.before ? [relPath(r.files.before)] : [])), after: rows.map((r) => relPath(r.files.after)) };
    } else {
      const shots = {};
      for (const side of ["before", "after"]) {
        log.step(`${nn} ${scene.id} — ${side} (${urls[side]})`);
        shots[side] = resolve(outDir, `${nn}-${scene.id}-${side}.png`);
        await shoot(browser, scene, side, scene.steps, shots[side], stepErrors, side);
      }
      out = await composite(browser, scene, nn, shots);
      files = { before: relPath(shots.before), after: relPath(shots.after) };
    }
    console.log(`[pairs] ${nn} ${scene.id} → ${relPath(out)}${Object.keys(stepErrors).length ? ` (step errors: ${JSON.stringify(stepErrors)})` : ""}`);
    manifest.push({ nn, id: scene.id, title: scene.title, viewport: scene.viewport, composite: relPath(out), ...files, stepErrors });
  }
} finally {
  await browser.close();
  await log.flush();
  const manifestPath = resolve(outDir, "pairs.json");
  const kept = only && existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")).pairs.filter((p) => !only.has(p.id)) : [];
  const pairs = [...kept, ...manifest].sort((a, b) => a.nn.localeCompare(b.nn));
  if (only && existsSync(logPath)) appendFileSync(logPath, `\n${log.format([`pairs (--only=${[...only].join(",")}): ${manifest.length}`])}`);
  else writeFileSync(logPath, log.format([`pairs: ${manifest.length}`]));
  writeFileSync(manifestPath, `${JSON.stringify({ phase, labels: config.labels, urls, clock: CLOCK, pairs }, null, 2)}\n`);
  console.log(`[pairs] log → ${relPath(logPath)}; manifest → ${relPath(resolve(outDir, "pairs.json"))}`);
}
