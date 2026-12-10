/**
 * The builder's state file: everything needed to stop and resume a run —
 * the artist frontier, what's been scanned, staged tracks (analysed, waiting
 * to be written or written), rejections with reasons, today's paid usage,
 * and one record per round. Saved atomically (write + rename).
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { LaneName } from "./lanes";
import type { RejectReason, VoteSource } from "./quality";
import type { CacheRow } from "./schema";

export interface SeedArtist {
  name: string;
  lane: LaneName;
  /** How it was found ("deezer playlist: Afro House", "related to Black Coffee"). */
  via: string;
  /** Higher goes first: playlist appearances, closeness to the cache's artists. */
  priority: number;
}

export interface StagedTrack extends CacheRow {
  lane: LaneName;
  via: string;
  round: number;
  /** Written to `tracks_cache` (false while in dry-run). */
  written: boolean;
  /** An existing production row this one re-checked, rather than a new track. */
  recheck?: boolean;
  preview_url?: string | null;
  /** Essentia key profile the `essentia` reading used (re-checked when it changes). */
  essentia_profile?: string;
  /** Sources asked, including those with no answer, so re-checks only ask new ones. */
  tried?: VoteSource[];
}

export interface Rejection {
  title: string;
  artist: string;
  reason: RejectReason;
  round: number;
}

export interface PaidCall {
  at: string;
  source: "soundnet" | "research";
  usd: number;
  what: string;
}

export interface Usage {
  /** UTC day the counters below belong to. */
  day: string;
  soundnet: number;
  aiUsd: number;
  paid: PaidCall[];
}

export interface RoundRecord {
  round: number;
  startedAt: string;
  finishedAt: string | null;
  dryRun: boolean;
  added: number;
  rechecked: number;
  /** Low-confidence rows raised to high by a re-check this round. */
  raised?: number;
  /** Tracks filed under each lane (by their tags). */
  byLane: Partial<Record<LaneName, number>>;
  /** Tracks added per lane the artist was pulled for (what the quotas count). */
  pulled: Partial<Record<LaneName, number>>;
  rejected: Partial<Record<RejectReason, number>>;
  calls: Record<string, number>;
  panelScore?: number;
}

export interface BuilderState {
  version: 1;
  round: number;
  frontier: SeedArtist[];
  /** Folded artist name → when it was processed and what it gave. */
  artistsDone: Record<string, { lane: LaneName; added: number; at: string }>;
  /** Discovery queries and playlists already scanned ("deezer-playlist:123"). */
  scanned: string[];
  /** Folded artist name → genre tags. */
  artistGenres: Record<string, string[]>;
  /** Spotify id → analysed track. */
  staged: Record<string, StagedTrack>;
  /** Spotify id (or title::artist) → why it was rejected. */
  rejected: Record<string, Rejection>;
  /** Production `tracks_cache` as last read. */
  snapshot: { at: string; rows: CacheRow[] } | null;
  usage: Usage;
  rounds: RoundRecord[];
  /** Frozen external answers for the recommendation panel, so rounds compare like for like. */
  panelMemo: Record<string, unknown>;
}

export const DEFAULT_STATE_PATH = "scripts/cache-builder/.state/state.json";

export const today = (now = new Date()) => now.toISOString().slice(0, 10);

export function emptyState(): BuilderState {
  return {
    version: 1,
    round: 0,
    frontier: [],
    artistsDone: {},
    scanned: [],
    artistGenres: {},
    staged: {},
    rejected: {},
    snapshot: null,
    usage: { day: today(), soundnet: 0, aiUsd: 0, paid: [] },
    rounds: [],
    panelMemo: {},
  };
}

export function loadState(path: string): BuilderState {
  if (!existsSync(path)) return emptyState();
  return { ...emptyState(), ...(JSON.parse(readFileSync(path, "utf8")) as BuilderState) };
}

export function saveState(path: string, state: BuilderState): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify(state));
  renameSync(`${path}.tmp`, path);
}

/** Today's usage, reset when the UTC day changes. */
export function usageToday(state: BuilderState, now = new Date()): Usage {
  if (state.usage.day !== today(now)) state.usage = { day: today(now), soundnet: 0, aiUsd: 0, paid: [] };
  return state.usage;
}

export interface Caps {
  soundnetPerDay: number;
  aiUsdPerDay: number;
}

/** Count one SoundNet call if today's cap allows it. */
export function takeSoundNet(state: BuilderState, caps: Caps, what: string, now = new Date()): boolean {
  const usage = usageToday(state, now);
  if (usage.soundnet >= caps.soundnetPerDay) return false;
  usage.soundnet++;
  usage.paid.push({ at: now.toISOString(), source: "soundnet", usd: 0, what });
  return true;
}

/** Reserve `usd` of today's AI/web-research budget; false (and nothing spent) when it would go over. */
export function takeAiBudget(state: BuilderState, caps: Caps, usd: number, what: string, now = new Date()): boolean {
  const usage = usageToday(state, now);
  if (usage.aiUsd + usd > caps.aiUsdPerDay) return false;
  usage.aiUsd = Math.round((usage.aiUsd + usd) * 10_000) / 10_000;
  usage.paid.push({ at: now.toISOString(), source: "research", usd, what });
  return true;
}
