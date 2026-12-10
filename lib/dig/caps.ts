/**
 * Cost guardrails for Perplexity research on a public site: daily caps and
 * result caching per normalized brief. Server only.
 *
 * Caps count research that spent (`searches > 0`) since midnight UTC — Dig
 * runs (`research_runs`) and Festival Match's festival-page lookups
 * (`festival_lookups`, Phase 7; counted as 0 before its migration) — per
 * visitor (`DIG_DAILY_CAP_PER_VISITOR`, default 5) and for the whole site
 * (`DIG_DAILY_CAP_GLOBAL`, default 100). A dig spends 3 searches and counts
 * once; a festival lookup spends 1 and counts once; a bench refill counts
 * only when the recommendation engine and leftovers fell short and it ran
 * its one search.
 * 0 disables research. When a cap is hit, `GET /api/dig/status` reports
 * `paused` with `cap_visitor` / `cap_global` and new digs answer 429 —
 * except brief-cache hits, which spend nothing and always run.
 *
 * Brief cache: `briefHash` = SHA-256 of the normalized brief (folded text),
 * the brief settings (sorted keys; the seed flow's vibe answers left out,
 * since the brief text already says them) and the taste fingerprint. A
 * first dig whose hash matches a succeeded run from the last
 * `DIG_CACHE_TTL_HOURS` (default 48) copies that run's extracted
 * candidates instead of searching; verification still runs, against this
 * visitor's pool. The lookup is deliberately cross-visitor (the cached part
 * is web research output, not anyone's gig), so the many visitors who try
 * the same example brief cost one search. Re-digs always research afresh.
 *
 * Key exports: `digLimits`, `digStatus`, `researchUsage`, `checkCaps`, `overCaps`, `briefHash`,
 * `findCachedRun`, `DigStatus`, `utcDayStart`.
 */
import { createHash } from "node:crypto";
import { isMissingSchemaError, warnMissingSchemaOnce } from "@/lib/db-errors";
import { DIG_ERRORS } from "@/lib/dig/copy";
import { hasPerplexityKey, perplexityModel } from "@/lib/dig/perplexity";
import { fail, RUN_COLUMNS, type Db } from "@/lib/dig/store";
import type { BriefSettings } from "@/lib/dig/brief";
import { foldText } from "@/lib/dig/text";

const DEFAULTS = { perVisitor: 5, global: 100, cacheTtlHours: 48 };

