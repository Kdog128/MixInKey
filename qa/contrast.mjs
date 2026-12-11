#!/usr/bin/env node
/**
 * Text contrast over the artwork backgrounds (Phase 3 row and card artwork),
 * measured from rendered pixels rather than assumed. Works on builds without
 * the artwork too (the "before" numbers).
 *
 *   node qa/contrast.mjs --url=http://127.0.0.1:3100 [--viewports=desktop,mobile]
 *
 * For each surface it renders the page, reads every text element's colour,
 * hides all text, screenshots, and takes the brightest background pixel under
 * each text box (the worst case). Reports the lowest WCAG contrast ratio per
 * surface and text role, and exits non-zero when any falls under AA (4.5:1
 * for small text). Mock mode only.
 */
import { chromium } from "playwright";
import { openPage, parseArgs, settle } from "./harness.mjs";
import { seedPlannerSet } from "./planner-sets.mjs";

const args = parseArgs();
const url = args.url ?? "http://127.0.0.1:3100";
const viewports = (args.viewports ?? "desktop,mobile").split(",");
const AA = 4.5;

/** Surface → how to open it and which text to check (CSS selectors relative to the row/card). */
const SURFACES = [
  {
    name: "Set Planner rows",
    async open(page) {
      await seedPlannerSet(page, "twenty");
      await settle(page);
    },
    rows: "[data-rfd-draggable-id] > div",
    texts: { title: "p.text-base", artist: "p.text-sm", bpm: "span.tabular-nums, span.text-xs.font-mono", position: "span.font-mono.text-center", key: "span.font-bold.font-mono" },
  },
  {
    name: "Gig cards",
    async open(page) {
      await page.goto("/gigs");
      await page.locator('a[href^="/gigs/"]:has(p.text-sm)').first().waitFor();
      await settle(page);
    },
    rows: 'a[href^="/gigs/"]:has(p.text-sm)',
    // The first card is Blue Light Friday, the gig with a pool (so a cover after Phase 3).
    limit: 1,
    texts: { name: "p.text-sm", details: "p.text-xs" },
  },
  {
    name: "Dig pool rows",
    async open(page) {
      await page.goto("/gigs");
      await page.getByRole("link", { name: /Blue Light Friday/ }).click();
      await page.getByRole("navigation", { name: "Gig stages" }).getByRole("link", { name: /^Dig\b/ }).click();
      await page.locator("[data-track-id]").first().waitFor();
      await settle(page);
    },
    rows: "[data-track-id]",
    limit: 12,
    texts: { title: "p span.font-semibold", artist: "p.text-xs", details: "span.font-mono" },
  },
];

function inPage({ rows, texts, limit }) {
  const toRgb = (() => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    return (color) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
  })();
  const out = [];
  for (const row of [...document.querySelectorAll(rows)].slice(0, limit ?? 40)) {
    for (const [role, selector] of Object.entries(texts)) {
      for (const el of row.querySelectorAll(selector)) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden" || el.offsetParent === null) continue;
        if (r.bottom < 0 || r.top > innerHeight) continue;
        // Skip text covered by something else (the phone's fixed nav bar, a toast).
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!hit || !(el.contains(hit) || hit.contains(el))) continue;
        // The content box: a pill's border and padding aren't behind its text.
        const cs = getComputedStyle(el);
        const px = (v) => Number.parseFloat(v) || 0;
        const left = r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft);
        const top = r.top + px(cs.borderTopWidth) + px(cs.paddingTop);
        const width = r.right - px(cs.borderRightWidth) - px(cs.paddingRight) - left;
        const height = r.bottom - px(cs.borderBottomWidth) - px(cs.paddingBottom) - top;
        out.push({ role, color: toRgb(cs.color), box: [left, top, width, height].map(Math.round) });
      }
    }
  }
  return out;
}

const lum = ([r, g, b]) => {
  const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

const browser = await chromium.launch();
const report = [];
let failed = false;
try {
  for (const viewport of viewports) {
    for (const surface of SURFACES) {
      const { context, page } = await openPage(browser, { baseURL: url, viewport, freeze: true });
      try {
        await surface.open(page);
        const first = page.locator(surface.rows).first();
        await first.scrollIntoViewIfNeeded();
        const texts = await page.evaluate(inPage, { rows: surface.rows, texts: surface.texts, limit: surface.limit });
        await page.addStyleTag({ content: "* { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }" });
        const png = await page.screenshot({ animations: "disabled" });
        // Decode the PNG in the page (canvas), then read the brightest pixel under each text box.
        const worst = await page.evaluate(
          async ({ b64, texts }) => {
            const img = new Image();
            img.src = `data:image/png;base64,${b64}`;
            await img.decode();
            const canvas = document.createElement("canvas");
            [canvas.width, canvas.height] = [img.width, img.height];
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(img, 0, 0);
            const scale = img.width / innerWidth;
            const L = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
            return texts.map(({ box: [x, y, w, h] }) => {
              const data = ctx.getImageData(Math.max(0, x * scale), Math.max(0, y * scale), Math.max(1, w * scale), Math.max(1, h * scale)).data;
              let best = [0, 0, 0];
              for (let i = 0; i < data.length; i += 4) {
                const px = [data[i], data[i + 1], data[i + 2]];
                if (L(px) > L(best)) best = px;
              }
              return best;
            });
          },
          { b64: png.toString("base64"), texts }
        );
        const byRole = {};
        texts.forEach((t, i) => {
          const r = ratio(t.color, worst[i]);
          byRole[t.role] = Math.min(byRole[t.role] ?? Infinity, r);
        });
        const entry = { viewport, surface: surface.name, samples: texts.length, min: Object.fromEntries(Object.entries(byRole).map(([k, v]) => [k, Math.round(v * 100) / 100])) };
        if (Object.values(byRole).some((v) => v < AA)) failed = true;
        report.push(entry);
        console.log(`${viewport.padEnd(8)} ${surface.name.padEnd(18)} n=${String(texts.length).padStart(3)}  ${Object.entries(entry.min).map(([k, v]) => `${k} ${v}:1${v < AA ? " ✗" : ""}`).join("  ")}`);
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
process.exitCode = failed ? 1 : 0;
