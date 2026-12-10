/**
 * "RMX this set" (Phase 18): find the moments in a planned set worth an edit,
 * a mashup or a key shift, and rank them. Pure; the Set Planner's RMX panel
 * renders the result and opens the Studio with a `StudioTask` for anything
 * that needs prep.
 *
 * Kinds, from `docs/RMX_PROPOSAL.md` (option B):
 * - clash: a transition whose keys clash → a key shift (no prep), or the
 *   incoming vocal over the outgoing instrumental (Studio mashup).
 * - lift: a plateau of 4+ tracks at the same tempo and key → a +2 jump or
 *   another energy move by key shift, or a drum-only intro to punch in.
 * - extend: a radio edit (under 4½ minutes) → a radio-to-extended re-edit.
 * - trim: a track over 8 minutes → cut its breakdown.
 * - mashup: two neighbours in the same (or relative) key within 3% tempo → a
 *   vocal-over-groove mashup before the switch (the 3 closest in tempo).
 */
import { minutesSeconds } from "@/lib/studio/naming";
import { getKeyCompatibility, type CamelotKey } from "@/lib/camelot";
import {
  describeKeyShift,
  formatSemitones,
  getEnergyMoves,
  keysClash,
  suggestKeyShift,
} from "@/lib/key-shift";

export type MomentKind = "clash" | "lift" | "extend" | "trim" | "mashup";

export interface RmxTrack {
  id: string;
  name: string;
  artist: string;
  bpm: number | null;
  key: CamelotKey | null;
  durationMs: number;
}

export interface TaskTrack {
  title: string;
  artist: string;
  bpm: number | null;
  key: string | null;
}

const TASK_PRESETS: readonly NonNullable<StudioTask["preset"]>[] = ["radio-to-extended", "trim-breakdown", "drum-intro"];

/** What the Studio should help with: which track goes on which deck, and the preset to offer. */
export interface StudioTask {
  mode: "mashup" | "edit";
  /** Deck A: the vocal for a mashup, or the track to edit. */
  a: TaskTrack;
  /** Deck B: the instrumental for a mashup. */
  b?: TaskTrack;
  preset?: "radio-to-extended" | "trim-breakdown" | "drum-intro";
  note: string;
  /** Where the task came from, for the Studio's banner: RMX this set (default) or a saved mashup idea. */
  source?: "rmx" | "mashups";
}

export interface RmxMoment {
  /** Stable for the same tracks and positions, so prep status survives reloads. */
  id: string;
  kind: MomentKind;
  /** Set index the moment is about (the outgoing track for a transition). */
  position: number;
  title: string;
  fix: string;
  /** "none" when the fix needs no prep (a key shift on the decks). */
  effort: "none" | "studio";
  impact: 1 | 2 | 3;
  studio?: StudioTask;
}

/** Shorter than this is a radio edit for dance music. */
export const RADIO_EDIT_MS = 4.5 * 60_000;
/** Longer than this is worth trimming for a club slot. */
export const LONG_TRACK_MS = 8 * 60_000;
/** Tracks in a row at the same tempo and key before the room needs a lift. */
export const PLATEAU_TRACKS = 4;
/** Mashup drops suggested per set (closest tempo first); a harmonic set has many candidates. */
export const MAX_MASHUP_MOMENTS = 3;

const label = (i: number) => `#${i + 1}`;
const time = (ms: number) => minutesSeconds(ms / 1000);
const task = (t: RmxTrack): TaskTrack => ({ title: t.name, artist: t.artist, bpm: t.bpm, key: t.key?.label ?? null });
const steady = (a: RmxTrack, b: RmxTrack) => {
  if (a.bpm == null || b.bpm == null || !a.key || !b.key) return false;
  const type = getKeyCompatibility(a.key, b.key).type;
  return Math.abs(a.bpm - b.bpm) <= 1 && (type === "perfect" || type === "relative");
};
const close = (a: number | null, b: number | null, within: number) =>
  a != null && b != null && Math.abs(a - b) / Math.max(a, b) <= within;

