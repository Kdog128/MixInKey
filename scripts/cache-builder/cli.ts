/**
 * Cache builder CLI — grows `tracks_cache` in rounds (add → audit → test recs).
 *
 *   pnpm cache:build [round] [--dry-run] [--round-size 300] [--rounds 1] [--genres "house,uk garage"]
 *                    [--budget 5] [--max-minutes 50] [--state <path>] [--no-panel] [--verbose]
 *   pnpm cache:build audit | panel [--init] | apply | status
 *
 * Resumable and idempotent: everything lives in the state file, a stopped
 * round resumes, and staged tracks are written once. See docs/CACHE_BUILDER.md.
 */
import { appendFileSync, existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { applyStaged, researchSets } from "./apply";
import { audit, auditMarkdown, cacheAfterRound, type Audit } from "./audit";
import { runRound } from "./build";
import { connect, readCache } from "./db";
import { createEssentiaPool } from "./essentia";
import { calls } from "./http";
import { isLaneName, LANE_NAMES, type LaneName } from "./lanes";
import { initPanel, loadPanel, PANEL_PATH, runPanel, type SeedResult } from "./panel";
import { DEFAULT_STATE_PATH, loadState, saveState, usageToday, type BuilderState, type Caps } from "./state";

const REQUIRED_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "RAPIDAPI_KEY",
  "GETSONGBPM_API_KEY",
  "LASTFM_API_KEY",
  "SPOTIFY_CLIENT_ID",
  "SPOTIFY_CLIENT_SECRET",
];
const ROUNDS_MD = "qa/CACHE_ROUNDS.md";
const LOG_MD = "qa/CACHE_LOG.md";
const SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60 * 1000;

const { positionals, values: args } = parseArgs({
  allowPositionals: true,
  options: {
    "dry-run": { type: "boolean", default: false },
    "round-size": { type: "string", default: "300" },
    rounds: { type: "string", default: "1" },
    genres: { type: "string" },
    budget: { type: "string" },
    "max-minutes": { type: "string", default: "50" },
    state: { type: "string", default: process.env.CACHE_BUILDER_STATE || DEFAULT_STATE_PATH },
    "no-panel": { type: "boolean", default: false },
    init: { type: "boolean", default: false },
    verbose: { type: "boolean", default: false },
  },
});

// The app's modules log every lookup; keep the CLI readable unless asked.
if (!args.verbose) {
  for (const level of ["log", "warn", "error"] as const) {
    const original = console[level].bind(console);
    console[level] = (...parts: unknown[]) => {
      if (typeof parts[0] === "string" && parts[0].startsWith("[")) return;
      original(...parts);
    };
  }
}

const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");
const say = (line: string) => console.info(line);
const logStep = (line: string) => {
  say(line);
  appendFileSync(LOG_MD, `- ${stamp()} ${line}\n`);
};

const missing = REQUIRED_ENV.filter((name) => !process.env[name]?.trim());
const dryRun = args["dry-run"] || missing.length > 0;
const caps: Caps = {
  soundnetPerDay: Number(process.env.CACHE_BUILDER_SOUNDNET_DAILY) || 1000,
  aiUsdPerDay: Number(args.budget ?? process.env.CACHE_BUILDER_AI_USD_DAILY) || 5,
};
const lanes: LaneName[] = args.genres
  ? args.genres.split(",").map((g) => g.trim()).filter((g): g is LaneName => {
      if (!isLaneName(g)) throw new Error(`Unknown lane "${g}". Lanes: ${LANE_NAMES.join(", ")}`);
      return true;
    })
  : LANE_NAMES;

const state = loadState(args.state);
const save = () => {
  for (const [source, n] of Object.entries(calls)) {
    const record = state.rounds.at(-1);
    if (record) record.calls[source] = (record.calls[source] ?? 0) + (n ?? 0);
    delete calls[source as keyof typeof calls];
  }
  saveState(args.state, state);
};

/** Re-read production `tracks_cache` (needs Supabase credentials; without them the builder only sees what it staged). */
async function refreshSnapshot(s: BuilderState, force = false): Promise<void> {
  if (!force && s.snapshot && Date.now() - Date.parse(s.snapshot.at) < SNAPSHOT_MAX_AGE_MS) return;
  const db = connect();
  if (!db) return say("Production cache: not readable without Supabase credentials; dedupe against it happens at apply time.");
  s.snapshot = { at: new Date().toISOString(), rows: await readCache(db) };
  say(`Production cache: ${s.snapshot.rows.length} rows`);
}

function panelProgress(result: SeedResult): void {
  say(`  panel: ${result.seed} → ${Math.round(result.score * 100)}`);
  save();
}

function panelMarkdown(results: SeedResult[]): string {
  const pick = (p: SeedResult["whatsNext"][number]) =>
    `${p.name} — ${p.artist} (${p.bpm}, ${p.camelot}${p.source ? `, ${p.source}` : ""})${p.failed.length ? ` ✗ ${p.failed.join(", ")}` : ""}`;
  return [
    "| Seed | What's Next | Bridge | Score |",
    "| --- | --- | --- | --- |",
    ...results.map(
      (r) =>
        `| ${r.seed} | ${r.whatsNext.map(pick).join("<br>") || "—"} | ${
          r.bridge.complete ? (r.bridge.hops.length ? r.bridge.hops.map(pick).join(" → ") : "direct") : "no path"
        } | ${Math.round(r.score * 100)} |`
    ),
  ].join("\n");
}