function envInt(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function digLimits() {
  return {
    perVisitor: envInt("DIG_DAILY_CAP_PER_VISITOR", DEFAULTS.perVisitor),
    global: envInt("DIG_DAILY_CAP_GLOBAL", DEFAULTS.global),
    cacheTtlHours: envInt("DIG_CACHE_TTL_HOURS", DEFAULTS.cacheTtlHours),
  };
}

export function utcDayStart(now = Date.now()): Date {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

/** Rows of `table` that spent since `since` (all visitors when `clientId` is null). */
async function spent(db: Db, table: "research_runs" | "festival_lookups", clientId: string | null, since: string) {
  let query = db.from(table).select("id", { count: "exact", head: true }).gt("searches", 0).gte("created_at", since);
  if (clientId) query = query.eq("client_id", clientId);
  return query;
}

async function spentToday(db: Db, clientId: string | null, since: string): Promise<number> {
  const [runs, lookups] = await Promise.all([spent(db, "research_runs", clientId, since), spent(db, "festival_lookups", clientId, since)]);
  if (runs.error) fail(runs.error, "count runs");
  if (lookups.error) {
    if (!isMissingSchemaError(lookups.error)) fail(lookups.error, "count festival lookups");
    warnMissingSchemaOnce("festival", lookups.error);
  }
  return (runs.count ?? 0) + (lookups.error ? 0 : (lookups.count ?? 0));
}

/** Research that spent today (since midnight UTC), for the visitor and the whole site, against the limits. */
export async function researchUsage(db: Db, clientId: string, now = Date.now()) {
  const limits = digLimits();
  const since = utcDayStart(now).toISOString();
  const [visitor, global] = await Promise.all([spentToday(db, clientId, since), spentToday(db, null, since)]);
  return { visitor, global, limits };
}

export interface DigStatus {
  /** Research has a Perplexity key. */
  ai: boolean;
  /** New research can't start (no key, or a cap is hit). Brief-cache hits still run. */
  paused: boolean;
  /** null | no_key | cap_visitor | cap_global */
  code: "no_key" | "cap_visitor" | "cap_global" | null;
  /** The "research is paused" copy, or null. */
  reason: string | null;
  remaining: { visitor: number; global: number };
  limits: { visitor: number; global: number };
  /** Next midnight UTC, when the caps reset. */
  resets_at: string;
  model: string;
}

export async function digStatus(db: Db, clientId: string | null, now = Date.now()): Promise<DigStatus> {
  const limits = digLimits();
  const since = utcDayStart(now).toISOString();
  const [visitor, global] = await Promise.all([clientId ? spentToday(db, clientId, since) : Promise.resolve(0), spentToday(db, null, since)]);
  const ai = hasPerplexityKey();
  const remaining = { visitor: Math.max(0, limits.perVisitor - visitor), global: Math.max(0, limits.global - global) };
  const code = !ai ? "no_key" : remaining.global === 0 ? "cap_global" : remaining.visitor === 0 ? "cap_visitor" : null;
  return {
    ai,
    paused: code != null,
    code,
    reason: code ? DIG_ERRORS[code].message : null,
    remaining,
    limits: { visitor: limits.perVisitor, global: limits.global },
    resets_at: new Date(utcDayStart(now).getTime() + 24 * 60 * 60 * 1000).toISOString(),
    model: perplexityModel(),
  };
}

/** The cap a new spending run would break, or null. */
export async function checkCaps(db: Db, clientId: string, now = Date.now()): Promise<"cap_visitor" | "cap_global" | null> {
  const status = await digStatus(db, clientId, now);
  return status.code === "cap_global" || status.code === "cap_visitor" ? status.code : null;
}

/**
 * For a run that has already saved its searches, so it counts itself: the cap
 * it goes over by spending, or null. Runs that start together each count the
 * others, so they can't all slip under a cap they reach together (`checkCaps`
 * at start can't see runs that haven't searched yet).
 */
export async function overCaps(db: Db, clientId: string, now = Date.now()): Promise<"cap_visitor" | "cap_global" | null> {
  const { perVisitor, global } = digLimits();
  const since = utcDayStart(now).toISOString();
  const [mine, all] = await Promise.all([spentToday(db, clientId, since), spentToday(db, null, since)]);
  return all > global ? "cap_global" : mine > perVisitor ? "cap_visitor" : null;
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, stable(v)])
    );
  }
  return typeof value === "string" ? foldText(value) : value;
}

/** Cache key of a brief: normalized text + settings + taste fingerprint. */
export function briefHash(brief: string, settings: BriefSettings, tasteFingerprint: string): string {
  const { vibe: _vibe, ...rest } = settings;
  void _vibe;
  return createHash("sha256")
    .update(JSON.stringify([foldText(brief), stable(rest), tasteFingerprint]))
    .digest("hex");
}

/** A succeeded run with this brief hash and candidates, from within the TTL (any visitor). */
export async function findCachedRun(db: Db, hash: string, now = Date.now()): Promise<Record<string, unknown> | null> {
  const ttl = digLimits().cacheTtlHours;
  if (ttl === 0) return null;
  const since = new Date(now - ttl * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("research_runs")
    .select(RUN_COLUMNS)
    .eq("brief_hash", hash)
    .eq("status", "succeeded")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) fail(error, "brief cache");
  return ((data ?? []) as Record<string, unknown>[]).find((row) => Array.isArray(row.candidates) && row.candidates.length > 0) ?? null;
}
