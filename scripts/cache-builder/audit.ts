/**
 * Round audit over the cache as it stands after the round (production rows,
 * overlaid with staged re-checks, plus staged new tracks). The same numbers
 * come from `audit.sql` against the live table once tracks are written.
 */
import { duplicateGroups } from "./dedupe";
import { hasBpmKey, type CacheRow } from "./schema";
import type { BuilderState } from "./state";

/** Camelot labels in wheel order. */
const CAMELOT_ORDER = Array.from({ length: 12 }, (_, i) => [`${i + 1}A`, `${i + 1}B`]).flat();

export interface Audit {
  total: number;
  withBpmKey: number;
  high: number;
  highPct: number;
  byLane: Record<string, number>;
  topGenres: Array<[string, number]>;
  bpm: Record<string, number>;
  camelot: Record<string, number>;
  duplicateGroups: number;
  rejected: Record<string, number>;
}

/**
 * The cache as it would be once staged rows are written: production as last read, with unwritten staged
 * rows on top (a re-check replaces its production row). Written rows come from production, which may
 * have merged them since.
 */
export function cacheAfterRound(state: BuilderState): CacheRow[] {
  const rows = new Map((state.snapshot?.rows ?? []).map((row) => [row.spotify_id, row as CacheRow]));
  for (const staged of Object.values(state.staged)) if (!staged.written) rows.set(staged.spotify_id, staged);
  return [...rows.values()];
}

function count<T extends string>(values: T[]): Record<T, number> {
  const out = {} as Record<T, number>;
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}

const bin = (bpm: number) => (bpm < 100 ? "<100" : bpm >= 150 ? "150+" : `${Math.floor(bpm / 5) * 5}–${Math.floor(bpm / 5) * 5 + 4}`);

export function audit(state: BuilderState): Audit {
  const rows = cacheAfterRound(state).filter((row) => !row.canonical_id);
  const usable = rows.filter(hasBpmKey);
  const high = usable.filter((row) => row.confidence === "high").length;
  const lanes = Object.values(state.staged).map((t) => t.lane as string);
  const genres = count(usable.flatMap((row) => row.genres ?? []));
  const rejected: Record<string, number> = {};
  for (const round of state.rounds) for (const [reason, n] of Object.entries(round.rejected)) rejected[reason] = (rejected[reason] ?? 0) + (n ?? 0);
  return {
    total: rows.length,
    withBpmKey: usable.length,
    high,
    highPct: usable.length ? Math.round((1000 * high) / usable.length) / 10 : 0,
    byLane: count(lanes),
    topGenres: Object.entries(genres).sort((a, b) => b[1] - a[1]).slice(0, 15),
    bpm: count(usable.map((row) => bin(row.bpm!))),
    camelot: count(usable.map((row) => row.camelot_label ?? "?")),
    duplicateGroups: duplicateGroups(rows).length,
    rejected,
  };
}

const table = (entries: Array<[string, number | string]>) =>
  `| ${entries.map(([k]) => k).join(" | ")} |\n|${entries.map(() => " --- ").join("|")}|\n| ${entries.map(([, v]) => v).join(" | ")} |`;

export function auditMarkdown(a: Audit): string {
  const bpmOrder = ["<100", ...Array.from({ length: 10 }, (_, i) => bin(100 + i * 5)), "150+"];
  return [
    `- Rows: **${a.total}** (${a.withBpmKey} with BPM + key), high confidence **${a.high} (${a.highPct}%)**, duplicate groups left: ${a.duplicateGroups}`,
    `- Staged by lane: ${Object.entries(a.byLane).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`,
    `- Top genres: ${a.topGenres.map(([g, n]) => `${g} ${n}`).join(", ")}`,
    "",
    "BPM histogram:",
    "",
    table(bpmOrder.map((b) => [b, a.bpm[b] ?? 0])),
    "",
    "Camelot spread:",
    "",
    table(CAMELOT_ORDER.map((k) => [k, a.camelot[k] ?? 0])),
    "",
    `Rejected candidates by reason (all rounds): ${Object.entries(a.rejected).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}`,
  ].join("\n");
}
