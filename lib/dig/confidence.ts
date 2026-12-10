/**
 * BPM/key confidence for a researched track: how well the web pages the
 * research cited and MixInKey's own providers agree. Pure.
 *
 * The values a track gets: the first provider reading with a BPM (and with a
 * key) wins — the caller passes the pipeline's reading first; with no
 * provider reading, the most-cited web value wins. Every other reading is
 * then checked against them:
 *
 * - BPM: within 1.5 → agree; the same tempo at half or double time → agree
 *   (half/double); within 3 → near; else disagree.
 * - Key: same → agree; relative major/minor (8A/8B) → relative; ±1 on the
 *   wheel in the same letter → adjacent; else disagree.
 *
 * Score (0–1) = base (0.5 when a provider gave BPM and key, 0.4 when it gave
 * one, 0.25 web only) + per dimension the best check (agree +0.25,
 * half/double +0.2, near +0.1, relative +0.1, adjacent 0) − 0.3 when every
 * other reading disagrees (−0.15 when some agree and some disagree). Levels:
 * high ≥ 0.9 (a provider and a second source agree on both), medium ≥ 0.5,
 * else low. Krate's "High = Beatport or two agreeing sources" becomes "web
 * sources and MixInKey providers agree".
 *
 * Used by the research worker (`lib/dig/verify.ts`) for pool/bench rows and
 * their log lines. Key exports: `assessConfidence`, `Reading`, `Confidence`,
 * `ReadingCheck`, `providerLabel`.
 */
import { parseMusicalKeyString } from "@/lib/camelot";
import type { TrackConfidence } from "@/lib/track";

export interface Reading {
  kind: "web" | "provider";
  /** "ReccoBeats", "Beatport", … */
  label: string;
  bpm: number | null;
  /** Camelot label or musical key as the source wrote it. */
  camelot: string | null;
}

export type BpmCheck = "agree" | "half_double" | "near" | "disagree";
export type KeyCheck = "agree" | "relative" | "adjacent" | "disagree";

/** How one reading compares with the chosen BPM/key (null where it had no value or was the source). */
export interface ReadingCheck {
  label: string;
  kind: Reading["kind"];
  bpm: BpmCheck | null;
  key: KeyCheck | null;
  /** What this reading said. */
  said: { bpm: number | null; camelot: string | null };
}

export interface Confidence {
  level: TrackConfidence;
  score: number;
  bpm: number | null;
  /** Camelot label, e.g. "8A". */
  camelot: string | null;
  /** Which reading the BPM and key came from. */
  bpmFrom: string | null;
  keyFrom: string | null;
  /** A MixInKey provider gave the BPM or the key (else it's web only). */
  fromProvider: boolean;
  checks: ReadingCheck[];
  /** One or two sentences for the confidence tooltip and the research log. */
  reason: string;
}

const PROVIDER_LABELS: Record<string, string> = {
  reccobeats: "ReccoBeats",
  getsongbpm: "GetSongBPM",
  soundnet: "SoundNet",
  musicbrainz: "MusicBrainz",
  essentia: "Essentia",
  recs: "Recommendation engine",
};

/** "reccobeats" → "ReccoBeats"; unknown names pass through. */
export function providerLabel(name: string): string {
  return PROVIDER_LABELS[name] ?? name;
}

const BPM_POINTS: Record<BpmCheck, number> = { agree: 0.25, half_double: 0.2, near: 0.1, disagree: 0 };
const KEY_POINTS: Record<KeyCheck, number> = { agree: 0.25, relative: 0.1, adjacent: 0, disagree: 0 };

function checkBpm(value: number, other: number): BpmCheck {
  const diff = Math.abs(value - other);
  if (diff <= 1.5) return "agree";
  if (Math.abs(value - other * 2) <= 1.5 || Math.abs(value * 2 - other) <= 1.5) return "half_double";
  return diff <= 3 ? "near" : "disagree";
}

function checkKey(value: string, other: string): KeyCheck | null {
  const [a, b] = [parseMusicalKeyString(value), parseMusicalKeyString(other)];
  if (!a || !b) return null;
  if (a.label === b.label) return "agree";
  if (a.number === b.number) return "relative";
  const steps = Math.abs(a.number - b.number);
  return a.letter === b.letter && (steps === 1 || steps === 11) ? "adjacent" : "disagree";
}

const camelotLabel = (value: string | null) => (value ? (parseMusicalKeyString(value)?.label ?? null) : null);

/** The most common value among web readings (first wins ties). */
function webConsensus<T>(readings: Reading[], pick: (r: Reading) => T | null): { value: T; label: string } | null {
  const counts = new Map<T, { n: number; label: string }>();
  for (const reading of readings) {
    const value = pick(reading);
    if (value == null) continue;
    const entry = counts.get(value);
    if (entry) entry.n++;
    else counts.set(value, { n: 1, label: reading.label });
  }
  let best: { value: T; label: string; n: number } | null = null;
  for (const [value, { n, label }] of counts) if (!best || n > best.n) best = { value, label, n };
  return best && { value: best.value, label: best.label };
}

function dimensionPoints<C extends string>(checks: (C | null)[], points: Record<C, number>, disagree: C): number {
  const known = checks.filter((c): c is C => c != null);
  if (known.length === 0) return 0;
  const agreeing = known.filter((c) => c !== disagree);
  if (agreeing.length === 0) return -0.3;
  const best = Math.max(...agreeing.map((c) => points[c]));
  return agreeing.length < known.length ? best - 0.15 : best;
}