/** Every RMX moment in the set, best first: impact, then no-prep fixes, then set order. */
export function findRmxMoments(tracks: RmxTrack[]): RmxMoment[] {
  const moments: RmxMoment[] = [];
  const id = (kind: MomentKind, ...positions: number[]) =>
    `${kind}:${positions.map((p) => `${p}=${tracks[p].id}`).join(",")}`;

  for (let i = 0; i + 1 < tracks.length; i++) {
    const [out, inc] = [tracks[i], tracks[i + 1]];
    if (!out.key || !inc.key || !keysClash(out.key, inc.key)) continue;
    const shift = suggestKeyShift(out.key, inc.key, inc.bpm);
    const title = `${label(i)} → ${label(i + 1)}: ${out.key.label} into ${inc.key.label} clashes`;
    moments.push(
      shift
        ? {
            id: id("clash", i, i + 1),
            kind: "clash",
            position: i,
            title,
            fix: `${describeKeyShift(out.key, shift, label(i + 1))} Key lock on, nothing to prep.`,
            effort: "none",
            impact: 3,
          }
        : {
            id: id("clash", i, i + 1),
            kind: "clash",
            position: i,
            title,
            fix: `No small key shift fixes it. Lay ${label(i + 1)}'s vocal over ${label(i)}'s instrumental in the Studio, pitched into ${out.key.label}, and blend under that.`,
            effort: "studio",
            impact: 3,
            studio: {
              mode: "mashup",
              a: task(inc),
              b: task(out),
              note: `Rescue the ${label(i)} → ${label(i + 1)} clash: ${inc.name}'s vocal over ${out.name}'s instrumental.`,
            },
          }
    );
  }

  for (let start = 0, i = 1; i <= tracks.length; i++) {
    if (i < tracks.length && steady(tracks[i - 1], tracks[i])) continue;
    const run = i - start;
    const clashes = i < tracks.length && tracks[i - 1].key && tracks[i].key && keysClash(tracks[i - 1].key!, tracks[i].key!);
    // The track after the plateau gets the lift (a clash there is already a rescue).
    if (run >= PLATEAU_TRACKS && i < tracks.length && !clashes) {
      const [out, inc] = [tracks[i - 1], tracks[i]];
      const move = out.key && inc.key
        ? getEnergyMoves(out.key, inc.key, inc.bpm).find((m) => m.steps > 0 && m.shift)
        : undefined;
      moments.push(
        move?.shift
          ? {
              id: id("lift", start, i),
              kind: "lift",
              position: i - 1,
              title: `${label(start)}–${label(i - 1)}: ${run} tracks at the same tempo and key`,
              fix:
                move.shift.semitones === 0
                  ? `${label(i)} already lands a ${move.label} (${out.key!.label} → ${move.target.label}). Make it count: cut on the drop.`
                  : `Lift the room: shift ${label(i)} ${formatSemitones(move.shift.semitones)} semitone${Math.abs(move.shift.semitones) === 1 ? "" : "s"} for a ${move.label} (${out.key!.label} → ${move.target.label}). ${move.description}`,
              effort: "none",
              impact: 2,
            }
          : {
              id: id("lift", start, i),
              kind: "lift",
              position: i - 1,
              title: `${label(start)}–${label(i - 1)}: ${run} tracks at the same tempo and key`,
              fix: `Punch ${label(i)} in on a 16-bar drum-only intro to reset the energy.`,
              effort: "studio",
              impact: 2,
              studio: { mode: "edit", a: task(inc), preset: "drum-intro", note: `A drum-only intro for ${inc.name} to lift the room after the plateau.` },
            }
      );
    }
    start = i;
  }

  tracks.forEach((t, i) => {
    if (t.durationMs > 0 && t.durationMs < RADIO_EDIT_MS) {
      moments.push({
        id: id("extend", i),
        kind: "extend",
        position: i,
        title: `${label(i)} ${t.name} is a radio edit (${time(t.durationMs)})`,
        fix: "Give it room to mix: a 16-bar drum intro and 16 more bars of outro.",
        effort: "studio",
        impact: 2,
        studio: { mode: "edit", a: task(t), preset: "radio-to-extended", note: `Radio → extended edit of ${t.name}.` },
      });
    }
    if (t.durationMs > LONG_TRACK_MS) {
      moments.push({
        id: id("trim", i),
        kind: "trim",
        position: i,
        title: `${label(i)} ${t.name} runs ${time(t.durationMs)}`,
        fix: "Cut its breakdown down to 8 bars so it fits the slot.",
        effort: "studio",
        impact: 1,
        studio: { mode: "edit", a: task(t), preset: "trim-breakdown", note: `Shorter breakdown for ${t.name}.` },
      });
    }
  });

  const pairs = tracks
    .slice(0, -1)
    .map((out, i) => ({ i, out, inc: tracks[i + 1] }))
    .filter(({ out, inc }) => {
      if (!out.key || !inc.key || !close(out.bpm, inc.bpm, 0.03)) return false;
      const type = getKeyCompatibility(out.key, inc.key).type;
      return type === "perfect" || type === "relative";
    })
    .sort((x, y) => Math.abs(x.out.bpm! - x.inc.bpm!) - Math.abs(y.out.bpm! - y.inc.bpm!) || x.i - y.i)
    .slice(0, MAX_MASHUP_MOMENTS);
  for (const { i, out, inc } of pairs) {
    moments.push({
      id: id("mashup", i, i + 1),
      kind: "mashup",
      position: i,
      title: `${label(i)} → ${label(i + 1)}: same key, same tempo`,
      fix: `Double up before the switch: ${label(i + 1)}'s vocal over ${label(i)}'s groove for 16 bars.`,
      effort: "studio",
      impact: 1,
      studio: {
        mode: "mashup",
        a: task(inc),
        b: task(out),
        note: `Mashup drop: ${inc.name}'s vocal over ${out.name}.`,
      },
    });
  }

  return moments.sort(
    (x, y) => y.impact - x.impact || Number(x.effort === "studio") - Number(y.effort === "studio") || x.position - y.position
  );
}

