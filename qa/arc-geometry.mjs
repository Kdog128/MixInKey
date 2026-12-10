#!/usr/bin/env node
/**
 * Energy Arc geometry numbers (the Phase 3 bug-log fixes have no single
 * "look", so they are reported as numbers next to the pairs).
 *
 *   node qa/arc-geometry.mjs --url=http://127.0.0.1:3100 [--label=after] [--sets=four,eight,twenty] [--viewports=desktop,mobile]
 *
 * For each planner set (`qa/planner-sets.mjs`) and viewport it loads the Set
 * Planner and reports: the Y-axis labels (first/last → span), the track BPM
 * range, every node's x (page px), the spacing between nodes, whether the
 * chart scrolls, how many px of the last node show before any scrolling, and —
 * after scrolling the chart to its end — how many px of it still fall outside
 * the visible area (clipped by any ancestor that clips overflow). Prints a JSON report; `--out=<file>` also writes it.
 * Mock mode only.
 */
import { writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { openPage, parseArgs, settle } from "./harness.mjs";
import { seedPlannerSet } from "./planner-sets.mjs";

const args = parseArgs();
const url = args.url ?? "http://127.0.0.1:3100";
const sets = (args.sets ?? "four,six,eight,twenty").split(",");
const viewports = (args.viewports ?? "desktop,mobile").split(",");

/** In-page: the arc's numbers. Works on the pre-Phase-3 markup (no data attributes) and on the new one. */
function measure() {
  const scroller = document.querySelector(".energy-arc-scroll");
  if (!scroller) return { error: "no .energy-arc-scroll" };
  const nodes = [...scroller.querySelectorAll("[data-arc-node]")];
  const markers = nodes.length
    ? nodes
    : [...scroller.querySelectorAll("div.absolute.z-10")].filter((el) => el.style.width === "48px");
  const card = scroller.closest("section") ?? scroller;
  const svgTexts = [...card.querySelectorAll("svg text")]
    .map((t) => t.textContent.trim())
    .filter((t) => /^\d+$/.test(t))
    .map(Number);

  // Visible box = the intersection of every clipping ancestor's box (and the viewport).
  function visibleRect(el) {
    let left = 0;
    let right = window.innerWidth;
    for (let a = el.parentElement; a; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX !== "visible") {
        const r = a.getBoundingClientRect();
        left = Math.max(left, r.left + a.clientLeft);
        right = Math.min(right, r.left + a.clientLeft + a.clientWidth);
      }
    }
    return { left, right };
  }

  const last = markers[markers.length - 1];
  const vis = visibleRect(last);
  scroller.scrollLeft = 0;
  const rest = last.getBoundingClientRect();
  const visibleAtRest = Math.max(0, Math.min(rest.right, vis.right) - Math.max(rest.left, vis.left));
  scroller.scrollLeft = scroller.scrollWidth;
  const lr = last.getBoundingClientRect();
  const xs = markers.map((m) => {
    const r = m.getBoundingClientRect();
    return Math.round(r.left + r.width / 2 + scroller.scrollLeft);
  });
  scroller.scrollLeft = 0;
  const gutter = card.querySelector("svg[data-axis-min]");
  return {
    axisLabels: svgTexts,
    axis: gutter
      ? [Number(gutter.dataset.axisMin), Number(gutter.dataset.axisMax)]
      : svgTexts.length
        ? [Math.min(...svgTexts), Math.max(...svgTexts)]
        : null,
    nodeCount: markers.length,
    nodeX: xs,
    spacing: xs.slice(1).map((x, i) => x - xs[i]),
    scrollable: scroller.scrollWidth > scroller.clientWidth,
    scrollWidth: scroller.scrollWidth,
    clientWidth: scroller.clientWidth,
    lastNodeVisibleAtRestPx: Math.round(visibleAtRest),
    lastNodeWidthPx: Math.round(rest.width),
    lastNodeClippedAtEndPx: Math.max(0, Math.round(lr.right - vis.right)),
    pageOverflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
  };
}

const browser = await chromium.launch();
const report = { url, label: args.label ?? null, results: [] };
try {
  for (const viewport of viewports) {
    for (const set of sets) {
      const { context, page } = await openPage(browser, { baseURL: url, viewport, freeze: true });
      const rows = await seedPlannerSet(page, set);
      await settle(page);
      await page.locator(".energy-arc-scroll").first().scrollIntoViewIfNeeded();
      const bpms = rows.map((r) => r.bpm).filter((b) => b != null);
      const m = await page.evaluate(measure);
      report.results.push({ viewport, set, tracks: rows.length, bpm: [Math.min(...bpms), Math.max(...bpms)], ...m });
      await context.close();
    }
  }
} finally {
  await browser.close();
}
const json = `${JSON.stringify(report, null, 2)}\n`;
if (args.out) writeFileSync(args.out, json);
process.stdout.write(json);