const list = (labels: string[]) =>
  labels.length <= 1 ? (labels[0] ?? "") : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;

function explain(confidence: Omit<Confidence, "reason">): string {
  const { bpm, camelot, bpmFrom, keyFrom, checks } = confidence;
  if (bpm == null && camelot == null) return "No BPM or key from any source yet.";
  const values = [bpm != null ? `${bpm} BPM` : null, camelot].filter(Boolean).join(", ");
  const from = bpmFrom && keyFrom && bpmFrom !== keyFrom ? `${bpmFrom} (BPM) and ${keyFrom} (key)` : (bpmFrom ?? keyFrom);
  const providerBacked = confidence.fromProvider;
  const lead = providerBacked ? `${from}: ${values}.` : `Web only: ${values} from ${from}; no MixInKey provider knows it yet.`;

  const agreeing = checks.filter(
    (c) => (c.bpm == null || c.bpm === "agree") && (c.key == null || c.key === "agree")
  );
  const notes: string[] = [];
  if (agreeing.length > 0) {
    const names = [...new Set(agreeing.map((c) => c.label))];
    notes.push(`${list(names)} ${names.length > 1 ? "agree" : "agrees"}.`);
  }
  for (const check of checks) {
    if (agreeing.includes(check)) continue;
    const { bpm: saidBpm, camelot: saidKey } = check.said;
    const parts: string[] = [];
    if (check.bpm === "half_double") parts.push(`lists it at ${saidBpm} BPM (half/double time)`);
    else if (check.bpm === "near" || check.bpm === "disagree") parts.push(`says ${saidBpm} BPM`);
    if (check.key === "relative") parts.push(`says ${saidKey} (relative key)`);
    else if (check.key === "adjacent") parts.push(`says ${saidKey} (next key on the wheel)`);
    else if (check.key === "disagree") parts.push(`says ${saidKey}`);
    if (parts.length > 0) notes.push(`${check.label} ${parts.join(" and ")}.`);
  }
  if (providerBacked && checks.length === 0) notes.push("No second source to confirm it.");
  return [lead, ...notes].join(" ");
}

/** One reading per source and value: the same page cited by several searches is one piece of evidence, not several. */
function distinctReadings(readings: readonly Reading[]): Reading[] {
  const seen = new Set<string>();
  return readings.filter((r) => {
    const key = `${r.kind}|${r.label}|${r.bpm ?? ""}|${r.camelot ?? ""}`;
    return !seen.has(key) && seen.add(key);
  });
}

/** Confidence for a track from its readings; pass the pipeline's reading first. Repeats of one source's reading count once. */
export function assessConfidence(all: Reading[]): Confidence {
  const readings = distinctReadings(all);
  const providers = readings.filter((r) => r.kind === "provider");
  const web = readings.filter((r) => r.kind === "web");

  const bpmSource =
    providers.find((r) => r.bpm != null) ??
    (() => {
      const consensus = webConsensus(web, (r) => (r.bpm != null ? Math.round(r.bpm) : null));
      return consensus ? web.find((r) => r.label === consensus.label && r.bpm != null && Math.round(r.bpm) === consensus.value) : undefined;
    })();
  const keySource =
    providers.find((r) => camelotLabel(r.camelot) != null) ??
    (() => {
      const consensus = webConsensus(web, (r) => camelotLabel(r.camelot));
      return consensus ? web.find((r) => r.label === consensus.label && camelotLabel(r.camelot) === consensus.value) : undefined;
    })();

  const bpm = bpmSource?.bpm != null ? Math.round(bpmSource.bpm * 10) / 10 : null;
  const camelot = keySource ? camelotLabel(keySource.camelot) : null;

  const checks: ReadingCheck[] = readings
    .map((reading) => ({
      label: reading.label,
      kind: reading.kind,
      bpm: reading !== bpmSource && bpm != null && reading.bpm != null ? checkBpm(bpm, reading.bpm) : null,
      key: reading !== keySource && camelot && reading.camelot ? checkKey(camelot, reading.camelot) : null,
      said: { bpm: reading.bpm, camelot: camelotLabel(reading.camelot) ?? reading.camelot },
    }))
    .filter((check) => check.bpm != null || check.key != null);

  const providerDims = [bpmSource, keySource].filter((s) => s?.kind === "provider").length;
  const base = bpm == null && camelot == null ? 0 : providerDims === 2 ? 0.5 : providerDims === 1 ? 0.4 : 0.25;
  const raw =
    base +
    dimensionPoints(checks.map((c) => c.bpm), BPM_POINTS, "disagree") +
    dimensionPoints(checks.map((c) => c.key), KEY_POINTS, "disagree");
  const score = Math.round(Math.min(1, Math.max(0, raw)) * 100) / 100;
  const level: TrackConfidence = score >= 0.9 ? "high" : score >= 0.5 ? "medium" : "low";

  const result = {
    level,
    score,
    bpm,
    camelot,
    bpmFrom: bpmSource?.label ?? null,
    keyFrom: keySource?.label ?? null,
    fromProvider: providerDims > 0,
    checks,
  };
  return { ...result, reason: explain(result) };
}