/** URL for the Studio with a task, kept in the query string (no audio, just names and numbers). */
export function studioTaskHref(t: StudioTask): string {
  return `/studio?task=${encodeURIComponent(JSON.stringify(t))}`;
}

/** Reads a task from `?task=`, or null when it's missing or malformed. */
export function parseStudioTask(raw: string | null): StudioTask | null {
  if (!raw) return null;
  try {
    // The task comes from a URL anyone can craft: every field the Studio renders must have its declared type.
    const t = JSON.parse(raw) as StudioTask;
    if (typeof t !== "object" || t == null) return null;
    const ok = (x: unknown): x is TaskTrack => {
      if (typeof x !== "object" || x == null) return false;
      const track = x as TaskTrack;
      return (
        typeof track.title === "string" &&
        typeof track.artist === "string" &&
        (track.bpm === null || (typeof track.bpm === "number" && Number.isFinite(track.bpm))) &&
        (track.key === null || typeof track.key === "string")
      );
    };
    const preset = t.preset === undefined || TASK_PRESETS.includes(t.preset);
    const source = t.source === undefined || t.source === "rmx" || t.source === "mashups";
    return (t.mode === "mashup" || t.mode === "edit") && ok(t.a) && (t.b == null || ok(t.b)) && typeof t.note === "string" && preset && source
      ? t
      : null;
  } catch {
    return null;
  }
}

/**
 * "Same track?" for an RMX task's deck: the loaded file's BPM (within 2%) and
 * key against the set's, whenever the loaded values are known, whether they
 * came from analysis or from the DJ's own correction. Null when they agree.
 */
export function taskTrackMismatch(expected: TaskTrack, loaded: { bpm: number | null; key: string | null }): string | null {
  const notes: string[] = [];
  if (expected.key && loaded.key && expected.key !== loaded.key) notes.push(`reads ${loaded.key}, the set has ${expected.key}`);
  if (expected.bpm && loaded.bpm && Math.abs(expected.bpm - loaded.bpm) / expected.bpm > 0.02) notes.push(`reads ${loaded.bpm} BPM, the set has ${expected.bpm}`);
  return notes.length ? `${notes.join("; ")}. Check it's the right file, or correct the BPM and key.` : null;
}