function roundReport(round: number, a: Audit, panel: { score: number; results: SeedResult[] } | null, prevScore: number | undefined): string {
  const record = state.rounds.find((r) => r.round === round)!;
  const lines = [
    `## Round ${round} — ${record.finishedAt?.slice(0, 10) ?? "in progress"}${record.dryRun ? " (dry-run: staged, not written)" : ""}`,
    "",
    `Added **${record.added}** new tracks (${Object.entries(record.byLane).map(([k, v]) => `${k} ${v}`).join(", ")}), re-checked ${record.rechecked} existing rows. Calls: ${Object.entries(record.calls).map(([k, v]) => `${k} ${v}`).join(", ")}.`,
    "",
    "### Audit",
    "",
    auditMarkdown(a),
  ];
  if (panel) {
    const sorted = [...panel.results].sort((x, y) => y.score - x.score);
    lines.push(
      "",
      `### Panel: **${panel.score}**${prevScore != null ? ` (previous round ${prevScore}, ${panel.score >= prevScore ? "+" : ""}${Math.round((panel.score - prevScore) * 10) / 10})` : ""}`,
      "",
      `Best: ${sorted[0].seed} (${Math.round(sorted[0].score * 100)}). Worst: ${sorted.at(-1)!.seed} (${Math.round(sorted.at(-1)!.score * 100)}).`,
      "",
      panelMarkdown(panel.results)
    );
  }
  return `${lines.join("\n")}\n\n`;
}

async function roundCommand(): Promise<void> {
  if (missing.length) say(`Missing env: ${missing.join(", ")} — running --dry-run until they're set.`);
  if (!existsSync(PANEL_PATH)) throw new Error(`${PANEL_PATH} missing: run \`pnpm cache:build panel --init\` first`);
  const pool = createEssentiaPool(Number(process.env.CACHE_BUILDER_ESSENTIA_WORKERS) || 6);
  const deadline = Date.now() + Number(args["max-minutes"]) * 60_000;
  try {
    for (let i = 0; i < Number(args.rounds) && Date.now() < deadline; i++) {
      await refreshSnapshot(state);
      usageToday(state);
      const record = await runRound(state, {
        dryRun,
        roundSize: Number(args["round-size"]),
        lanes,
        deadline,
        caps,
        analyze: pool.analyze,
        log: say,
        save,
      });
      if (!record.finishedAt) {
        logStep(`round ${record.round} paused at ${record.added}/${args["round-size"]} (time limit); rerun to resume`);
        break;
      }
      if (!dryRun) {
        const db = connect()!;
        await applyStaged(db, state, say);
        await researchSets(state, caps, record.round, say);
        await refreshSnapshot(state, true);
      }
      const a = audit(state);
      const prev = state.rounds.filter((r) => r.round < record.round && r.panelScore != null).at(-1)?.panelScore;
      const panel = args["no-panel"] ? null : await runPanel(state, cacheAfterRound(state), loadPanel(), panelProgress);
      if (panel) record.panelScore = panel.score;
      save();
      appendFileSync(ROUNDS_MD, roundReport(record.round, a, panel, prev));
      logStep(
        `round ${record.round} done${dryRun ? " (dry-run)" : ""}: +${record.added} tracks, ${a.withBpmKey} with BPM/key, ${a.highPct}% high confidence, panel ${panel?.score ?? "skipped"}`
      );
    }
  } finally {
    // Close the workers even if the save fails, or they keep the process alive.
    try {
      save();
    } finally {
      await pool.close();
    }
  }
}

async function main(): Promise<void> {
  const command = positionals[0] ?? "round";
  switch (command) {
    case "round":
      return roundCommand();
    case "audit":
      await refreshSnapshot(state);
      save();
      return say(auditMarkdown(audit(state)));
    case "panel": {
      await refreshSnapshot(state);
      const pool = cacheAfterRound(state);
      if (args.init) {
        const essentia = createEssentiaPool(2);
        await initPanel(pool, essentia.analyze, say).finally(() => essentia.close());
        return save();
      }
      const panel = await runPanel(state, pool, loadPanel(), panelProgress);
      save();
      say(panelMarkdown(panel.results));
      return say(`Panel score: ${panel.score}`);
    }
    case "apply": {
      const db = connect();
      if (!db || dryRun) throw new Error(`apply needs live credentials${missing.length ? ` (missing ${missing.join(", ")})` : ""}`);
      await applyStaged(db, state, say);
      return save();
    }
    case "status": {
      const staged = Object.values(state.staged);
      return say(
        JSON.stringify(
          {
            round: state.round,
            staged: staged.length,
            unwritten: staged.filter((t) => !t.written).length,
            high: staged.filter((t) => t.confidence === "high").length,
            frontier: state.frontier.length,
            artistsDone: Object.keys(state.artistsDone).length,
            usage: { ...state.usage, paid: state.usage.paid.length },
            missingEnv: missing,
          },
          null,
          2
        )
      );
    }
    default:
      throw new Error(`Unknown command "${command}" (round, audit, panel, apply, status)`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
